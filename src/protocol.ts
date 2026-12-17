/**
 * Shared protocol and type definitions between the sidebar panel and background worker.
 * Request and event contracts are attached to `orca` via declaration merging for end-to-end type safety.
 */
import type { LanguagePreference } from './i18n'

export type { LanguagePreference, SupportedLocale } from './i18n'

/** Supported Ollama Cloud usage aggregation windows. */
export type UsageRange = '24h' | '7d' | '30d'

/** Active API key source. */
export type KeySource = 'secret' | 'env' | 'none'

/** Orca semantic tone levels shared by status bar items and badges. */
export type StatusTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger'

/** Standard subscription billing period (ISO 8601 UTC strings). */
export interface BillingPeriod {
  /** Period start timestamp (inclusive). */
  from: string
  /** Period end / reset timestamp (exclusive). */
  until: string
}

/** Legacy percentage-based quota window details. */
export interface LegacyQuotaWindow {
  /** Remaining quota percentage (0–100). */
  remaining_percent: number
  /** Quota reset timestamp (ISO 8601 string). */
  resets_at?: string
}

/** Included subscription balance section returned by `GET /api/balance`. */
export interface IncludedBalance {
  /** Credit-pool plan: remaining included balance in current period (USD). */
  balance_usd?: number
  /** Credit-pool plan: total included allowance in current period (USD). */
  allowance_usd?: number
  /** Credit-pool plan: billing reset period. */
  period?: BillingPeriod
  /** Legacy plan: short session quota window. */
  session?: LegacyQuotaWindow
  /** Legacy plan: weekly quota window. */
  weekly?: LegacyQuotaWindow
}

/** Extra purchased balance section returned by `GET /api/balance`. */
export interface PurchasedBalance {
  /** Non-expired extra purchased balance (USD). */
  balance_usd?: number
}

/** Complete `GET /api/balance` response payload from Ollama Cloud. */
export interface BalanceData {
  /** Included subscription quota. */
  included?: IncludedBalance
  /** Extra purchased balance. */
  purchased?: PurchasedBalance
}

/** Aggregated totals returned by `GET /api/usage`. */
export interface UsageTotals {
  /** Total inference request count. */
  request_count: number
  /** Total usage spend (USD). */
  usage_usd: number
  /** Standard input token count. */
  input_tokens: number
  /** Cached input token count. */
  cached_input_tokens: number
  /** Output token count. */
  output_tokens: number
}

/** Single time bucket (hourly or daily) returned by `GET /api/usage`. */
export interface UsageBucket {
  /** Bucket start timestamp (ISO 8601). */
  from: string
  /** Bucket end timestamp (ISO 8601). */
  until: string
  /** True if this bucket is still in progress. */
  partial?: boolean
  /** Request count within the bucket. */
  request_count: number
  /** Usage spend within the bucket (USD). */
  usage_usd: number
  /** Input tokens within the bucket. */
  input_tokens: number
  /** Cached input tokens within the bucket. */
  cached_input_tokens: number
  /** Output tokens within the bucket. */
  output_tokens: number
}

/** Complete `GET /api/usage` response payload from Ollama Cloud. */
export interface UsageData {
  /** Queried time range. */
  range: UsageRange
  /** Data scope (e.g. `self`). */
  scope?: string
  /** Aggregation granularity (`hour` / `day`). */
  granularity?: string
  /** Window start timestamp. */
  from?: string
  /** Window end timestamp. */
  until?: string
  /** Window aggregated totals. */
  totals: UsageTotals
  /** Chronological bucket list. */
  buckets: UsageBucket[]
}

/** Cached snapshot synchronized between the worker, status bar, and sidebar panel. */
export interface OllamaUsageSnapshot {
  /** Active usage range. */
  range: UsageRange
  /** Whether an API key is currently available. */
  hasKey: boolean
  /** Source of the active key (never exposes the plaintext key to the UI). */
  keySource: KeySource
  /** Configured plugin language preference (`auto` | `en` | `zh`). */
  language?: LanguagePreference
  /** Balance and quota details (`null` when unconfigured or not yet fetched). */
  balance: BalanceData | null
  /** Usage breakdown for `range` (`null` when unconfigured or not yet fetched). */
  usage: UsageData | null
  /** Last successful fetch timestamp in milliseconds. */
  updatedAt: number | null
  /** User-facing error message from the last fetch attempt (`null` on success). */
  error: string | null
}

declare module 'orca' {
  interface PluginRequests {
    /** Return the current snapshot (triggers an initial fetch when uncached and a key exists). */
    'usage.get': {
      input: { range?: UsageRange; locale?: string } | undefined
      output: OllamaUsageSnapshot
    }
    /** Force an immediate balance and usage refresh from Ollama Cloud. */
    'usage.refresh': {
      input: { range?: UsageRange; locale?: string } | undefined
      output: OllamaUsageSnapshot
    }
    /** Save an API key to Orca's encrypted secret store and immediately verify by fetching. */
    'key.save': {
      input: { apiKey: string; locale?: string }
      output: OllamaUsageSnapshot
    }
    /** Delete the API key from Orca's encrypted secret store and update state. */
    'key.clear': {
      input: { locale?: string } | undefined
      output: OllamaUsageSnapshot
    }
  }

  interface PluginPanelEvents {
    /** Broadcast to open panels after background polling, command refresh, settings, or key changes. */
    'usage.updated': OllamaUsageSnapshot
  }
}
