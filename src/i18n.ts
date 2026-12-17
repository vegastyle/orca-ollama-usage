/**
 * Bilingual (English & Simplified Chinese) localization dictionary and locale resolution helpers.
 */

/** Supported UI display locales. */
export type SupportedLocale = 'en' | 'zh'

/** User-configurable language preference (`auto` follows Orca's UI locale). */
export type LanguagePreference = 'auto' | SupportedLocale

/** Structured copy table covering worker, status bar, commands, errors, and sidebar panel. */
export interface Messages {
  range24h: string
  range7d: string
  range30d: string

  // Time countdown formatting
  resettingSoon: string
  timeDaysHours: (days: number, hours: number) => string
  timeDays: (days: number) => string
  timeHoursMinutes: (hours: number, mins: number) => string
  timeHours: (hours: number) => string
  timeMinutes: (mins: number) => string

  // API & worker errors / command results
  errTimeout: string
  errAuth: (status: number) => string
  errRateLimit: string
  errHttp: (status: number, detail: string) => string
  errInvalidBalanceFormat: string
  errInvalidUsageFormat: string
  errEmptyApiKey: string
  cmdClearedKey: string

  // Status bar
  statusNoKeyText: string
  statusNoKeyTooltip: string
  statusFetchFailedText: string
  statusFetchFailedTooltip: (error: string) => string
  statusCreditTooltip: (params: {
    balanceUsd: string
    allowanceUsd: string
    pct: number
    purchasedUsd?: string
    resetHint?: string
    range?: string
    usageUsd?: string
    requestCount?: number
    error?: string | null
  }) => string
  statusLegacySessionPart: (pct: number) => string
  statusLegacyWeeklyPart: (pct: number) => string
  statusLegacyTooltipHeader: (partsJoined: string) => string
  statusLegacySessionReset: (hint: string) => string
  statusLegacyWeeklyReset: (hint: string) => string
  statusLegacyPurchased: (usd: string) => string
  statusLastRefreshFailed: (error: string) => string
  statusClickToRefresh: string
  statusPaygTooltip: (usd: string) => string
  statusSyncingText: string
  statusSyncingTooltip: string

  // Panel header & controls
  panelHeading: string
  refreshButton: string
  refreshingButton: string
  rangeSelectLabel: string
  getApiKeyLink: string
  loadingSpinnerLabel: string
  loadingText: string
  errorCardTitle: string

  // Empty state
  emptyTitle: string
  emptyDescription: string

  // Quota card
  quotaCardTitle: string
  quotaResetDesc: (hint: string) => string
  quotaIncludedDesc: string
  quotaRemainingBadge: (pct: number) => string
  quotaExtraPurchased: string
  quotaWindowsDesc: string
  quotaSessionLabel: string
  quotaWeeklyLabel: string
  quotaResetCountdown: (hint: string) => string
  accountBalanceTitle: string
  accountBalanceDesc: string
  paygBadge: string

  // Usage breakdown card
  usageCardTitle: (range: string) => string
  usageCardDesc: string
  usageSpendLabel: string
  usageRequestsLabel: string
  usageRequestsValue: (count: number) => string
  usageTokensLabel: string
  usageTokensValue: (input: string, cached: string, hitRate: number, output: string) => string
  usageRecentBucketsLabel: string
  usageBucketInProgress: (label: string) => string
  usageBucketDesc: (requests: number, input: string, output: string) => string

  // Last updated & API key config card
  lastUpdatedPrefix: string
  apiKeyCardTitle: string
  apiKeyCardDesc: string
  apiKeyStatusLabel: string
  keySourceSecret: string
  keySourceEnv: string
  keySourceNone: string
  apiKeyInputLabel: string
  apiKeyInputPlaceholder: string
  saveAndRefreshButton: string
  verifyingButton: string
  clearKeyButton: string
  noticePasteKeyFirst: string
  noticeSavedButVerifyFailed: (error: string) => string
  noticeSavedAndVerified: string
  noticeClearedKey: string
}

