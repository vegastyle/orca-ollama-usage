/**
 * Ollama Cloud Usage 侧边栏组件面板。
 * 使用 Orca 原生语义组件构建，自动适配浅色/深色主题；所有网络请求与加密密钥管理均委托给后台 worker 执行。
 */
import {
  atom,
  Badge,
  Button,
  Card,
  EmptyState,
  Heading,
  Input,
  Link,
  List,
  ListItem,
  plugin,
  Progress,
  read,
  RelativeTime,
  Row,
  Select,
  Separator,
  set,
  Spinner,
  Stack,
  Text,
  type PanelContext
} from 'orca'
import {
  computeCacheHitRate,
  formatBucketLabel,
  formatTimeUntil,
  formatTokens,
  formatUsd,
  normalizeUsageRange,
  pickQuotaTone
} from './ollama'
import type { KeySource, OllamaUsageSnapshot, UsageRange } from './protocol'

/** 时间范围下拉选项列表。 */
const RANGE_OPTIONS: readonly { value: UsageRange; label: string }[] = [
  { value: '24h', label: '最近 24 小时' },
  { value: '7d', label: '最近 7 天' },
  { value: '30d', label: '最近 30 天' }
]

/** 最新同步到的余额与用量快照。 */
const snapshotAtom = atom<OllamaUsageSnapshot | null>('snapshot', null)

/** 用户当前选择查看的统计周期（跨面板重启持久化）。 */
const selectedRangeAtom = atom<UsageRange>('selectedRange', '24h', { persist: 'plugin' })

/** 是否正在向后台 worker 请求刷新。 */
const loadingAtom = atom<boolean>('loading', false)

/** API Key 输入框草稿值（仅存内存，不持久化）。 */
const keyDraftAtom = atom<string>('')

/** API Key 保存/清除过程中的提交状态与局部反馈。 */
const savingKeyAtom = atom<boolean>(false)
const keyNoticeAtom = atom<string | null>(null)

/**
 * 将 Key 来源枚举转换为易懂的中文标签与徽章语义色。
 *
 * @param source Key 来源类型。
 * @returns 中文标签与语义色。
 */
function describeKeySource(source: KeySource): { label: string; tone: 'success' | 'accent' | 'warning' } {
  if (source === 'secret') {
    return { label: '已通过 Orca 加密保存', tone: 'success' }
  }
  if (source === 'env') {
    return { label: '已读取环境变量 OLLAMA_API_KEY', tone: 'accent' }
  }
  return { label: '未配置 Key', tone: 'warning' }
}

/**
 * 向后台 worker 拉取当前周期的缓存或最新快照。
 *
 * @param forceRefresh 为 true 时强制向 Ollama Cloud 发起实时请求。
 * @param rangeOverride 指定统计周期，未传则使用当前选中周期。
 */
async function loadUsage(forceRefresh: boolean, rangeOverride?: UsageRange): Promise<void> {
  const targetRange = rangeOverride ?? read(selectedRangeAtom)
  set(loadingAtom, true)
  try {
    const next = forceRefresh
      ? await plugin.request('usage.refresh', { range: targetRange })
      : await plugin.request('usage.get', { range: targetRange })
    set(snapshotAtom, next)
    set(selectedRangeAtom, next.range)
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    const prev = read(snapshotAtom)
    set(snapshotAtom, {
      range: targetRange,
      hasKey: prev?.hasKey ?? false,
      keySource: prev?.keySource ?? 'none',
      balance: prev?.balance ?? null,
      usage: prev?.usage ?? null,
      updatedAt: prev?.updatedAt ?? null,
      error: message
    })
  } finally {
    set(loadingAtom, false)
  }
}

/**
 * 切换统计周期并立即向 worker 请求对应周期的用量明细。
 *
 * @param nextValue 下拉框选中的周期字符串。
 */
function handleRangeChange(nextValue: string): Promise<void> {
  const nextRange = normalizeUsageRange(nextValue)
  set(selectedRangeAtom, nextRange)
  return loadUsage(true, nextRange)
}

/**
 * 将输入框中的 API Key 提交给 worker 写入 Orca 加密密钥库并立即测试拉取。
 */
