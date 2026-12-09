/**
 * Ollama Cloud 官方余额与用量 API 客户端及状态栏/界面格式化纯函数。
 * 所有网络调用支持依赖注入 `fetchFn`，方便在单元测试中零外网依赖地验证全部边界分支。
 */
import type {
  BalanceData,
  OllamaUsageSnapshot,
  StatusTone,
  UsageData,
  UsageRange
} from './protocol'

/** 默认的 Ollama Cloud 官方 API 基础地址。 */
export const DEFAULT_API_BASE_URL = 'https://ollama.com'

/** 单次 HTTP 请求的默认超时时间（毫秒）。 */
const REQUEST_TIMEOUT_MS = 15_000

/** 与全局 `fetch` 兼容的最小函数签名，便于测试注入桩实现。 */
export type FetchLike = (
  input: string,
  init?: {
    method?: string
    headers?: Record<string, string>
    signal?: AbortSignal
  }
) => Promise<{
  ok: boolean
  status: number
  statusText: string
  json(): Promise<unknown>
  text(): Promise<string>
}>

/** 状态栏渲染所需的结构化参数。 */
export interface StatusBarView {
  /** 状态栏显示的精简文本。 */
  text: string
  /** 状态栏语义色彩。 */
  tone: StatusTone
  /** 鼠标悬停时展示的详细提示文案。 */
  tooltip: string
}

/**
 * 规范化用户配置的 API 基础地址，去除尾部斜杠并校验协议合法性。
 *
 * @param rawUrl 用户填写的原始地址，留空时回退到官方地址。
 * @returns 合法且不含尾部斜杠的基础 URL。
 */
export function normalizeBaseUrl(rawUrl: unknown): string {
  if (typeof rawUrl !== 'string' || rawUrl.trim().length === 0) {
    return DEFAULT_API_BASE_URL
  }
  const trimmed = rawUrl.trim().replace(/\/+$/, '')
  if (!/^https?:\/\/[^/\s]+/i.test(trimmed)) {
    return DEFAULT_API_BASE_URL
  }
  return trimmed
}

/**
 * 校验并规范化时间范围参数，确保只接受 `24h` / `7d` / `30d`。
 *
 * @param rawRange 待校验的范围值。
 * @returns 合法的 `UsageRange`，非法时回退为 `24h`。
 */
export function normalizeUsageRange(rawRange: unknown): UsageRange {
  if (rawRange === '24h' || rawRange === '7d' || rawRange === '30d') {
    return rawRange
  }
  return '24h'
}

/**
 * 将美元金额格式化为适合状态栏与面板阅读的字符串。
 *
 * @param amount 金额（USD）。
 * @returns 格式化后的金额文本（例如 `$72.50`、`$0.0172`）。
 */
export function formatUsd(amount: number | undefined | null): string {
  if (typeof amount !== 'number' || !Number.isFinite(amount)) {
    return '$0.00'
  }
  const abs = Math.abs(amount)
  if (abs > 0 && abs < 0.01) {
    return `$${amount.toFixed(4)}`
  }
  return `$${amount.toFixed(2)}`
}

/**
 * 将 Token 数量格式化为紧凑易读的单位（K / M / B）。
 *
 * @param count Token 计数。
 * @returns 格式化字符串（例如 `106.0K`、`1.25M`）。
 */
export function formatTokens(count: number | undefined | null): string {
  if (typeof count !== 'number' || !Number.isFinite(count) || count <= 0) {
    return '0'
  }
  if (count >= 1_000_000_000) {
    return `${(count / 1_000_000_000).toFixed(2)}B`
  }
  if (count >= 1_000_000) {
    return `${(count / 1_000_000).toFixed(2)}M`
  }
  if (count >= 1_000) {
    return `${(count / 1_000).toFixed(1)}K`
  }
  return `${Math.round(count)}`
}

/**
 * 计算输入缓存命中率（百分比，0~100）。
 *
 * @param inputTokens 标准输入 Token 数。
 * @param cachedTokens 缓存命中 Token 数。
 * @returns 百分比整数，总输入为 0 时返回 0。
 */
export function computeCacheHitRate(inputTokens: number, cachedTokens: number): number {
  const total = Math.max(0, inputTokens) + Math.max(0, cachedTokens)
  if (total <= 0) {
    return 0
  }
  return Math.round((Math.max(0, cachedTokens) / total) * 100)
}