const EN_MESSAGES: Messages = {
  range24h: 'Last 24 hours',
  range7d: 'Last 7 days',
  range30d: 'Last 30 days',

  resettingSoon: 'resetting soon',
  timeDaysHours: (days, hours) => `in ${days}d ${hours}h`,
  timeDays: (days) => `in ${days}d`,
  timeHoursMinutes: (hours, mins) => `in ${hours}h ${mins}m`,
  timeHours: (hours) => `in ${hours}h`,
  timeMinutes: (mins) => `in ${mins}m`,

  errTimeout: 'Request to Ollama API timed out',
  errAuth: (status) =>
    `Invalid or unauthorized API key (HTTP ${status}). Please check your Ollama API key.`,
  errRateLimit: 'Too many requests (HTTP 429). Please try refreshing later.',
  errHttp: (status, detail) => `Ollama API error (HTTP ${status}${detail ? `: ${detail}` : ''})`,
  errInvalidBalanceFormat: 'Invalid response format from Ollama /api/balance',
  errInvalidUsageFormat: 'Invalid response format from Ollama /api/usage',
  errEmptyApiKey: 'Please enter a valid Ollama API key',
  cmdClearedKey: 'Cleared saved Ollama API key',

  statusNoKeyText: 'Ollama: No Key',
  statusNoKeyTooltip:
    'Open the "Ollama Cloud Usage" sidebar panel to enter an API key, or set OLLAMA_API_KEY',
  statusFetchFailedText: 'Ollama: Fetch Failed',
  statusFetchFailedTooltip: (error) => `${error} (click to retry)`,
  statusCreditTooltip: ({
    balanceUsd,
    allowanceUsd,
    pct,
    purchasedUsd,
    resetHint,
    range,
    usageUsd,
    requestCount,
    error
  }) =>
    `Ollama Cloud: ${balanceUsd} / ${allowanceUsd} remaining (${pct}%)` +
    (purchasedUsd ? `, purchased balance ${purchasedUsd}` : '') +
    (resetHint ? `\nPeriod resets: ${resetHint}` : '') +
    (range && usageUsd !== undefined && requestCount !== undefined
      ? `\n${range} spend ${usageUsd} · ${requestCount} ${requestCount === 1 ? 'request' : 'requests'}`
      : '') +
    (error ? `\nLast refresh failed: ${error}` : '') +
    '\nClick to refresh latest usage',
  statusLegacySessionPart: (pct) => `5h ${pct}%`,
  statusLegacyWeeklyPart: (pct) => `Wk ${pct}%`,
  statusLegacyTooltipHeader: (partsJoined) => `Ollama Cloud remaining quota: ${partsJoined}`,
  statusLegacySessionReset: (hint) => `Session resets: ${hint}`,
  statusLegacyWeeklyReset: (hint) => `Weekly quota resets: ${hint}`,
  statusLegacyPurchased: (usd) => `Purchased balance: ${usd}`,
  statusLastRefreshFailed: (error) => `Last refresh failed: ${error}`,
  statusClickToRefresh: 'Click to refresh latest usage',
  statusPaygTooltip: (usd) =>
    `Ollama Cloud purchased balance: ${usd}\nClick to refresh latest usage`,
  statusSyncingText: 'Ollama: Syncing…',
  statusSyncingTooltip: 'Fetching Ollama Cloud balance and usage. Click to refresh now.',

  panelHeading: 'Ollama Cloud Usage',
  refreshButton: 'Refresh',
  refreshingButton: 'Refreshing…',
  rangeSelectLabel: 'Usage range',
  getApiKeyLink: 'Get API Key',
  loadingSpinnerLabel: 'Fetching Ollama Cloud usage',
  loadingText: 'Syncing Ollama Cloud quota…',
  errorCardTitle: 'Refresh Error',

  emptyTitle: 'Ollama API Key Not Configured',
  emptyDescription:
    'Paste your Ollama Cloud API key below (encrypted via Orca), or set OLLAMA_API_KEY in your environment to view remaining quota in the status bar.',

  quotaCardTitle: 'Remaining Plan Quota',
  quotaResetDesc: (hint) => `Current period resets: ${hint}`,
  quotaIncludedDesc: 'Ollama Cloud included subscription quota',
  quotaRemainingBadge: (pct) => `${pct}% left`,
  quotaExtraPurchased: 'Extra purchased balance',
  quotaWindowsDesc: 'Ollama Cloud session and weekly quota windows',
  quotaSessionLabel: 'Session quota',
  quotaWeeklyLabel: 'Weekly quota',
  quotaResetCountdown: (hint) => `Resets: ${hint}`,
  accountBalanceTitle: 'Account Balance',
  accountBalanceDesc: 'Ollama Cloud pay-as-you-go balance',
  paygBadge: 'Pay-as-you-go',

  usageCardTitle: (range) => `Usage Breakdown (${range})`,
  usageCardDesc: 'Inference requests, spend, and token statistics',
  usageSpendLabel: 'Spend',
  usageRequestsLabel: 'Total requests',
  usageRequestsValue: (count) => `${count} ${count === 1 ? 'request' : 'requests'}`,
  usageTokensLabel: 'Input / Cached / Output tokens',
  usageTokensValue: (input, cached, hitRate, output) =>
    `${input} / ${cached} (${hitRate}%) / ${output}`,
  usageRecentBucketsLabel: 'Recent activity',
  usageBucketInProgress: (label) => `${label} (in progress)`,
  usageBucketDesc: (requests, input, output) =>
    `${requests} ${requests === 1 ? 'req' : 'reqs'} · In ${input} / Out ${output}`,

  lastUpdatedPrefix: 'Last updated: ',
  apiKeyCardTitle: 'API Key Configuration',
  apiKeyCardDesc: 'Encrypted locally by Orca; never written to plaintext config files',
  apiKeyStatusLabel: 'Current status',
  keySourceSecret: 'Saved via Orca encrypted storage',
  keySourceEnv: 'Using OLLAMA_API_KEY env var',
  keySourceNone: 'No key configured',
  apiKeyInputLabel: 'Ollama API Key',
  apiKeyInputPlaceholder: 'Paste your Ollama Cloud API key',
  saveAndRefreshButton: 'Save & Refresh',
  verifyingButton: 'Verifying…',
  clearKeyButton: 'Clear Key',
  noticePasteKeyFirst: 'Please paste your Ollama Cloud API key first',
  noticeSavedButVerifyFailed: (error) =>
    `Key saved securely, but verification fetch failed: ${error}`,
  noticeSavedAndVerified: 'API key saved securely and verified',
  noticeClearedKey: 'Cleared saved encrypted API key'
}

