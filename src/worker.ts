/**
 * Ollama Cloud Usage 插件后台 Worker。
 * 负责安全读取 API Key、定时轮询 Ollama Cloud 官方接口、持久化快照、
 * 实时更新 Orca 底部状态栏，并响应侧边栏面板与命令面板的交互请求。
 */
import type { OrcaWorkerApi } from 'orca/worker'
import {
  computeStatusBarView,
  DEFAULT_API_BASE_URL,
  fetchOllamaBalance,
  fetchOllamaUsage,
  normalizeBaseUrl,
  normalizeUsageRange,
  type FetchLike
} from './ollama'
import type { KeySource, OllamaUsageSnapshot, UsageRange } from './protocol'

/** 加密密钥库中保存 Ollama API Key 的键名。 */
export const SECRET_KEY_NAME = 'ollamaApiKey'

/** 持久化最新快照的 Storage 键名。 */
export const STORAGE_SNAPSHOT_KEY = 'snapshot'

/** 状态栏贡献项 ID（需与 orca-plugin.json 保持一致）。 */
const STATUS_BAR_ID = 'ollama-usage-status'

/** 运行时可注入的外部依赖（仅测试使用，生产环境默认走系统 fetch 与 process.env）。 */
export interface WorkerRuntimeDeps {
  /** 自定义 HTTP 请求函数。 */
  fetchFn?: FetchLike
  /** 自定义读取环境变量函数。 */
  getEnvKey?: () => string | undefined
}

/** 内部读取到的插件配置结构。 */
interface ResolvedSettings {
  refreshMinutes: number
  defaultRange: UsageRange
  apiBaseUrl: string
  warningThresholdPercent: number
}

/** 模块级定时器与依赖引用，确保 deactivate 时彻底清理资源。 */
let pollTimer: ReturnType<typeof setInterval> | null = null
let activeDeps: WorkerRuntimeDeps = {}

/**
 * 为单元测试注入自定义运行时依赖（不传则恢复默认生产行为）。
 *
 * @param deps 测试注入依赖。
 */
export function setWorkerRuntimeDeps(deps: WorkerRuntimeDeps = {}): void {
  activeDeps = deps
}

/**
 * 构造空快照（用于首次启动或清除 Key 后的初始状态）。
 *
 * @param range 当前统计周期。
 * @param hasKey 是否有可用 API Key。
 * @param keySource 当前 Key 来源。
 * @param error 可选错误信息。
 * @returns 初始化快照对象。
 */
function createEmptySnapshot(
  range: UsageRange,
  hasKey: boolean,
  keySource: KeySource,
  error: string | null = null
): OllamaUsageSnapshot {
  return {
    range,
    hasKey,
    keySource,
    balance: null,
    usage: null,
    updatedAt: null,
    error
  }
}

/**
 * 从 Orca 设置中读取并规范化全部插件配置项。
 *
 * @param orca Worker 宿主 API。
 * @returns 带安全默认值与边界校验的配置对象。
 */
async function readSettings(orca: OrcaWorkerApi): Promise<ResolvedSettings> {
  const all = await orca.settings.get()
  const rawMinutes = Number(all.refreshMinutes ?? 5)
  const refreshMinutes = Number.isFinite(rawMinutes)
    ? Math.max(1, Math.min(120, Math.round(rawMinutes)))
    : 5
  const rawWarn = Number(all.warningThresholdPercent ?? 20)
  const warningThresholdPercent = Number.isFinite(rawWarn)
    ? Math.max(1, Math.min(90, Math.round(rawWarn)))
    : 20

  return {
    refreshMinutes,
    defaultRange: normalizeUsageRange(all.defaultRange),
    apiBaseUrl: normalizeBaseUrl(all.apiBaseUrl ?? DEFAULT_API_BASE_URL),
    warningThresholdPercent
  }
}

/**
 * 按优先级解析当前可用的 Ollama API Key（加密密钥库优先，其次环境变量 `OLLAMA_API_KEY`）。
 *
 * @param orca Worker 宿主 API。
 * @returns Key 内容及其来源标识（若未配置则 `apiKey` 为 null）。
 */
async function resolveApiKey(
  orca: OrcaWorkerApi
): Promise<{ apiKey: string | null; keySource: KeySource }> {
  const secretKey = await orca.secrets.get(SECRET_KEY_NAME)
  if (typeof secretKey === 'string' && secretKey.trim().length > 0) {
    return { apiKey: secretKey.trim(), keySource: 'secret' }
  }

  const envKey = activeDeps.getEnvKey ? activeDeps.getEnvKey() : process.env.OLLAMA_API_KEY
  if (typeof envKey === 'string' && envKey.trim().length > 0) {
    return { apiKey: envKey.trim(), keySource: 'env' }
  }

  return { apiKey: null, keySource: 'none' }
}

/**
 * 从插件存储读取已缓存的快照，并做基本结构校验。
 *
 * @param orca Worker 宿主 API。
 * @returns 缓存快照或 null。
 */
