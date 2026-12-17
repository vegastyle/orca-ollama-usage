/**
 * Ollama Cloud Usage background worker.
 * Securely resolves the API key, polls official Ollama Cloud endpoints, caches snapshots,
 * updates Orca's bottom status bar, and handles sidebar panel and command palette requests.
 */
import type { OrcaWorkerApi } from 'orca/worker'
import {
  getMessages,
  normalizeLanguagePreference,
  resolveLocale,
  type LanguagePreference,
  type SupportedLocale
} from './i18n'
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

/** Secret key name in Orca's encrypted secret store. */
export const SECRET_KEY_NAME = 'ollamaApiKey'

/** Storage key name for persisting the latest usage snapshot. */
export const STORAGE_SNAPSHOT_KEY = 'snapshot'

/** Storage key name for caching Orca's UI locale reported by the sidebar panel. */
export const STORAGE_UI_LOCALE_KEY = 'uiLocale'

/** Status bar contribution ID (must match `orca-plugin.json`). */
const STATUS_BAR_ID = 'ollama-usage-status'

/** Injectable runtime dependencies for offline unit testing. */
export interface WorkerRuntimeDeps {
  /** Custom HTTP fetch function. */
  fetchFn?: FetchLike
  /** Custom environment variable reader for `OLLAMA_API_KEY`. */
  getEnvKey?: () => string | undefined
  /** Custom fallback locale reader when no panel UI locale has been reported yet. */
  getSystemLocale?: () => string | undefined
}

/** Normalized plugin settings read from Orca. */
interface ResolvedSettings {
  language: LanguagePreference
  refreshMinutes: number
  defaultRange: UsageRange
  apiBaseUrl: string
  warningThresholdPercent: number
}

/** Module-level timer and injected dependency references cleaned up on `deactivate`. */
let pollTimer: ReturnType<typeof setInterval> | null = null
let activeDeps: WorkerRuntimeDeps = {}

/**
 * Override runtime dependencies for unit testing (pass nothing to restore production defaults).
 *
 * @param deps Test dependency overrides.
 */
export function setWorkerRuntimeDeps(deps: WorkerRuntimeDeps = {}): void {
  activeDeps = deps
}

/**
 * Safely read a host environment variable without requiring `@types/node` in `tsconfig.json`.
 */
function readEnvVar(name: string): string | undefined {
  const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process
  return proc?.env?.[name]
}

/**
 * Detect host system locale as a fallback before any panel reports `env.locale`.
 */
function detectSystemLocale(): string | undefined {
  if (activeDeps.getSystemLocale) {
    return activeDeps.getSystemLocale()
  }
  const envLocale = readEnvVar('LC_ALL') || readEnvVar('LC_MESSAGES') || readEnvVar('LANG')
  if (typeof envLocale === 'string' && envLocale.trim().length > 0) {
    return envLocale.trim()
  }
  try {
    return Intl.DateTimeFormat().resolvedOptions().locale
  } catch {
    return undefined
  }
}

/**
 * Resolve the effective worker/status-bar locale and optionally persist a newly reported UI locale.
 *
 * @param orca Worker host API.
 * @param languageSetting Configured `language` preference (`auto` | `en` | `zh`).
 * @param reportedUiLocale Optional `env.locale` sent by the panel.
 * @returns Effective `'en'` or `'zh'` locale.
 */
async function resolveWorkerLocale(
  orca: OrcaWorkerApi,
  languageSetting: LanguagePreference,
  reportedUiLocale?: string
): Promise<SupportedLocale> {
  const cleanedUiLocale =
    typeof reportedUiLocale === 'string' && reportedUiLocale.trim().length > 0
      ? reportedUiLocale.trim()
      : undefined

  if (cleanedUiLocale) {
    await orca.storage.set(STORAGE_UI_LOCALE_KEY, cleanedUiLocale)
  }

  if (languageSetting === 'en' || languageSetting === 'zh') {
    return languageSetting
  }

  if (cleanedUiLocale) {
    return resolveLocale('auto', cleanedUiLocale)
  }

  const storedLocale = await orca.storage.get(STORAGE_UI_LOCALE_KEY)
  if (typeof storedLocale === 'string' && storedLocale.trim().length > 0) {
    return resolveLocale('auto', storedLocale)
  }

  return resolveLocale('auto', detectSystemLocale())
}