const ZH_MESSAGES: Messages = {
  range24h: '最近 24 小时',
  range7d: '最近 7 天',
  range30d: '最近 30 天',

  resettingSoon: '即将重置',
  timeDaysHours: (days, hours) => `${days}天${hours}小时后`,
  timeDays: (days) => `${days}天后`,
  timeHoursMinutes: (hours, mins) => `${hours}小时${mins}分钟后`,
  timeHours: (hours) => `${hours}小时后`,
  timeMinutes: (mins) => `${mins}分钟后`,

  errTimeout: '请求 Ollama API 超时',
  errAuth: (status) => `API Key 无效或无权限（HTTP ${status}），请检查 Ollama API Key`,
  errRateLimit: '请求过于频繁（HTTP 429），请稍后刷新',
  errHttp: (status, detail) => `Ollama API 返回异常（HTTP ${status}${detail ? `: ${detail}` : ''}）`,
  errInvalidBalanceFormat: 'Ollama /api/balance 返回格式无效',
  errInvalidUsageFormat: 'Ollama /api/usage 返回格式无效',
  errEmptyApiKey: '请输入有效的 Ollama API Key',
  cmdClearedKey: '已清除保存的 Ollama API Key',

  statusNoKeyText: 'Ollama 未配置 Key',
  statusNoKeyTooltip:
    '打开右侧「Ollama Cloud 用量」面板填写 API Key，或配置环境变量 OLLAMA_API_KEY',
  statusFetchFailedText: 'Ollama 拉取失败',
  statusFetchFailedTooltip: (error) => `${error}（点击重试）`,
  statusCreditTooltip: ({
    balanceUsd,
    allowanceUsd,
    pct,
    purchasedUsd,
    resetHint,
    range,
    usageUsd,
    requestCount,
    error
  }) =>
    `Ollama Cloud 剩余 ${balanceUsd} / ${allowanceUsd}（${pct}%）` +
    (purchasedUsd ? `，充值余额 ${purchasedUsd}` : '') +
    (resetHint ? `\n周期重置：${resetHint}` : '') +
    (range && usageUsd !== undefined && requestCount !== undefined
      ? `\n${range} 消费 ${usageUsd} · ${requestCount} 次请求`
      : '') +
    (error ? `\n最近刷新失败：${error}` : '') +
    '\n点击刷新最新用量',
  statusLegacySessionPart: (pct) => `5h ${pct}%`,
  statusLegacyWeeklyPart: (pct) => `周 ${pct}%`,
  statusLegacyTooltipHeader: (partsJoined) => `Ollama Cloud 剩余额度：${partsJoined}`,
  statusLegacySessionReset: (hint) => `会话重置：${hint}`,
  statusLegacyWeeklyReset: (hint) => `周额度重置：${hint}`,
  statusLegacyPurchased: (usd) => `充值余额：${usd}`,
  statusLastRefreshFailed: (error) => `最近刷新失败：${error}`,
  statusClickToRefresh: '点击刷新最新用量',
  statusPaygTooltip: (usd) => `Ollama Cloud 充值余额：${usd}\n点击刷新最新用量`,
  statusSyncingText: 'Ollama 同步中…',
  statusSyncingTooltip: '正在获取 Ollama Cloud 余额与用量，点击可立即刷新',

  panelHeading: 'Ollama Cloud 用量',
  refreshButton: '刷新',
  refreshingButton: '刷新中…',
  rangeSelectLabel: '统计周期',
  getApiKeyLink: '获取 API Key',
  loadingSpinnerLabel: '正在获取 Ollama Cloud 用量',
  loadingText: '正在同步 Ollama Cloud 额度…',
  errorCardTitle: '刷新异常',

  emptyTitle: '尚未配置 Ollama API Key',
  emptyDescription:
    '在下方粘贴你的 Ollama Cloud API Key（通过 Orca 加密保存），或在系统环境中设置 OLLAMA_API_KEY 即可在底部状态栏实时查看剩余额度。',

  quotaCardTitle: '套餐剩余额度',
  quotaResetDesc: (hint) => `当前周期重置：${hint}`,
  quotaIncludedDesc: 'Ollama Cloud 订阅包含额度',
  quotaRemainingBadge: (pct) => `剩余 ${pct}%`,
  quotaExtraPurchased: '额外充值余额',
  quotaWindowsDesc: 'Ollama Cloud 会话与周额度窗口',
  quotaSessionLabel: '短期会话额度',
  quotaWeeklyLabel: '每周总额度',
  quotaResetCountdown: (hint) => `重置倒计时：${hint}`,
  accountBalanceTitle: '账户余额',
  accountBalanceDesc: 'Ollama Cloud 按量充值余额',
  paygBadge: '按量余额',

  usageCardTitle: (range) => `用量明细（${range}）`,
  usageCardDesc: '推理请求、消费与 Token 统计',
  usageSpendLabel: '消费金额',
  usageRequestsLabel: '总请求次数',
  usageRequestsValue: (count) => `${count} 次`,
  usageTokensLabel: '输入 / 缓存 / 输出 Token',
  usageTokensValue: (input, cached, hitRate, output) =>
    `${input} / ${cached}（${hitRate}%） / ${output}`,
  usageRecentBucketsLabel: '最近时段明细',
  usageBucketInProgress: (label) => `${label}（进行中）`,
  usageBucketDesc: (requests, input, output) =>
    `${requests} 次 · 输入 ${input} / 输出 ${output}`,

  lastUpdatedPrefix: '最近更新：',
  apiKeyCardTitle: 'API Key 配置',
  apiKeyCardDesc: '使用 Orca 本地加密存储，绝不明文写入配置文件',
  apiKeyStatusLabel: '当前状态',
  keySourceSecret: '已通过 Orca 加密保存',
  keySourceEnv: '已读取环境变量 OLLAMA_API_KEY',
  keySourceNone: '未配置 Key',
  apiKeyInputLabel: 'Ollama API Key',
  apiKeyInputPlaceholder: '粘贴你的 Ollama Cloud API Key',
  saveAndRefreshButton: '保存并刷新',
  verifyingButton: '校验中…',
  clearKeyButton: '清除 Key',
  noticePasteKeyFirst: '请先粘贴你的 Ollama Cloud API Key',
  noticeSavedButVerifyFailed: (error) => `Key 已加密保存，但校验拉取失败：${error}`,
  noticeSavedAndVerified: 'API Key 已加密保存并校验通过',
  noticeClearedKey: '已清除加密保存的 API Key'
}