async function readStoredSnapshot(orca: OrcaWorkerApi): Promise<OllamaUsageSnapshot | null> {
  const stored = await orca.storage.get(STORAGE_SNAPSHOT_KEY)
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) {
    return null
  }
  const obj = stored as Record<string, unknown>
  if (typeof obj.range !== 'string' || typeof obj.hasKey !== 'boolean') {
    return null
  }
  return stored as unknown as OllamaUsageSnapshot
}

/**
 * 将快照转换为不含 `undefined` 键的纯 JSON 对象，确保 `orca.storage.set` 严格校验通过。
 *
 * @param snapshot 待持久化的快照。
 * @returns 纯 JSON 对象。
 */
function toPlainJson(snapshot: OllamaUsageSnapshot): Record<string, unknown> {
  return JSON.parse(JSON.stringify(snapshot)) as Record<string, unknown>
}

/**
 * 将最新快照同步到底部状态栏与所有已打开的侧边栏面板。
 *
 * @param orca Worker 宿主 API。
 * @param snapshot 最新快照。
 * @param warningThresholdPercent 低额度告警阈值。
 */
async function publishSnapshot(
  orca: OrcaWorkerApi,
  snapshot: OllamaUsageSnapshot,
  warningThresholdPercent: number
): Promise<void> {
  const statusBar = computeStatusBarView(snapshot, warningThresholdPercent)
  try {
    await orca.host.call('statusBar.update', {
      id: STATUS_BAR_ID,
      text: statusBar.text,
      tone: statusBar.tone,
      tooltip: statusBar.tooltip,
      visible: true
    })
  } catch (err) {
    // 某些测试或旧宿主可能不支持 statusBar.update，记录日志但不阻断面板返回
    orca.log(`statusBar.update skipped: ${err instanceof Error ? err.message : String(err)}`)
  }
  orca.panels.post('usage.updated', snapshot)
}

/**
 * 执行一次完整的 Ollama Cloud 余额与用量刷新，持久化快照并广播到 UI。
 * 若发生网络或鉴权失败，保留上一次成功的 balance/usage 数据，同时写入友好错误提示。
 *
 * @param orca Worker 宿主 API。
 * @param requestedRange 可选统计周期，未传则使用设置中的默认周期。
 * @param signal 可选取消信号。
 * @returns 刷新后的最新快照。
 */
async function refreshSnapshot(
  orca: OrcaWorkerApi,
  requestedRange?: UsageRange,
  signal?: AbortSignal
): Promise<OllamaUsageSnapshot> {
  const settings = await readSettings(orca)
  const range = requestedRange ? normalizeUsageRange(requestedRange) : settings.defaultRange
  const { apiKey, keySource } = await resolveApiKey(orca)
  const previous = await readStoredSnapshot(orca)

  if (!apiKey) {
    const empty = createEmptySnapshot(range, false, 'none', null)
    await orca.storage.set(STORAGE_SNAPSHOT_KEY, toPlainJson(empty))
    await publishSnapshot(orca, empty, settings.warningThresholdPercent)
    return empty
  }

  try {
    const [balance, usage] = await Promise.all([
      fetchOllamaBalance(settings.apiBaseUrl, apiKey, signal, activeDeps.fetchFn),
      fetchOllamaUsage(settings.apiBaseUrl, apiKey, range, signal, activeDeps.fetchFn)
    ])

    const next: OllamaUsageSnapshot = {
      range,
      hasKey: true,
      keySource,
      balance,
      usage,
      updatedAt: Date.now(),
      error: null
    }
    await orca.storage.set(STORAGE_SNAPSHOT_KEY, toPlainJson(next))
    await publishSnapshot(orca, next, settings.warningThresholdPercent)
    return next
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    const fallback: OllamaUsageSnapshot = {
      range,
      hasKey: true,
      keySource,
      balance: previous?.balance ?? null,
      usage: previous?.range === range ? (previous?.usage ?? null) : null,
      updatedAt: previous?.updatedAt ?? null,
      error: message
    }
    await orca.storage.set(STORAGE_SNAPSHOT_KEY, toPlainJson(fallback))
    await publishSnapshot(orca, fallback, settings.warningThresholdPercent)
    return fallback
  }
}

/**
 * 启动或重建后台定时轮询器，并确保使用 `unref()` 避免阻止测试进程退出。
 *
 * @param orca Worker 宿主 API。
 * @param refreshMinutes 轮询周期（分钟）。
 */
function schedulePolling(orca: OrcaWorkerApi, refreshMinutes: number): void {
  if (pollTimer) {
    clearInterval(pollTimer)
    pollTimer = null
  }
  const intervalMs = Math.max(1, refreshMinutes) * 60_000
  pollTimer = setInterval(() => {
    void refreshSnapshot(orca)
  }, intervalMs)
  if (typeof pollTimer.unref === 'function') {
    pollTimer.unref()
  }
}

