/**
 * Worker, i18n, and Ollama API unit tests (using injected mock fetch, zero live network calls).
 */
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { resolveLocale } from './i18n'
import { computeStatusBarView, formatTimeUntil, formatTokens, formatUsd, type FetchLike } from './ollama'
import type { OllamaUsageSnapshot } from './protocol'
import * as main from './worker'

/** Build a mock `fetch` responder matching URL substrings to static JSON payloads. */
function createMockFetch(routes: Record<string, { status?: number; body: unknown }>): FetchLike {
  return async (url) => {
    const match = Object.entries(routes).find(([pattern]) => url.includes(pattern))
    if (!match) {
      return {
        ok: false,
        status: 404,
        statusText: 'Not Found',
        json: async () => ({ error: 'not found' }),
        text: async () => 'not found'
      }
    }
    const status = match[1].status ?? 200
    const body = match[1].body
    return {
      ok: status >= 200 && status < 300,
      status,
      statusText: status === 200 ? 'OK' : 'Error',
      json: async () => body,
      text: async () => (typeof body === 'string' ? body : JSON.stringify(body))
    }
  }
}

test('without API key, worker shows localized onboarding status bar item without network requests', async () => {
  let called = false
  main.setWorkerRuntimeDeps({
    getEnvKey: () => undefined,
    getSystemLocale: () => 'en-US',
    fetchFn: async () => {
      called = true
      throw new Error('should not fetch without key')
    }
  })

  const host = mockHost({
    results: { 'statusBar.update': { ok: true } }
  })
  const worker = await mountWorker(main, { host })
  const snap = await worker.request('usage.get', { locale: 'en-US' })

  assert.equal(called, false)
  assert.equal(snap.hasKey, false)
  assert.equal(snap.keySource, 'none')
  assert.equal(snap.balance, null)
  assert.deepEqual(worker.refusals, [])

  const statusUpdates = host.callsOf('statusBar.update') as { text: string }[]
  assert.equal(statusUpdates[statusUpdates.length - 1]?.text, 'Ollama: No Key')

  // Reporting a Chinese UI locale switches the status bar in auto mode
  await worker.request('usage.get', { locale: 'zh-CN' })
  const zhUpdates = host.callsOf('statusBar.update') as { text: string }[]
  assert.equal(zhUpdates[zhUpdates.length - 1]?.text, 'Ollama 未配置 Key')

  await worker.deactivate()
  main.setWorkerRuntimeDeps()
})

test('saving API key fetches credit-pool plan, updates status bar & cache, and clears cleanly', async () => {
  main.setWorkerRuntimeDeps({
    getEnvKey: () => undefined,
    getSystemLocale: () => 'en-US',
    fetchFn: createMockFetch({
      '/api/balance': {
        body: {
          included: {
            balance_usd: 72.5,
            allowance_usd: 100,
            period: { from: '2026-12-01T00:00:00Z', until: '2027-01-01T00:00:00Z' }
          },
          purchased: { balance_usd: 25 }
        }
      },
      '/api/usage?range=24h': {
        body: {
          range: '24h',
          granularity: 'hour',
          totals: {
            request_count: 15,
            usage_usd: 0.12,
            input_tokens: 106000,
            cached_input_tokens: 46000,
            output_tokens: 13600
          },
          buckets: []
        }
      }
    })
  })

  const host = mockHost({
    results: { 'statusBar.update': { ok: true } }
  })
  const worker = await mountWorker(main, { host })
  const snap = await worker.request('key.save', { apiKey: 'test-ollama-key', locale: 'en-US' })

  assert.equal(snap.hasKey, true)
  assert.equal(snap.keySource, 'secret')
  assert.equal(snap.error, null)
  assert.equal(snap.balance?.included?.balance_usd, 72.5)
  assert.equal(snap.usage?.totals.request_count, 15)
  assert.equal(host.data().secrets[main.SECRET_KEY_NAME], 'test-ollama-key')
  assert.ok(worker.posts.some((p) => p.event === 'usage.updated'))

  // Clear key command returns localized message
  const msg = await worker.command('ollama-usage.clearKey')
  assert.equal(msg, 'Cleared saved Ollama API key')
  assert.equal(host.data().secrets[main.SECRET_KEY_NAME], undefined)

  await worker.deactivate()
  main.setWorkerRuntimeDeps()
})

test('computeStatusBarView and formatters support both English and Chinese locales', () => {
  const nowMs = Date.parse('2026-12-09T09:00:00Z')
  const legacy: OllamaUsageSnapshot = {
    range: '24h',
    hasKey: true,
    keySource: 'secret',
    balance: {
      included: {
        session: { remaining_percent: 78, resets_at: '2026-12-09T12:00:00Z' },
        weekly: { remaining_percent: 15, resets_at: '2026-12-14T00:00:00Z' }
      }
    },
    usage: null,
    updatedAt: 1796808600000,
    error: null
  }

  const enView = computeStatusBarView(legacy, 20, nowMs, 'en')
  assert.equal(enView.text, 'Ollama 5h 78% · Wk 15%')
  assert.equal(enView.tone, 'warning')
  assert.match(enView.tooltip, /Session resets: in 3h/)

  const zhView = computeStatusBarView(legacy, 20, nowMs, 'zh')
  assert.equal(zhView.text, 'Ollama 5h 78% · 周 15%')
  assert.equal(zhView.tone, 'warning')
  assert.match(zhView.tooltip, /会话重置：3小时后/)

  const authFail: OllamaUsageSnapshot = {
    range: '24h',
    hasKey: true,
    keySource: 'secret',
    balance: null,
    usage: null,
    updatedAt: null,
    error: 'Invalid or unauthorized API key (HTTP 401)'
  }
  assert.equal(computeStatusBarView(authFail, 20, nowMs, 'en').text, 'Ollama: Fetch Failed')
  assert.equal(computeStatusBarView(authFail, 20, nowMs, 'zh').text, 'Ollama 拉取失败')

  assert.equal(resolveLocale('auto', 'en-US'), 'en')
  assert.equal(resolveLocale('auto', 'zh-CN'), 'zh')
  assert.equal(resolveLocale('en', 'zh-CN'), 'en')
  assert.equal(resolveLocale('zh', 'en-US'), 'zh')
  assert.equal(formatTimeUntil('2026-12-09T10:25:00Z', nowMs, 'en'), 'in 1h 25m')
  assert.equal(formatTimeUntil('2026-12-09T10:25:00Z', nowMs, 'zh'), '1小时25分钟后')

  assert.equal(formatUsd(0.0045), '$0.0045')
  assert.equal(formatUsd(72.5), '$72.50')
  assert.equal(formatTokens(106_000), '106.0K')
  assert.equal(formatTokens(1_500_000), '1.50M')
})