/**
 * 将 ISO 8601 重置时间格式化为剩余倒计时中文描述（如 `3小时25分钟后`）。
 *
 * @param isoTime 目标重置时间的 ISO 字符串。
 * @param nowMs 当前时间戳（毫秒），默认取 `Date.now()`。
 * @returns 易读的剩余时间文案；解析失败返回空字符串。
 */
export function formatTimeUntil(isoTime: string | undefined, nowMs = Date.now()): string {
  if (!isoTime) {
    return ''
  }
  const targetMs = Date.parse(isoTime)
  if (!Number.isFinite(targetMs)) {
    return ''
  }
  const diffMin = Math.max(0, Math.round((targetMs - nowMs) / 60_000))
  if (diffMin <= 0) {
    return '即将重置'
  }
  const days = Math.floor(diffMin / (60 * 24))
  const hours = Math.floor((diffMin % (60 * 24)) / 60)
  const mins = diffMin % 60
  if (days > 0) {
    return hours > 0 ? `${days}天${hours}小时后` : `${days}天后`
  }
  if (hours > 0) {
    return mins > 0 ? `${hours}小时${mins}分钟后` : `${hours}小时后`
  }
  return `${mins}分钟后`
}

/**
 * 将 ISO 时间格式化为简洁的本地月-日 时:分文本，便于在分片列表中展示。
 *
 * @param isoTime ISO 8601 字符串。
 * @param granularity 分片粒度（`day` 时仅显示日期）。
 * @returns 本地时间简写。
 */
export function formatBucketLabel(isoTime: string, granularity?: string): string {
  const date = new Date(isoTime)
  if (!Number.isFinite(date.getTime())) {
    return isoTime
  }
  const pad = (n: number) => String(n).padStart(2, '0')
  const md = `${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
  if (granularity === 'day') {
    return md
  }
  return `${md} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/**
 * 执行带鉴权头与超时控制的 JSON GET 请求。
 *
 * @param url 完整请求地址。
 * @param apiKey Ollama Cloud API Key。
 * @param signal 可选外部中止信号。
 * @param fetchFn 可注入的 fetch 实现。
 * @returns 解析后的 JSON 对象。
 */
async function requestOllamaJson(
  url: string,
  apiKey: string,
  signal?: AbortSignal,
  fetchFn: FetchLike = fetch as unknown as FetchLike
): Promise<unknown> {
  // 使用独立的 AbortController 合并超时与外部取消信号，兼容跨 VM 上下文的 AbortSignal
  const controller = new AbortController()
  const timer = setTimeout(() => {
    controller.abort(new Error('请求 Ollama API 超时'))
  }, REQUEST_TIMEOUT_MS)
  if (typeof timer.unref === 'function') {
    timer.unref()
  }

  const onExternalAbort = () => {
    controller.abort(signal?.reason)
  }
  if (signal) {
    if (signal.aborted) {
      clearTimeout(timer)
      controller.abort(signal.reason)
    } else if (typeof signal.addEventListener === 'function') {
      signal.addEventListener('abort', onExternalAbort, { once: true })
    }
  }

  try {
    const response = await fetchFn(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: 'application/json',
        'User-Agent': 'orca-ollama-usage/0.1.0'
      },
      signal: controller.signal
    })

    if (!response.ok) {
      let detail = ''
      try {
        detail = (await response.text()).trim().slice(0, 160)
      } catch {
        detail = ''
      }
      if (response.status === 401 || response.status === 403) {
        throw new Error(`API Key 无效或无权限（HTTP ${response.status}），请检查 Ollama API Key`)
      }
      if (response.status === 429) {
        throw new Error('请求过于频繁（HTTP 429），请稍后刷新')
      }
      throw new Error(
        `Ollama API 返回异常（HTTP ${response.status}${detail ? `: ${detail}` : ''}）`
      )
    }

    return response.json()
  } finally {
    clearTimeout(timer)
    if (signal && typeof signal.removeEventListener === 'function') {
      signal.removeEventListener('abort', onExternalAbort)
    }
  }
}

/**
 * 拉取 Ollama Cloud 当前账户余额与套餐剩余额度（`GET /api/balance`）。
 *
 * @param baseUrl API 基础地址。
 * @param apiKey Ollama API Key。
 * @param signal 可选取消信号。
 * @param fetchFn 可注入的 fetch 实现。
 * @returns 标准化的余额与配额对象。
 */