/**
 * Orca Worker 启动入口：注册面板请求处理器、命令、配置变更监听及后台定时刷新。
 *
 * @param orca Orca 传入的 Worker 宿主 API。
 */
export default function activate(orca: OrcaWorkerApi): void {
  // 1. 面板获取快照：有缓存且周期一致时秒回；若切换了周期或尚未拉取则实时请求
  orca.panels.handle('usage.get', async (input, { signal }) => {
    const settings = await readSettings(orca)
    const range = input?.range ? normalizeUsageRange(input.range) : settings.defaultRange
    const { apiKey, keySource } = await resolveApiKey(orca)
    const cached = await readStoredSnapshot(orca)

    if (!apiKey) {
      const empty = createEmptySnapshot(range, false, 'none', null)
      await publishSnapshot(orca, empty, settings.warningThresholdPercent)
      return empty
    }

    if (cached && cached.hasKey && cached.range === range && cached.balance && !cached.error) {
      const synced: OllamaUsageSnapshot = { ...cached, keySource }
      await publishSnapshot(orca, synced, settings.warningThresholdPercent)
      return synced
    }

    return refreshSnapshot(orca, range, signal)
  })

  // 2. 面板手动刷新或切换时间范围
  orca.panels.handle('usage.refresh', async (input, { signal }) => {
    return refreshSnapshot(orca, input?.range, signal)
  })

  // 3. 保存 API Key 到 Orca 加密密钥库并立即验证拉取
  orca.panels.handle('key.save', async ({ apiKey }, { signal }) => {
    const cleaned = typeof apiKey === 'string' ? apiKey.trim() : ''
    if (!cleaned) {
      throw new Error('请输入有效的 Ollama API Key')
    }
    await orca.secrets.set(SECRET_KEY_NAME, cleaned)
    const cached = await readStoredSnapshot(orca)
    return refreshSnapshot(orca, cached?.range, signal)
  })

  // 4. 清除已保存的加密 API Key
  orca.panels.handle('key.clear', async () => {
    await orca.secrets.delete(SECRET_KEY_NAME)
    const settings = await readSettings(orca)
    const { apiKey, keySource } = await resolveApiKey(orca)
    if (apiKey) {
      // 若环境变量仍存在 OLLAMA_API_KEY，则回退展示环境变量来源
      return refreshSnapshot(orca, settings.defaultRange)
    }
    const cleared = createEmptySnapshot(settings.defaultRange, false, keySource, null)
    await orca.storage.set(STORAGE_SNAPSHOT_KEY, toPlainJson(cleared))
    await publishSnapshot(orca, cleared, settings.warningThresholdPercent)
    return cleared
  })

  // 5. 注册状态栏点击 / 命令面板触发命令
  orca.commands.register('ollama-usage.refresh', async () => {
    const cached = await readStoredSnapshot(orca)
    const snapshot = await refreshSnapshot(orca, cached?.range)
    const view = computeStatusBarView(snapshot)
    return view.text
  })

  orca.commands.register('ollama-usage.clearKey', async () => {
    await orca.secrets.delete(SECRET_KEY_NAME)
    const settings = await readSettings(orca)
    const cleared = createEmptySnapshot(settings.defaultRange, false, 'none', null)
    await orca.storage.set(STORAGE_SNAPSHOT_KEY, toPlainJson(cleared))
    await publishSnapshot(orca, cleared, settings.warningThresholdPercent)
    return '已清除保存的 Ollama API Key'
  })

  // 6. 监听用户在设置中修改刷新间隔、默认周期或告警阈值
  orca.settings.onDidChange(async () => {
    const settings = await readSettings(orca)
    schedulePolling(orca, settings.refreshMinutes)
    const cached = await readStoredSnapshot(orca)
    if (cached && cached.hasKey) {
      await publishSnapshot(orca, cached, settings.warningThresholdPercent)
    }
  })

  // 7. 启动初始化：先用缓存刷新状态栏，若已有 Key 则触发一次异步拉取并开启后台轮询
  void (async () => {
    const settings = await readSettings(orca)
    const { apiKey, keySource } = await resolveApiKey(orca)
    const cached = await readStoredSnapshot(orca)
    if (cached && cached.hasKey && apiKey) {
      await publishSnapshot(orca, { ...cached, keySource }, settings.warningThresholdPercent)
    } else if (!apiKey) {
      await publishSnapshot(
        orca,
        createEmptySnapshot(settings.defaultRange, false, 'none', null),
        settings.warningThresholdPercent
      )
    }

    schedulePolling(orca, settings.refreshMinutes)
    if (apiKey) {
      await refreshSnapshot(orca, cached?.range ?? settings.defaultRange)
    }
  })()
}

/**
 * Worker 停止前的资源清理钩子，确保停止后台轮询定时器。
 */
export function deactivate(): void {
  if (pollTimer) {
    clearInterval(pollTimer)
    pollTimer = null
  }
}
