/**
 * Ollama Cloud Usage sidebar components panel.
 * Built with native Orca semantic components (light/dark adaptive) and localized in English & Chinese.
 * Network calls and encrypted secret storage are delegated to the background worker.
 */
import {
  atom,
  Badge,
  Button,
  Card,
  EmptyState,
  env,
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
import { getMessages, resolveLocale, type Messages, type SupportedLocale } from './i18n'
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

/** Structured feedback state for key save/clear actions so notices adapt if locale changes. */
type KeyNoticeState =
  | { kind: 'empty' }
  | { kind: 'saved' }
  | { kind: 'verifyFailed'; error: string }
  | { kind: 'cleared' }
  | { kind: 'error'; message: string }

/** Latest balance and usage snapshot synchronized from the worker. */
const snapshotAtom = atom<OllamaUsageSnapshot | null>('snapshot', null)

/** Currently selected usage time window (persisted across panel restarts). */
const selectedRangeAtom = atom<UsageRange>('selectedRange', '24h', { persist: 'plugin' })

/** Whether a worker request is in flight. */
const loadingAtom = atom<boolean>('loading', false)

/** In-memory API key input draft (never persisted). */
const keyDraftAtom = atom<string>('')

/** API key submission state and localized feedback notice. */
const savingKeyAtom = atom<boolean>(false)
const keyNoticeAtom = atom<KeyNoticeState | null>(null)

/**
 * Build localized usage range options for the range selector.
 */
function getRangeOptions(msg: Messages): readonly { value: UsageRange; label: string }[] {
  return [
    { value: '24h', label: msg.range24h },
    { value: '7d', label: msg.range7d },
    { value: '30d', label: msg.range30d }
  ]
}

/**
 * Map a `KeySource` enum value to a localized badge label and semantic tone.
 */
function describeKeySource(
  source: KeySource,
  msg: Messages
): { label: string; tone: 'success' | 'accent' | 'warning' } {
  if (source === 'secret') {
    return { label: msg.keySourceSecret, tone: 'success' }
  }
  if (source === 'env') {
    return { label: msg.keySourceEnv, tone: 'accent' }
  }
  return { label: msg.keySourceNone, tone: 'warning' }
}

/**
 * Render a `KeyNoticeState` using the active message catalog.
 */
function formatKeyNotice(notice: KeyNoticeState | null, msg: Messages): string | null {
  if (!notice) {
    return null
  }
  switch (notice.kind) {
    case 'empty':
      return msg.noticePasteKeyFirst
    case 'saved':
      return msg.noticeSavedAndVerified
    case 'verifyFailed':
      return msg.noticeSavedButVerifyFailed(notice.error)
    case 'cleared':
      return msg.noticeClearedKey
    case 'error':
      return notice.message
  }
}

/**
 * Request the cached or fresh usage snapshot for the selected range from the worker.
 */
async function loadUsage(forceRefresh: boolean, rangeOverride?: UsageRange): Promise<void> {
  const targetRange = rangeOverride ?? read(selectedRangeAtom)
  set(loadingAtom, true)
  try {
    const payload = { range: targetRange, locale: env.locale }
    const next = forceRefresh
      ? await plugin.request('usage.refresh', payload)
      : await plugin.request('usage.get', payload)
    set(snapshotAtom, next)
    set(selectedRangeAtom, next.range)
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    const prev = read(snapshotAtom)
    set(snapshotAtom, {
      range: targetRange,
      hasKey: prev?.hasKey ?? false,
      keySource: prev?.keySource ?? 'none',
      language: prev?.language,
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
 * Handle range dropdown selection changes and fetch usage for the new range.
 */
function handleRangeChange(nextValue: string): Promise<void> {
  const nextRange = normalizeUsageRange(nextValue)
  set(selectedRangeAtom, nextRange)
  return loadUsage(true, nextRange)
}

/**
 * Save the API key draft to Orca's encrypted secret store via the worker and verify immediately.
 */
async function handleSaveKey(): Promise<void> {
  const draft = read(keyDraftAtom).trim()
  if (!draft) {
    set(keyNoticeAtom, { kind: 'empty' })
    return
  }
  set(savingKeyAtom, true)
  set(keyNoticeAtom, null)
  try {
    const next = await plugin.request('key.save', { apiKey: draft, locale: env.locale })
    set(snapshotAtom, next)
    set(keyDraftAtom, '')
    set(
      keyNoticeAtom,
      next.error ? { kind: 'verifyFailed', error: next.error } : { kind: 'saved' }
    )
  } catch (err) {
    set(keyNoticeAtom, {
      kind: 'error',
      message: err instanceof Error ? err.message : String(err)
    })
  } finally {
    set(savingKeyAtom, false)
  }
}

/**
 * Clear the saved API key from Orca's encrypted secret store.
 */
async function handleClearKey(): Promise<void> {
  set(savingKeyAtom, true)
  set(keyNoticeAtom, null)
  try {
    const next = await plugin.request('key.clear', { locale: env.locale })
    set(snapshotAtom, next)
    set(keyDraftAtom, '')
    set(keyNoticeAtom, { kind: 'cleared' })
  } catch (err) {
    set(keyNoticeAtom, {
      kind: 'error',
      message: err instanceof Error ? err.message : String(err)
    })
  } finally {
    set(savingKeyAtom, false)
  }
}

/**
 * Panel lifecycle setup hook: subscribe to worker broadcasts and load initial data.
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
 * Render subscription quota / account balance card across credit-pool, legacy window, and PAYG plans.
 */
function QuotaCard({
  snapshot,
  locale,
  msg
}: {
  snapshot: OllamaUsageSnapshot
  locale: SupportedLocale
  msg: Messages
}) {
  const included = snapshot.balance?.included
  const purchasedUsd = snapshot.balance?.purchased?.balance_usd ?? 0

  // Case 1: Monthly / periodic credit-pool subscription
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
    const resetHint = formatTimeUntil(included.period?.until, Date.now(), locale)

    return (
      <Card
        title={msg.quotaCardTitle}
        description={resetHint ? msg.quotaResetDesc(resetHint) : msg.quotaIncludedDesc}
      >
        <Stack gap="sm">
          <Row justify="between" align="center">
            <Text weight="semibold" size="md">
              {`${formatUsd(included.balance_usd)} / ${formatUsd(included.allowance_usd)}`}
            </Text>
            <Badge tone={tone}>{msg.quotaRemainingBadge(remainingPct)}</Badge>
          </Row>
          <Progress label={msg.quotaCardTitle} labelHidden value={remainingPct} />
          {purchasedUsd > 0 ? (
            <Row justify="between" align="center">
              <Text muted size="xs">
                {msg.quotaExtraPurchased}
              </Text>
              <Badge tone="accent">{formatUsd(purchasedUsd)}</Badge>
            </Row>
          ) : null}
        </Stack>
      </Card>
    )
  }

  // Case 2: Legacy 5h session + weekly percentage quota windows
  if (included && (included.session || included.weekly)) {
    return (
      <Card title={msg.quotaCardTitle} description={msg.quotaWindowsDesc}>
        <Stack gap="sm">
          {included.session ? (
            <Stack gap="xs">
              <Row justify="between" align="center">
                <Text weight="medium" size="sm">
                  {msg.quotaSessionLabel}
                </Text>
                <Badge tone={pickQuotaTone(included.session.remaining_percent, 20)}>
                  {msg.quotaRemainingBadge(Math.round(included.session.remaining_percent))}
                </Badge>
              </Row>
              <Progress
                label={msg.quotaSessionLabel}
                labelHidden
                value={Math.max(0, Math.min(100, Math.round(included.session.remaining_percent)))}
              />
              {included.session.resets_at ? (
                <Text muted size="xs">
                  {msg.quotaResetCountdown(
                    formatTimeUntil(included.session.resets_at, Date.now(), locale)
                  )}
                </Text>
              ) : null}
            </Stack>
          ) : null}

          {included.weekly ? (
            <Stack gap="xs">
              <Row justify="between" align="center">
                <Text weight="medium" size="sm">
                  {msg.quotaWeeklyLabel}
                </Text>
                <Badge tone={pickQuotaTone(included.weekly.remaining_percent, 20)}>
                  {msg.quotaRemainingBadge(Math.round(included.weekly.remaining_percent))}
                </Badge>
              </Row>
              <Progress
                label={msg.quotaWeeklyLabel}
                labelHidden
                value={Math.max(0, Math.min(100, Math.round(included.weekly.remaining_percent)))}
              />
              {included.weekly.resets_at ? (
                <Text muted size="xs">
                  {msg.quotaResetCountdown(
                    formatTimeUntil(included.weekly.resets_at, Date.now(), locale)
                  )}
                </Text>
              ) : null}
            </Stack>
          ) : null}

          {purchasedUsd > 0 ? (
            <Row justify="between" align="center">
              <Text muted size="xs">
                {msg.quotaExtraPurchased}
              </Text>
              <Badge tone="accent">{formatUsd(purchasedUsd)}</Badge>
            </Row>
          ) : null}
        </Stack>
      </Card>
    )
  }

  // Case 3: Pay-as-you-go purchased balance only
  if (purchasedUsd > 0) {
    return (
      <Card title={msg.accountBalanceTitle} description={msg.accountBalanceDesc}>
        <Row justify="between" align="center">
          <Text weight="semibold" size="md">
            {formatUsd(purchasedUsd)}
          </Text>
          <Badge tone="accent">{msg.paygBadge}</Badge>
        </Row>
      </Card>
    )
  }

  return null
}

/**
 * Render request count, spend, token usage, and recent active buckets for the selected range.
 */
function UsageBreakdownCard({
  snapshot,
  msg
}: {
  snapshot: OllamaUsageSnapshot
  msg: Messages
}) {
  const usage = snapshot.usage
  if (!usage) {
    return null
  }
  const { totals, buckets, granularity } = usage
  const cacheHitRate = computeCacheHitRate(totals.input_tokens, totals.cached_input_tokens)
  // Show up to 8 most recent active buckets (newest first)
  const activeBuckets = buckets.filter((b) => b.request_count > 0 || b.usage_usd > 0)
  const displayBuckets = (activeBuckets.length > 0 ? activeBuckets : buckets).slice(-8).reverse()

  return (
    <Card title={msg.usageCardTitle(snapshot.range)} description={msg.usageCardDesc}>
      <Stack gap="sm">
        <Row justify="between" align="center">
          <Text muted size="xs">
            {msg.usageSpendLabel}
          </Text>
          <Text weight="semibold" size="sm">
            {formatUsd(totals.usage_usd)}
          </Text>
        </Row>
        <Row justify="between" align="center">
          <Text muted size="xs">
            {msg.usageRequestsLabel}
          </Text>
          <Text weight="medium" size="sm">
            {msg.usageRequestsValue(totals.request_count)}
          </Text>
        </Row>
        <Row justify="between" align="center">
          <Text muted size="xs">
            {msg.usageTokensLabel}
          </Text>
          <Text size="xs">
            {msg.usageTokensValue(
              formatTokens(totals.input_tokens),
              formatTokens(totals.cached_input_tokens),
              cacheHitRate,
              formatTokens(totals.output_tokens)
            )}
          </Text>
        </Row>

        {displayBuckets.length > 0 ? (
          <Stack gap="xs">
            <Separator />
            <Text muted size="xs">
              {msg.usageRecentBucketsLabel}
            </Text>
            <List label={msg.usageRecentBucketsLabel}>
              {displayBuckets.map((bucket) => {
                const label = formatBucketLabel(bucket.from, granularity)
                const desc = msg.usageBucketDesc(
                  bucket.request_count,
                  formatTokens(bucket.input_tokens),
                  formatTokens(bucket.output_tokens)
                )
                return (
                  <ListItem
                    key={bucket.from}
                    title={bucket.partial ? msg.usageBucketInProgress(label) : label}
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
 * Main sidebar panel component.
 */
export default function OllamaUsagePanel() {
  const snapshot = read(snapshotAtom)
  const range = read(selectedRangeAtom)
  const loading = read(loadingAtom)
  const keyDraft = read(keyDraftAtom)
  const savingKey = read(savingKeyAtom)
  const keyNoticeState = read(keyNoticeAtom)

  const locale = resolveLocale(snapshot?.language, env.locale)
  const msg = getMessages(locale)
  const keyInfo = describeKeySource(snapshot?.keySource ?? 'none', msg)
  const keyNotice = formatKeyNotice(keyNoticeState, msg)

  return (
    <Stack gap="md">
      {/* Header & manual refresh action */}
      <Row justify="between" align="center">
        <Heading level={2}>{msg.panelHeading}</Heading>
        <Button
          size="sm"
          icon="refresh"
          variant="outline"
          disabled={loading}
          onPress={() => loadUsage(true)}
        >
          {loading ? msg.refreshingButton : msg.refreshButton}
        </Button>
      </Row>

      {/* Range selector & API keys link */}
      <Row justify="between" align="center" gap="sm">
        <Select
          label={msg.rangeSelectLabel}
          labelHidden
          value={range}
          options={getRangeOptions(msg)}
          disabled={loading}
          onChange={handleRangeChange}
        />
        <Link href="https://ollama.com/settings/keys">{msg.getApiKeyLink}</Link>
      </Row>

      {/* Initial loading indicator */}
      {!snapshot && loading ? (
        <Row gap="xs" align="center">
          <Spinner label={msg.loadingSpinnerLabel} />
          <Text muted size="xs">
            {msg.loadingText}
          </Text>
        </Row>
      ) : null}

      {/* Error banner */}
      {snapshot?.error ? (
        <Card title={msg.errorCardTitle}>
          <Text tone="danger" size="xs">
            {snapshot.error}
          </Text>
        </Card>
      ) : null}

      {/* Onboarding empty state or quota + usage breakdown */}
      {snapshot && !snapshot.hasKey ? (
        <EmptyState icon="cloud" title={msg.emptyTitle} description={msg.emptyDescription} />
      ) : null}

      {snapshot && snapshot.hasKey ? (
        <QuotaCard snapshot={snapshot} locale={locale} msg={msg} />
      ) : null}
      {snapshot && snapshot.hasKey ? <UsageBreakdownCard snapshot={snapshot} msg={msg} /> : null}

      {/* Last updated timestamp */}
      {snapshot?.updatedAt ? (
        <Text muted size="xs">
          {msg.lastUpdatedPrefix}
          <RelativeTime at={snapshot.updatedAt} />
        </Text>
      ) : null}

      <Separator />

      {/* Encrypted API key management */}
      <Card title={msg.apiKeyCardTitle} description={msg.apiKeyCardDesc}>
        <Stack gap="sm">
          <Row justify="between" align="center">
            <Text muted size="xs">
              {msg.apiKeyStatusLabel}
            </Text>
            <Badge tone={keyInfo.tone}>{keyInfo.label}</Badge>
          </Row>

          <Input
            label={msg.apiKeyInputLabel}
            type="password"
            placeholder={msg.apiKeyInputPlaceholder}
            value={keyDraft}
            disabled={savingKey}
            onChange={(value) => set(keyDraftAtom, value)}
            onSubmit={handleSaveKey}
          />

          <Row gap="xs">
            <Button size="sm" tone="accent" disabled={savingKey} onPress={handleSaveKey}>
              {savingKey ? msg.verifyingButton : msg.saveAndRefreshButton}
            </Button>
            {snapshot?.keySource === 'secret' ? (
              <Button
                size="sm"
                variant="ghost"
                tone="danger"
                disabled={savingKey}
                onPress={handleClearKey}
              >
                {msg.clearKeyButton}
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
