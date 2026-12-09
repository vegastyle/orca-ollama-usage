/**
 * Worker 与 Ollama API 纯函数单元测试（使用注入的 mock fetch，不依赖真实网络）。
 */
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { computeStatusBarView, formatTokens, formatUsd, type FetchLike } from './ollama'
import type { OllamaUsageSnapshot } from './protocol'
import * as main from './worker'

/** 构造返回指定 JSON 负载的 mock fetch 函数。 */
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

test('未配置 API Key 时状态栏显示温和引导且不触发外网请求', async () => {
  let called = false
  main.setWorkerRuntimeDeps({
    getEnvKey: () => undefined,
    fetchFn: async () => {
      called = true
      throw new Error('should not fetch without key')
    }
  })

  const host = mockHost({
    results: { 'statusBar.update': { ok: true } }
  })
  const worker = await mountWorker(main, { host })
  const snap = await worker.request('usage.get')

  assert.equal(called, false)
  assert.equal(snap.hasKey, false)
  assert.equal(snap.keySource, 'none')
  assert.equal(snap.balance, null)
  assert.deepEqual(worker.refusals, [])

  await worker.deactivate()
  main.setWorkerRuntimeDeps()
})

test('保存 API Key 后拉取新版金额套餐并更新状态栏与缓存', async () => {
  main.setWorkerRuntimeDeps({
    getEnvKey: () => undefined,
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
  const snap = await worker.request('key.save', { apiKey: 'test-ollama-key' })

  assert.equal(snap.hasKey, true)
  assert.equal(snap.keySource, 'secret')
  assert.equal(snap.error, null)
  assert.equal(snap.balance?.included?.balance_usd, 72.5)
  assert.equal(snap.usage?.totals.request_count, 15)
  assert.equal(host.data().secrets[main.SECRET_KEY_NAME], 'test-ollama-key')
  assert.ok(worker.posts.some((p) => p.event === 'usage.updated'))

  // 验证清除 Key 后回到未配置状态
  const cleared = await worker.request('key.clear')
  assert.equal(cleared.hasKey, false)
  assert.equal(cleared.keySource, 'none')
  assert.equal(host.data().secrets[main.SECRET_KEY_NAME], undefined)

  await worker.deactivate()
  main.setWorkerRuntimeDeps()
})

test('computeStatusBarView 正确处理旧版百分比套餐、低额度告警与鉴权失败', () => {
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
  const view = computeStatusBarView(legacy, 20, Date.parse('2026-12-09T09:00:00Z'))
  assert.equal(view.text, 'Ollama 5h 78% · 周 15%')
  assert.equal(view.tone, 'warning')

  const authFail: OllamaUsageSnapshot = {
    range: '24h',
    hasKey: true,
    keySource: 'secret',
    balance: null,
    usage: null,
    updatedAt: null,
    error: 'API Key 无效或无权限（HTTP 401）'
  }
  const failView = computeStatusBarView(authFail, 20)
  assert.equal(failView.text, 'Ollama 拉取失败')
  assert.equal(failView.tone, 'danger')

  assert.equal(formatUsd(0.0045), '$0.0045')
  assert.equal(formatUsd(72.5), '$72.50')
  assert.equal(formatTokens(106_000), '106.0K')
  assert.equal(formatTokens(1_500_000), '1.50M')
})