async function handleSaveKey(): Promise<void> {
  const draft = read(keyDraftAtom).trim()
  if (!draft) {
    set(keyNoticeAtom, '请先粘贴你的 Ollama Cloud API Key')
    return
  }
  set(savingKeyAtom, true)
  set(keyNoticeAtom, null)
  try {
    const next = await plugin.request('key.save', { apiKey: draft })
    set(snapshotAtom, next)
    set(keyDraftAtom, '')
    set(keyNoticeAtom, next.error ? `Key 已加密保存，但校验拉取失败：${next.error}` : 'API Key 已加密保存并校验通过')
  } catch (err) {
    set(keyNoticeAtom, err instanceof Error ? err.message : String(err))
  } finally {
    set(savingKeyAtom, false)
  }
}

/**
 * 清除保存在 Orca 加密密钥库中的 API Key。
 */
async function handleClearKey(): Promise<void> {
  set(savingKeyAtom, true)
  set(keyNoticeAtom, null)
  try {
    const next = await plugin.request('key.clear')
    set(snapshotAtom, next)
    set(keyDraftAtom, '')
    set(keyNoticeAtom, '已清除加密保存的 API Key')
  } catch (err) {
    set(keyNoticeAtom, err instanceof Error ? err.message : String(err))
  } finally {
    set(savingKeyAtom, false)
  }
}

/**
 * 面板初始化钩子：订阅 worker 的实时更新广播并触发首次数据加载。
 *
 * @param ctx Orca 注入的面板生命周期上下文。
 */
export function setup(ctx: PanelContext): void {
  ctx.subscriptions.push(
    plugin.on('usage.updated', (next) => {
      set(snapshotAtom, next)
    })
  )
  void loadUsage(false)
}

/**
 * 渲染余额与套餐额度卡片（同时兼容新版金额池、旧版 5h/周百分比窗口与纯充值余额）。
 *
 * @param props 包含当前完整快照。
 */
function QuotaCard({ snapshot }: { snapshot: OllamaUsageSnapshot }) {
  const included = snapshot.balance?.included
  const purchasedUsd = snapshot.balance?.purchased?.balance_usd ?? 0

  // 情况 1：新版月度/周期赠送金额池
  if (
    included &&
    typeof included.balance_usd === 'number' &&
    typeof included.allowance_usd === 'number' &&
    included.allowance_usd > 0
  ) {
    const remainingPct = Math.max(
      0,
      Math.min(100, Math.round((included.balance_usd / included.allowance_usd) * 100))
    )
    const tone = pickQuotaTone(remainingPct, 20)
    const resetHint = formatTimeUntil(included.period?.until)

    return (
      <Card
        title="套餐剩余额度"
        description={resetHint ? `当前周期重置：${resetHint}` : 'Ollama Cloud 订阅包含额度'}
      >
        <Stack gap="sm">
          <Row justify="between" align="center">
            <Text weight="semibold" size="md">
              {`${formatUsd(included.balance_usd)} / ${formatUsd(included.allowance_usd)}`}
            </Text>
            <Badge tone={tone}>{`剩余 ${remainingPct}%`}</Badge>
          </Row>
          <Progress label="套餐剩余额度" labelHidden value={remainingPct} />
          {purchasedUsd > 0 ? (
            <Row justify="between" align="center">
              <Text muted size="xs">
                额外充值余额
              </Text>
              <Badge tone="accent">{formatUsd(purchasedUsd)}</Badge>
            </Row>
          ) : null}
        </Stack>
      </Card>
    )
  }

  // 情况 2：旧版 5h 会话 + 每周百分比配额窗口
  if (included && (included.session || included.weekly)) {
    return (
      <Card title="套餐剩余额度" description="Ollama Cloud 会话与周额度窗口">
        <Stack gap="sm">
          {included.session ? (
            <Stack gap="xs">
              <Row justify="between" align="center">
                <Text weight="medium" size="sm">
                  短期会话额度
                </Text>
                <Badge tone={pickQuotaTone(included.session.remaining_percent, 20)}>
                  剩余 {Math.round(included.session.remaining_percent)}%
                </Badge>
              </Row>
              <Progress
                label="短期会话额度"
                labelHidden
                value={Math.max(0, Math.min(100, Math.round(included.session.remaining_percent)))}
              />
              {included.session.resets_at ? (
                <Text muted size="xs">
                  重置倒计时：{formatTimeUntil(included.session.resets_at)}
                </Text>
              ) : null}
            </Stack>
          ) : null}

          {included.weekly ? (
            <Stack gap="xs">
              <Row justify="between" align="center">
                <Text weight="medium" size="sm">
                  每周总额度
                </Text>
                <Badge tone={pickQuotaTone(included.weekly.remaining_percent, 20)}>
                  剩余 {Math.round(included.weekly.remaining_percent)}%
                </Badge>
              </Row>
              <Progress
                label="每周总额度"
                labelHidden
                value={Math.max(0, Math.min(100, Math.round(included.weekly.remaining_percent)))}
              />
              {included.weekly.resets_at ? (
                <Text muted size="xs">
                  重置倒计时：{formatTimeUntil(included.weekly.resets_at)}
                </Text>
              ) : null}
            </Stack>
          ) : null}

          {purchasedUsd > 0 ? (
            <Row justify="between" align="center">
              <Text muted size="xs">
                额外充值余额
              </Text>
              <Badge tone="accent">{formatUsd(purchasedUsd)}</Badge>
            </Row>
          ) : null}
        </Stack>
      </Card>
    )
  }

  // 情况 3：纯按量充值账户
  if (purchasedUsd > 0) {
    return (
      <Card title="账户余额" description="Ollama Cloud 按量充值余额">
        <Row justify="between" align="center">
          <Text weight="semibold" size="md">
            {formatUsd(purchasedUsd)}
          </Text>
          <Badge tone="accent">按量余额</Badge>
        </Row>
      </Card>
    )
  }

  return null
}

