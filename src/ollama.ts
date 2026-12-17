/**
 * Ollama Cloud balance & usage API client and pure formatting helpers for the status bar and panel.
 * Network calls accept an injectable `fetchFn` so unit tests run offline without live network access.
 */
import { getMessages, resolveLocale, type SupportedLocale } from './i18n'
import type {
  BalanceData,
  OllamaUsageSnapshot,
  StatusTone,
  UsageData,
  UsageRange
} from './protocol'

/** Default official Ollama Cloud API base URL. */
export const DEFAULT_API_BASE_URL = 'https://ollama.com'

/** Default timeout per HTTP request in milliseconds. */
const REQUEST_TIMEOUT_MS = 15_000

/** Minimal `fetch`-compatible signature for test stub injection. */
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

/** Structured parameters used to update Orca's bottom status bar item. */
export interface StatusBarView {
  /** Concise status bar label. */
  text: string
  /** Semantic color tone. */
  tone: StatusTone
  /** Detailed hover tooltip text. */
  tooltip: string
}

/**
 * Normalize a user-configured API base URL, stripping trailing slashes and validating scheme.
 *
 * @param rawUrl Raw user-configured URL; falls back to `DEFAULT_API_BASE_URL` if empty or invalid.
 * @returns Normalized base URL without trailing slash.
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
 * Validate and normalize a usage time range (`24h` / `7d` / `30d`).
 *
 * @param rawRange Candidate range value.
 * @returns Valid `UsageRange`, defaulting to `'24h'`.
 */
export function normalizeUsageRange(rawRange: unknown): UsageRange {
  if (rawRange === '24h' || rawRange === '7d' || rawRange === '30d') {
    return rawRange
  }
  return '24h'
}

/**
 * Format a USD amount for display in the status bar and sidebar panel.
 *
 * @param amount Amount in USD.
 * @returns Formatted currency string (e.g. `$72.50`, `$0.0172`).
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
 * Format token counts into compact K / M / B units.
 *
 * @param count Token count.
 * @returns Compact token string (e.g. `106.0K`, `1.25M`).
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
 * Compute input prompt cache hit rate percentage (0–100).
 *
 * @param inputTokens Standard input tokens.
 * @param cachedTokens Cached input tokens.
 * @returns Rounded integer percentage, or `0` when total input is zero.
 */
export function computeCacheHitRate(inputTokens: number, cachedTokens: number): number {
  const total = Math.max(0, inputTokens) + Math.max(0, cachedTokens)
  if (total <= 0) {
    return 0
  }
  return Math.round((Math.max(0, cachedTokens) / total) * 100)
}

/**
 * Format an ISO 8601 reset timestamp as a localized relative countdown (e.g. `in 3h 25m` / `3小时25分钟后`).
 *
 * @param isoTime Target reset ISO timestamp.
 * @param nowMs Current timestamp in milliseconds (defaults to `Date.now()`).
 * @param locale Display locale (`'en'` or `'zh'`, defaults to `'en'`).
 * @returns Human-readable time remaining, or `''` if `isoTime` cannot be parsed.
 */
export function formatTimeUntil(
  isoTime: string | undefined,
  nowMs = Date.now(),
  locale: SupportedLocale = 'en'
): string {
  if (!isoTime) {
    return ''
  }
  const targetMs = Date.parse(isoTime)
  if (!Number.isFinite(targetMs)) {
    return ''
  }
  const msg = getMessages(locale)
  const diffMin = Math.max(0, Math.round((targetMs - nowMs) / 60_000))
  if (diffMin <= 0) {
    return msg.resettingSoon
  }
  const days = Math.floor(diffMin / (60 * 24))
  const hours = Math.floor((diffMin % (60 * 24)) / 60)
  const mins = diffMin % 60
  if (days > 0) {
    return hours > 0 ? msg.timeDaysHours(days, hours) : msg.timeDays(days)
  }
  if (hours > 0) {
    return mins > 0 ? msg.timeHoursMinutes(hours, mins) : msg.timeHours(hours)
  }
  return msg.timeMinutes(mins)
}