export async function fetchOllamaBalance(
  baseUrl: string,
  apiKey: string,
  signal?: AbortSignal,
  fetchFn?: FetchLike
): Promise<BalanceData> {
  const url = `${normalizeBaseUrl(baseUrl)}/api/balance`
  const raw = (await requestOllamaJson(url, apiKey, signal, fetchFn)) as Record<string, unknown>
  if (!raw || typeof raw !== 'object') {
    throw new Error('Ollama /api/balance 返回格式无效')
  }
  return raw as BalanceData
}

/**
 * 拉取指定时间窗口内的 Ollama Cloud 用量汇总与分片明细（`GET /api/usage?range=...`）。
 *
 * @param baseUrl API 基础地址。
 * @param apiKey Ollama API Key。
 * @param range 统计周期（`24h` / `7d` / `30d`）。
 * @param signal 可选取消信号。
 * @param fetchFn 可注入的 fetch 实现。
 * @returns 标准化的用量对象。
 */
export async function fetchOllamaUsage(
  baseUrl: string,
  apiKey: string,
  range: UsageRange,
  signal?: AbortSignal,
  fetchFn?: FetchLike
): Promise<UsageData> {
  const safeRange = normalizeUsageRange(range)
  const url = `${normalizeBaseUrl(baseUrl)}/api/usage?range=${encodeURIComponent(safeRange)}`
  const raw = (await requestOllamaJson(url, apiKey, signal, fetchFn)) as Record<string, unknown>
  if (!raw || typeof raw !== 'object') {
    throw new Error('Ollama /api/usage 返回格式无效')
  }

  const totalsRaw = (raw.totals && typeof raw.totals === 'object'
    ? raw.totals
    : {}) as Record<string, unknown>
  const bucketsRaw = Array.isArray(raw.buckets) ? raw.buckets : []

  return {
    range: safeRange,
    scope: typeof raw.scope === 'string' ? raw.scope : undefined,
    granularity: typeof raw.granularity === 'string' ? raw.granularity : undefined,
    from: typeof raw.from === 'string' ? raw.from : undefined,
    until: typeof raw.until === 'string' ? raw.until : undefined,
    totals: {
      request_count: Number(totalsRaw.request_count ?? 0) || 0,
      usage_usd: Number(totalsRaw.usage_usd ?? 0) || 0,
      input_tokens: Number(totalsRaw.input_tokens ?? 0) || 0,
      cached_input_tokens: Number(totalsRaw.cached_input_tokens ?? 0) || 0,
      output_tokens: Number(totalsRaw.output_tokens ?? 0) || 0
    },
    buckets: bucketsRaw
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map((item) => ({
        from: String(item.from ?? ''),
        until: String(item.until ?? ''),
        partial: item.partial === true,
        request_count: Number(item.request_count ?? 0) || 0,
        usage_usd: Number(item.usage_usd ?? 0) || 0,
        input_tokens: Number(item.input_tokens ?? 0) || 0,
        cached_input_tokens: Number(item.cached_input_tokens ?? 0) || 0,
        output_tokens: Number(item.output_tokens ?? 0) || 0
      }))
  }
}

/**
 * 根据剩余额度百分比与用户告警阈值，计算状态栏语义色。
 *
 * @param remainingPercent 剩余百分比（0~100）。
 * @param warningThreshold 告警阈值（例如 20）。
 * @returns 语义色级别。
 */
export function pickQuotaTone(remainingPercent: number, warningThreshold: number): StatusTone {
  const safeThreshold = Math.max(1, Math.min(90, warningThreshold))
  if (remainingPercent <= Math.max(5, Math.floor(safeThreshold / 2))) {
    return 'danger'
  }
  if (remainingPercent <= safeThreshold) {
    return 'warning'
  }
  return 'success'
}

/**
 * 根据当前完整快照生成 Orca 底部状态栏的文案、色彩和悬停提示。
 * 同时兼容新版金额额度池、旧版 session/weekly 百分比套餐以及纯充值账户。
 *
 * @param snapshot 当前插件缓存的完整快照。
 * @param warningThresholdPercent 低额度告警阈值（%）。
 * @param nowMs 当前时间戳（毫秒），便于单元测试固定时间。
 * @returns 状态栏渲染参数。
 */