/**
 * Normalize a raw setting value into a valid `LanguagePreference`.
 *
 * @param raw Raw setting value.
 * @returns `'auto'`, `'en'`, or `'zh'`.
 */
export function normalizeLanguagePreference(raw: unknown): LanguagePreference {
  if (raw === 'en' || raw === 'zh' || raw === 'auto') {
    return raw
  }
  return 'auto'
}

/**
 * Map a BCP-47 or POSIX locale tag (e.g. `en-US`, `zh-CN`, `zh_CN.UTF-8`) to `'en'` or `'zh'`.
 * Defaults to `'en'` when no Chinese locale tag is detected.
 *
 * @param localeTag Raw locale string.
 * @returns `'zh'` for Chinese tags, otherwise `'en'`.
 */
export function parseLocaleTag(localeTag: unknown): SupportedLocale {
  if (typeof localeTag === 'string' && /^zh\b|^zh[_-]/i.test(localeTag.trim())) {
    return 'zh'
  }
  return 'en'
}

/**
 * Resolve the active display locale from user preference and an optional UI/system locale hint.
 *
 * @param preference Configured language preference (`auto` | `en` | `zh`).
 * @param hintLocale Orca UI locale (`env.locale`) or host environment locale fallback.
 * @returns `'en'` or `'zh'`.
 */
export function resolveLocale(
  preference?: unknown,
  hintLocale?: string | null
): SupportedLocale {
  const pref = normalizeLanguagePreference(preference)
  if (pref === 'en' || pref === 'zh') {
    return pref
  }
  return parseLocaleTag(hintLocale)
}

/**
 * Return the localized message catalog for the given locale.
 *
 * @param locale Target supported locale (`'en'` or `'zh'`).
 * @returns Message catalog.
 */
export function getMessages(locale: SupportedLocale): Messages {
  return locale === 'zh' ? ZH_MESSAGES : EN_MESSAGES
}