/**
 * Create an empty initial snapshot (used on cold start or after clearing the API key).
 */
function createEmptySnapshot(
  range: UsageRange,
  hasKey: boolean,
  keySource: KeySource,
  language: LanguagePreference = 'auto',
  error: string | null = null
): OllamaUsageSnapshot {
  return {
    range,
    hasKey,
    keySource,
    language,
    balance: null,
    usage: null,
    updatedAt: null,
    error
  }
}

/**
 * Read and normalize all plugin settings from Orca.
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
    language: normalizeLanguagePreference(all.language),
    refreshMinutes,
    defaultRange: normalizeUsageRange(all.defaultRange),
    apiBaseUrl: normalizeBaseUrl(all.apiBaseUrl ?? DEFAULT_API_BASE_URL),
    warningThresholdPercent
  }
}

/**
 * Resolve the active Ollama API key (encrypted secret store takes priority over `OLLAMA_API_KEY`).
 */
async function resolveApiKey(
  orca: OrcaWorkerApi
): Promise<{ apiKey: string | null; keySource: KeySource }> {
  const secretKey = await orca.secrets.get(SECRET_KEY_NAME)
  if (typeof secretKey === 'string' && secretKey.trim().length > 0) {
    return { apiKey: secretKey.trim(), keySource: 'secret' }
  }

  const envKey = activeDeps.getEnvKey ? activeDeps.getEnvKey() : readEnvVar('OLLAMA_API_KEY')
  if (typeof envKey === 'string' && envKey.trim().length > 0) {
    return { apiKey: envKey.trim(), keySource: 'env' }
  }

  return { apiKey: null, keySource: 'none' }
}

/**
 * Read and validate the cached snapshot from plugin storage.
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
 * Strip `undefined` keys so `orca.storage.set` accepts strict plain JSON objects.
 */
function toPlainJson(snapshot: OllamaUsageSnapshot): Record<string, unknown> {
  return JSON.parse(JSON.stringify(snapshot)) as Record<string, unknown>
}

/**
 * Publish the latest snapshot to Orca's status bar and broadcast it to open sidebar panels.
 */
async function publishSnapshot(
  orca: OrcaWorkerApi,
  snapshot: OllamaUsageSnapshot,
  warningThresholdPercent: number,
  locale: SupportedLocale
): Promise<void> {
  const statusBar = computeStatusBarView(snapshot, warningThresholdPercent, Date.now(), locale)
  try {
    await orca.host.call('statusBar.update', {
      id: STATUS_BAR_ID,
      text: statusBar.text,
      tone: statusBar.tone,
      tooltip: statusBar.tooltip,
      visible: true
    })
  } catch (err) {
    // Older hosts or isolated mocks may not implement statusBar.update; log without blocking panel responses
    orca.log(`statusBar.update skipped: ${err instanceof Error ? err.message : String(err)}`)
  }
  orca.panels.post('usage.updated', snapshot)
}

/**
 * Fetch fresh Ollama Cloud balance and usage, persist the snapshot, and broadcast to the UI.
 * Preserves previous balance/usage data when a transient network or auth error occurs.
 */