export function computeStatusBarView(
  snapshot: OllamaUsageSnapshot,
  warningThresholdPercent = 20,
  nowMs = Date.now()
): StatusBarView {
  // 1. 未配置 API Key 时给出温和引导提示
  if (!snapshot.hasKey) {
    return {
      text: 'Ollama 未配置 Key',
      tone: 'warning',
      tooltip: '打开右侧「Ollama Cloud 用量」面板填写 API Key，或配置环境变量 OLLAMA_API_KEY'
    }
  }

  // 2. 拉取失败且无旧数据时展示异常状态
  if (snapshot.error && !snapshot.balance) {
    return {
      text: 'Ollama 拉取失败',
      tone: 'danger',
      tooltip: `${snapshot.error}（点击重试）`
    }
  }

  const balance = snapshot.balance
  const included = balance?.included
  const purchasedUsd = balance?.purchased?.balance_usd ?? 0

  // 3. 新版套餐：按赠送金额池计算剩余百分比与金额
  if (
    included &&
    typeof included.balance_usd === 'number' &&
    typeof included.allowance_usd === 'number' &&
    included.allowance_usd > 0
  ) {
    const pct = Math.max(
      0,
      Math.min(100, Math.round((included.balance_usd / included.allowance_usd) * 100))
    )
    const extra = purchasedUsd > 0 ? ` +${formatUsd(purchasedUsd)}` : ''
    const resetHint = formatTimeUntil(included.period?.until, nowMs)
    const usageLine = snapshot.usage
      ? `\n${snapshot.range} 消费 ${formatUsd(snapshot.usage.totals.usage_usd)} · ${snapshot.usage.totals.request_count} 次请求`
      : ''
    const errLine = snapshot.error ? `\n最近刷新失败：${snapshot.error}` : ''
    return {
      text: `Ollama ${pct}% (${formatUsd(included.balance_usd)}${extra})`,
      tone: snapshot.error ? 'warning' : pickQuotaTone(pct, warningThresholdPercent),
      tooltip:
        `Ollama Cloud 剩余 ${formatUsd(included.balance_usd)} / ${formatUsd(included.allowance_usd)}（${pct}%）` +
        (purchasedUsd > 0 ? `，充值余额 ${formatUsd(purchasedUsd)}` : '') +
        (resetHint ? `\n周期重置：${resetHint}` : '') +
        usageLine +
        errLine +
        '\n点击刷新最新用量'
    }
  }

  // 4. 旧版套餐：按 session / weekly 剩余百分比展示（与底部 Antigravity 风格一致）
  if (included && (included.session || included.weekly)) {
    const parts: string[] = []
    const percents: number[] = []
    if (included.session) {
      const sp = Math.round(included.session.remaining_percent)
      parts.push(`5h ${sp}%`)
      percents.push(sp)
    }
    if (included.weekly) {
      const wp = Math.round(included.weekly.remaining_percent)
      parts.push(`周 ${wp}%`)
      percents.push(wp)
    }
    const minPct = percents.length > 0 ? Math.min(...percents) : 100
    const resetSession = formatTimeUntil(included.session?.resets_at, nowMs)
    const resetWeekly = formatTimeUntil(included.weekly?.resets_at, nowMs)
    const tooltipLines = [`Ollama Cloud 剩余额度：${parts.join(' · ')}`]
    if (resetSession) tooltipLines.push(`会话重置：${resetSession}`)
    if (resetWeekly) tooltipLines.push(`周额度重置：${resetWeekly}`)
    if (purchasedUsd > 0) tooltipLines.push(`充值余额：${formatUsd(purchasedUsd)}`)
    if (snapshot.error) tooltipLines.push(`最近刷新失败：${snapshot.error}`)
    tooltipLines.push('点击刷新最新用量')

    return {
      text: `Ollama ${parts.join(' · ')}`,
      tone: snapshot.error ? 'warning' : pickQuotaTone(minPct, warningThresholdPercent),
      tooltip: tooltipLines.join('\n')
    }
  }

  // 5. 仅有额外充值余额的按量账户
  if (purchasedUsd > 0) {
    return {
      text: `Ollama ${formatUsd(purchasedUsd)}`,
      tone: snapshot.error ? 'warning' : 'accent',
      tooltip: `Ollama Cloud 充值余额：${formatUsd(purchasedUsd)}\n点击刷新最新用量`
    }
  }

  // 6. 已配置 Key 但尚未完成首次拉取
  return {
    text: 'Ollama 同步中…',
    tone: 'neutral',
    tooltip: '正在获取 Ollama Cloud 余额与用量，点击可立即刷新'
  }
}