/**
 * 渲染指定统计周期内的请求次数、花费、Token 消耗及最近活跃时间分片列表。
 *
 * @param props 包含当前完整快照。
 */
function UsageBreakdownCard({ snapshot }: { snapshot: OllamaUsageSnapshot }) {
  const usage = snapshot.usage
  if (!usage) {
    return null
  }
  const { totals, buckets, granularity } = usage
  const cacheHitRate = computeCacheHitRate(totals.input_tokens, totals.cached_input_tokens)
  // 优先展示最新且有流量的 8 个时间分片（倒序排列，最新在最上）
  const activeBuckets = buckets.filter((b) => b.request_count > 0 || b.usage_usd > 0)
  const displayBuckets = (activeBuckets.length > 0 ? activeBuckets : buckets).slice(-8).reverse()

  return (
    <Card title={`用量明细（${snapshot.range}）`} description="推理请求、消费与 Token 统计">
      <Stack gap="sm">
        <Row justify="between" align="center">
          <Text muted size="xs">
            消费金额
          </Text>
          <Text weight="semibold" size="sm">
            {formatUsd(totals.usage_usd)}
          </Text>
        </Row>
        <Row justify="between" align="center">
          <Text muted size="xs">
            总请求次数
          </Text>
          <Text weight="medium" size="sm">
            {`${totals.request_count} 次`}
          </Text>
        </Row>
        <Row justify="between" align="center">
          <Text muted size="xs">
            输入 / 缓存 / 输出 Token
          </Text>
          <Text size="xs">
            {formatTokens(totals.input_tokens)} / {formatTokens(totals.cached_input_tokens)}（{cacheHitRate}%） /{' '}
            {formatTokens(totals.output_tokens)}
          </Text>
        </Row>

        {displayBuckets.length > 0 ? (
          <Stack gap="xs">
            <Separator />
            <Text muted size="xs">
              最近时段明细
            </Text>
            <List label="最近时段明细">
              {displayBuckets.map((bucket) => {
                const label = formatBucketLabel(bucket.from, granularity)
                const desc = `${bucket.request_count} 次 · 输入 ${formatTokens(bucket.input_tokens)} / 输出 ${formatTokens(bucket.output_tokens)}`
                return (
                  <ListItem
                    key={bucket.from}
                    title={bucket.partial ? `${label}（进行中）` : label}
                    description={desc}
                    icon="bar-chart-3"
                  >
                    <Badge tone={bucket.partial ? 'accent' : 'neutral'}>
                      {formatUsd(bucket.usage_usd)}
                    </Badge>
                  </ListItem>
                )
              })}
            </List>
          </Stack>
        ) : null}
      </Stack>
    </Card>
  )
}