async function refreshSnapshot(
  orca: OrcaWorkerApi,
  requestedRange?: UsageRange,
  signal?: AbortSignal,
  reportedUiLocale?: string
): Promise<OllamaUsageSnapshot> {
  const settings = await readSettings(orca)
  const locale = await resolveWorkerLocale(orca, settings.language, reportedUiLocale)
  const range = requestedRange ? normalizeUsageRange(requestedRange) : settings.defaultRange
  const { apiKey, keySource } = await resolveApiKey(orca)
  const previous = await readStoredSnapshot(orca)

  if (!apiKey) {
    const empty = createEmptySnapshot(range, false, 'none', settings.language, null)
    await orca.storage.set(STORAGE_SNAPSHOT_KEY, toPlainJson(empty))
    await publishSnapshot(orca, empty, settings.warningThresholdPercent, locale)
    return empty
  }

  try {
    const [balance, usage] = await Promise.all([
      fetchOllamaBalance(settings.apiBaseUrl, apiKey, signal, activeDeps.fetchFn, locale),
      fetchOllamaUsage(settings.apiBaseUrl, apiKey, range, signal, activeDeps.fetchFn, locale)
    ])

    const next: OllamaUsageSnapshot = {
      range,
      hasKey: true,
      keySource,
      language: settings.language,
      balance,
      usage,
      updatedAt: Date.now(),
      error: null
    }
    await orca.storage.set(STORAGE_SNAPSHOT_KEY, toPlainJson(next))
    await publishSnapshot(orca, next, settings.warningThresholdPercent, locale)
    return next
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    const fallback: OllamaUsageSnapshot = {
      range,
      hasKey: true,
      keySource,
      language: settings.language,
      balance: previous?.balance ?? null,
      usage: previous?.range === range ? (previous?.usage ?? null) : null,
      updatedAt: previous?.updatedAt ?? null,
      error: message
    }
    await orca.storage.set(STORAGE_SNAPSHOT_KEY, toPlainJson(fallback))
    await publishSnapshot(orca, fallback, settings.warningThresholdPercent, locale)
    return fallback
  }
}

/**
 * Start or reschedule background polling, calling `unref()` so tests can exit cleanly.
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
  const maybeTimer = pollTimer as unknown as { unref?: () => void }
  if (typeof maybeTimer.unref === 'function') {
    maybeTimer.unref()
  }
}

/**
 * Orca worker activation entry point.
 */