/**
 * Format an ISO timestamp into a compact local `MM-DD HH:mm` (or `MM-DD` for daily buckets) label.
 *
 * @param isoTime ISO 8601 string.
 * @param granularity Bucket granularity (`'day'` omits time).
 * @returns Compact local timestamp label.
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
 * Perform an authenticated JSON `GET` request with timeout and external abort propagation.
 *
 * @param url Full endpoint URL.
 * @param apiKey Ollama Cloud API key.
 * @param signal Optional external abort signal.
 * @param fetchFn Injectable `fetch` implementation.
 * @param locale Locale for error messages.
 * @returns Parsed JSON payload.
 */
async function requestOllamaJson(
  url: string,
  apiKey: string,
  signal?: AbortSignal,
  fetchFn: FetchLike = fetch as unknown as FetchLike,
  locale: SupportedLocale = 'en'
): Promise<unknown> {
  const msg = getMessages(locale)
  // Merge timeout and external cancellation via a dedicated AbortController for cross-VM compatibility
  const controller = new AbortController()
  const timer = setTimeout(() => {
    controller.abort(new Error(msg.errTimeout))
  }, REQUEST_TIMEOUT_MS)
  const maybeTimer = timer as unknown as { unref?: () => void }
  if (typeof maybeTimer.unref === 'function') {
    maybeTimer.unref()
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
        throw new Error(msg.errAuth(response.status))
      }
      if (response.status === 429) {
        throw new Error(msg.errRateLimit)
      }
      throw new Error(msg.errHttp(response.status, detail))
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
 * Fetch current account balance and remaining subscription quota (`GET /api/balance`).
 *
 * @param baseUrl API base URL.
 * @param apiKey Ollama API key.
 * @param signal Optional abort signal.
 * @param fetchFn Injectable `fetch` implementation.
 * @param locale Locale for error messages.
 * @returns Parsed balance data.
 */
export async function fetchOllamaBalance(
  baseUrl: string,
  apiKey: string,
  signal?: AbortSignal,
  fetchFn?: FetchLike,
  locale: SupportedLocale = 'en'
): Promise<BalanceData> {
  const url = `${normalizeBaseUrl(baseUrl)}/api/balance`
  const raw = (await requestOllamaJson(url, apiKey, signal, fetchFn, locale)) as Record<
    string,
    unknown
  >
  if (!raw || typeof raw !== 'object') {
    throw new Error(getMessages(locale).errInvalidBalanceFormat)
  }
  return raw as BalanceData
}

/**
 * Fetch aggregated usage totals and time buckets (`GET /api/usage?range=...`).
 *
 * @param baseUrl API base URL.
 * @param apiKey Ollama API key.
 * @param range Time range (`24h` / `7d` / `30d`).
 * @param signal Optional abort signal.
 * @param fetchFn Injectable `fetch` implementation.
 * @param locale Locale for error messages.
 * @returns Normalized usage data.
 */
export async function fetchOllamaUsage(
  baseUrl: string,
  apiKey: string,
  range: UsageRange,
  signal?: AbortSignal,
  fetchFn?: FetchLike,
  locale: SupportedLocale = 'en'
): Promise<UsageData> {
  const safeRange = normalizeUsageRange(range)
  const url = `${normalizeBaseUrl(baseUrl)}/api/usage?range=${encodeURIComponent(safeRange)}`
  const raw = (await requestOllamaJson(url, apiKey, signal, fetchFn, locale)) as Record<
    string,
    unknown
  >
  if (!raw || typeof raw !== 'object') {
    throw new Error(getMessages(locale).errInvalidUsageFormat)
  }

  const totalsRaw = (
    raw.totals && typeof raw.totals === 'object' ? raw.totals : {}
  ) as Record<string, unknown>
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
 * Determine semantic tone based on remaining quota percentage and warning threshold.
 *
 * @param remainingPercent Remaining percentage (0–100).
 * @param warningThreshold Warning threshold percentage (e.g. `20`).
 * @returns Semantic tone.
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
 * Build status bar text, tone, and tooltip from the current snapshot.
 * Supports credit-pool subscriptions, legacy session/weekly percentage plans, and pay-as-you-go balances.
 *
 * @param snapshot Current cached snapshot.
 * @param warningThresholdPercent Low-quota warning threshold (%).
 * @param nowMs Current timestamp in milliseconds.
 * @param locale Optional display locale override; defaults to resolving `snapshot.language` (`'en'` fallback).
 * @returns Status bar rendering view.
 */
export function computeStatusBarView(
  snapshot: OllamaUsageSnapshot,
  warningThresholdPercent = 20,
  nowMs = Date.now(),
  locale?: SupportedLocale
): StatusBarView {
  const effectiveLocale = locale ?? resolveLocale(snapshot.language, 'en')
  const msg = getMessages(effectiveLocale)

  // 1. Guide user when no API key is configured
  if (!snapshot.hasKey) {
    return {
      text: msg.statusNoKeyText,
      tone: 'warning',
      tooltip: msg.statusNoKeyTooltip
    }
  }

  // 2. Show error state when fetch failed without any cached balance
  if (snapshot.error && !snapshot.balance) {
    return {
      text: msg.statusFetchFailedText,
      tone: 'danger',
      tooltip: msg.statusFetchFailedTooltip(snapshot.error)
    }
  }

  const balance = snapshot.balance
  const included = balance?.included
  const purchasedUsd = balance?.purchased?.balance_usd ?? 0

  // 3. Credit-pool subscription plan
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
    const resetHint = formatTimeUntil(included.period?.until, nowMs, effectiveLocale)
    return {
      text: `Ollama ${pct}% (${formatUsd(included.balance_usd)}${extra})`,
      tone: snapshot.error ? 'warning' : pickQuotaTone(pct, warningThresholdPercent),
      tooltip: msg.statusCreditTooltip({
        balanceUsd: formatUsd(included.balance_usd),
        allowanceUsd: formatUsd(included.allowance_usd),
        pct,
        purchasedUsd: purchasedUsd > 0 ? formatUsd(purchasedUsd) : undefined,
        resetHint: resetHint || undefined,
        range: snapshot.usage ? snapshot.range : undefined,
        usageUsd: snapshot.usage ? formatUsd(snapshot.usage.totals.usage_usd) : undefined,
        requestCount: snapshot.usage?.totals.request_count,
        error: snapshot.error
      })
    }
  }

  // 4. Legacy session / weekly percentage windows
  if (included && (included.session || included.weekly)) {
    const parts: string[] = []
    const percents: number[] = []
    if (included.session) {
      const sp = Math.round(included.session.remaining_percent)
      parts.push(msg.statusLegacySessionPart(sp))
      percents.push(sp)
    }
    if (included.weekly) {
      const wp = Math.round(included.weekly.remaining_percent)
      parts.push(msg.statusLegacyWeeklyPart(wp))
      percents.push(wp)
    }
    const minPct = percents.length > 0 ? Math.min(...percents) : 100
    const resetSession = formatTimeUntil(included.session?.resets_at, nowMs, effectiveLocale)
    const resetWeekly = formatTimeUntil(included.weekly?.resets_at, nowMs, effectiveLocale)
    const tooltipLines = [msg.statusLegacyTooltipHeader(parts.join(' · '))]
    if (resetSession) tooltipLines.push(msg.statusLegacySessionReset(resetSession))
    if (resetWeekly) tooltipLines.push(msg.statusLegacyWeeklyReset(resetWeekly))
    if (purchasedUsd > 0) tooltipLines.push(msg.statusLegacyPurchased(formatUsd(purchasedUsd)))
    if (snapshot.error) tooltipLines.push(msg.statusLastRefreshFailed(snapshot.error))
    tooltipLines.push(msg.statusClickToRefresh)

    return {
      text: `Ollama ${parts.join(' · ')}`,
      tone: snapshot.error ? 'warning' : pickQuotaTone(minPct, warningThresholdPercent),
      tooltip: tooltipLines.join('\n')
    }
  }

  // 5. Pay-as-you-go account with purchased balance only
  if (purchasedUsd > 0) {
    return {
      text: `Ollama ${formatUsd(purchasedUsd)}`,
      tone: snapshot.error ? 'warning' : 'accent',
      tooltip: msg.statusPaygTooltip(formatUsd(purchasedUsd))
    }
  }

  // 6. Key configured, initial sync in progress
  return {
    text: msg.statusSyncingText,
    tone: 'neutral',
    tooltip: msg.statusSyncingTooltip
  }
}