/**
 * 面板主组件。
 */
export default function OllamaUsagePanel() {
  const snapshot = read(snapshotAtom)
  const range = read(selectedRangeAtom)
  const loading = read(loadingAtom)
  const keyDraft = read(keyDraftAtom)
  const savingKey = read(savingKeyAtom)
  const keyNotice = read(keyNoticeAtom)

  const keyInfo = describeKeySource(snapshot?.keySource ?? 'none')

  return (
    <Stack gap="md">
      {/* 顶部标题与刷新操作栏 */}
      <Row justify="between" align="center">
        <Heading level={2}>Ollama Cloud 用量</Heading>
        <Button
          size="sm"
          icon="refresh"
          variant="outline"
          disabled={loading}
          onPress={() => loadUsage(true)}
        >
          {loading ? '刷新中…' : '刷新'}
        </Button>
      </Row>

      {/* 周期切换与官方账单外链 */}
      <Row justify="between" align="center" gap="sm">
        <Select
          label="统计周期"
          labelHidden
          value={range}
          options={RANGE_OPTIONS}
          disabled={loading}
          onChange={handleRangeChange}
        />
        <Link href="https://ollama.com/settings/keys">获取 API Key</Link>
      </Row>

      {/* 首次加载占位 */}
      {!snapshot && loading ? (
        <Row gap="xs" align="center">
          <Spinner label="正在获取 Ollama Cloud 用量" />
          <Text muted size="xs">
            正在同步 Ollama Cloud 额度…
          </Text>
        </Row>
      ) : null}

      {/* 错误提示卡片 */}
      {snapshot?.error ? (
        <Card title="刷新异常">
          <Text tone="danger" size="xs">
            {snapshot.error}
          </Text>
        </Card>
      ) : null}

      {/* 未配置 Key 引导，或已配置后的额度 + 用量明细 */}
      {snapshot && !snapshot.hasKey ? (
        <EmptyState
          icon="cloud"
          title="尚未配置 Ollama API Key"
          description="在下方粘贴你的 Ollama Cloud API Key（通过 Orca 加密保存），或在系统环境中设置 OLLAMA_API_KEY 即可在底部状态栏实时查看剩余额度。"
        />
      ) : null}

      {snapshot && snapshot.hasKey ? <QuotaCard snapshot={snapshot} /> : null}
      {snapshot && snapshot.hasKey ? <UsageBreakdownCard snapshot={snapshot} /> : null}

      {/* 最近更新时间提示 */}
      {snapshot?.updatedAt ? (
        <Text muted size="xs">
          最近更新：<RelativeTime at={snapshot.updatedAt} />
        </Text>
      ) : null}

      <Separator />

      {/* 加密 API Key 配置区 */}
      <Card title="API Key 配置" description="使用 Orca 本地加密存储，绝不明文写入配置文件">
        <Stack gap="sm">
          <Row justify="between" align="center">
            <Text muted size="xs">
              当前状态
            </Text>
            <Badge tone={keyInfo.tone}>{keyInfo.label}</Badge>
          </Row>

          <Input
            label="Ollama API Key"
            type="password"
            placeholder="粘贴你的 Ollama Cloud API Key"
            value={keyDraft}
            disabled={savingKey}
            onChange={(value) => set(keyDraftAtom, value)}
            onSubmit={handleSaveKey}
          />

          <Row gap="xs">
            <Button
              size="sm"
              tone="accent"
              disabled={savingKey}
              onPress={handleSaveKey}
            >
              {savingKey ? '校验中…' : '保存并刷新'}
            </Button>
            {snapshot?.keySource === 'secret' ? (
              <Button
                size="sm"
                variant="ghost"
                tone="danger"
                disabled={savingKey}
                onPress={handleClearKey}
              >
                清除 Key
              </Button>
            ) : null}
          </Row>

          {keyNotice ? (
            <Text muted size="xs">
              {keyNotice}
            </Text>
          ) : null}
        </Stack>
      </Card>
    </Stack>
  )
}