export default function activate(orca: OrcaWorkerApi): void {
  // 1. Panel requests current snapshot: return matching cache immediately or trigger a live fetch
  orca.panels.handle('usage.get', async (input, { signal }) => {
    const settings = await readSettings(orca)
    const locale = await resolveWorkerLocale(orca, settings.language, input?.locale)
    const range = input?.range ? normalizeUsageRange(input.range) : settings.defaultRange
    const { apiKey, keySource } = await resolveApiKey(orca)
    const cached = await readStoredSnapshot(orca)

    if (!apiKey) {
      const empty = createEmptySnapshot(range, false, 'none', settings.language, null)
      await publishSnapshot(orca, empty, settings.warningThresholdPercent, locale)
      return empty
    }

    if (cached && cached.hasKey && cached.range === range && cached.balance && !cached.error) {
      const synced: OllamaUsageSnapshot = {
        ...cached,
        keySource,
        language: settings.language
      }
      await publishSnapshot(orca, synced, settings.warningThresholdPercent, locale)
      return synced
    }

    return refreshSnapshot(orca, range, signal, input?.locale)
  })

  // 2. Manual refresh or usage range change from the panel
  orca.panels.handle('usage.refresh', async (input, { signal }) => {
    return refreshSnapshot(orca, input?.range, signal, input?.locale)
  })

  // 3. Save API key to Orca's encrypted secret store and immediately verify
  orca.panels.handle('key.save', async ({ apiKey, locale: uiLocale }, { signal }) => {
    const settings = await readSettings(orca)
    const locale = await resolveWorkerLocale(orca, settings.language, uiLocale)
    const cleaned = typeof apiKey === 'string' ? apiKey.trim() : ''
    if (!cleaned) {
      throw new Error(getMessages(locale).errEmptyApiKey)
    }
    await orca.secrets.set(SECRET_KEY_NAME, cleaned)
    const cached = await readStoredSnapshot(orca)
    return refreshSnapshot(orca, cached?.range, signal, uiLocale)
  })

  // 4. Clear saved API key from Orca's encrypted secret store
  orca.panels.handle('key.clear', async (input) => {
    await orca.secrets.delete(SECRET_KEY_NAME)
    const settings = await readSettings(orca)
    const locale = await resolveWorkerLocale(orca, settings.language, input?.locale)
    const { apiKey, keySource } = await resolveApiKey(orca)
    if (apiKey) {
      // Fall back to OLLAMA_API_KEY if present in the environment
      return refreshSnapshot(orca, settings.defaultRange, undefined, input?.locale)
    }
    const cleared = createEmptySnapshot(settings.defaultRange, false, keySource, settings.language, null)
    await orca.storage.set(STORAGE_SNAPSHOT_KEY, toPlainJson(cleared))
    await publishSnapshot(orca, cleared, settings.warningThresholdPercent, locale)
    return cleared
  })

  // 5. Status bar click & Command Palette commands
  orca.commands.register('ollama-usage.refresh', async () => {
    const settings = await readSettings(orca)
    const locale = await resolveWorkerLocale(orca, settings.language)
    const cached = await readStoredSnapshot(orca)
    const snapshot = await refreshSnapshot(orca, cached?.range)
    const view = computeStatusBarView(snapshot, settings.warningThresholdPercent, Date.now(), locale)
    return view.text
  })

  orca.commands.register('ollama-usage.clearKey', async () => {
    await orca.secrets.delete(SECRET_KEY_NAME)
    const settings = await readSettings(orca)
    const locale = await resolveWorkerLocale(orca, settings.language)
    const cleared = createEmptySnapshot(settings.defaultRange, false, 'none', settings.language, null)
    await orca.storage.set(STORAGE_SNAPSHOT_KEY, toPlainJson(cleared))
    await publishSnapshot(orca, cleared, settings.warningThresholdPercent, locale)
    return getMessages(locale).cmdClearedKey
  })

  // 6. React immediately when settings change (language, refresh interval, range, warning threshold)
  orca.settings.onDidChange(async () => {
    const settings = await readSettings(orca)
    const locale = await resolveWorkerLocale(orca, settings.language)
    schedulePolling(orca, settings.refreshMinutes)
    const cached = await readStoredSnapshot(orca)
    const { apiKey, keySource } = await resolveApiKey(orca)
    if (cached && cached.hasKey && apiKey) {
      const next: OllamaUsageSnapshot = {
        ...cached,
        keySource,
        language: settings.language
      }
      await orca.storage.set(STORAGE_SNAPSHOT_KEY, toPlainJson(next))
      await publishSnapshot(orca, next, settings.warningThresholdPercent, locale)
    } else {
      const empty = createEmptySnapshot(
        cached?.range ?? settings.defaultRange,
        Boolean(apiKey),
        keySource,
        settings.language,
        null
      )
      await publishSnapshot(orca, empty, settings.warningThresholdPercent, locale)
    }
  })

  // 7. Startup initialization: publish cached state immediately, then refresh and start polling
  void (async () => {
    const settings = await readSettings(orca)
    const locale = await resolveWorkerLocale(orca, settings.language)
    const { apiKey, keySource } = await resolveApiKey(orca)
    const cached = await readStoredSnapshot(orca)
    if (cached && cached.hasKey && apiKey) {
      await publishSnapshot(
        orca,
        { ...cached, keySource, language: settings.language },
        settings.warningThresholdPercent,
        locale
      )
    } else if (!apiKey) {
      await publishSnapshot(
        orca,
        createEmptySnapshot(settings.defaultRange, false, 'none', settings.language, null),
        settings.warningThresholdPercent,
        locale
      )
    }

    schedulePolling(orca, settings.refreshMinutes)
    if (apiKey) {
      await refreshSnapshot(orca, cached?.range ?? settings.defaultRange)
    }
  })()
}

/**
 * Clean up background polling timer before worker shutdown.
 */
export function deactivate(): void {
  if (pollTimer) {
    clearInterval(pollTimer)
    pollTimer = null
  }
}
