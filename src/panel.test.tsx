/**
 * Sidebar components panel unit tests covering English & Chinese locales, API key management, and range switching.
 */
import { assert, mockHost, mount, test } from 'orca/testing'
import * as panel from './panel'
import type { OllamaUsageSnapshot } from './protocol'

const SAMPLE_SNAPSHOT: OllamaUsageSnapshot = {
  range: '24h',
  hasKey: true,
  keySource: 'secret',
  balance: {
    included: {
      balance_usd: 72.5,
      allowance_usd: 100,
      period: {
        from: '2026-12-01T00:00:00Z',
        until: '2027-01-01T00:00:00Z'
      }
    },
    purchased: {
      balance_usd: 25
    }
  },
  usage: {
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
  },
  updatedAt: 1796808600000,
  error: null
}

function createPanelHost() {
  let current: OllamaUsageSnapshot = {
    range: '24h',
    hasKey: false,
    keySource: 'none',
    balance: null,
    usage: null,
    updatedAt: null,
    error: null
  }

  return mockHost({
    requests: {
      'usage.get': () => current,
      'usage.refresh': (input) => {
        const range = (input as { range?: OllamaUsageSnapshot['range'] } | undefined)?.range ?? '24h'
        current = { ...SAMPLE_SNAPSHOT, range, usage: { ...SAMPLE_SNAPSHOT.usage!, range } }
        return current
      },
      'key.save': () => {
        current = SAMPLE_SNAPSHOT
        return current
      },
      'key.clear': () => {
        current = {
          range: '24h',
          hasKey: false,
          keySource: 'none',
          balance: null,
          usage: null,
          updatedAt: null,
          error: null
        }
        return current
      }
    }
  })
}

test('panel renders English UI by default (en-US) and updates on API key save and range switch', async () => {
  const host = createPanelHost()
  const view = await mount(panel, { host, locale: 'en-US' })

  assert.ok(view.find({ label: 'Ollama API Key Not Configured' }))

  await view.type({ label: 'Ollama API Key' }, 'my-secret-key')
  await view.press({ text: 'Save & Refresh' })

  assert.ok(view.find({ text: '73% left' }))
  assert.ok(view.find({ text: '$72.50 / $100.00' }))
  assert.ok(view.find({ text: '15 requests' }))

  await view.select({ label: 'Usage range' }, '7d')
  assert.ok(view.find({ label: 'Usage Breakdown (7d)' }))

  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.refusals, [])
  await view.unmount()
})

test('panel renders Simplified Chinese UI when Orca locale is zh-CN or language setting is zh', async () => {
  const host = createPanelHost()
  const view = await mount(panel, { host, locale: 'zh-CN' })

  assert.ok(view.find({ label: '尚未配置 Ollama API Key' }))

  await view.type({ label: 'Ollama API Key' }, 'my-secret-key')
  await view.press({ text: '保存并刷新' })

  assert.ok(view.find({ text: '剩余 73%' }))
  assert.ok(view.find({ text: '$72.50 / $100.00' }))
  assert.ok(view.find({ text: '15 次' }))

  await view.select({ label: '统计周期' }, '7d')
  assert.ok(view.find({ label: '用量明细（7d）' }))

  // Broadcast explicit English language setting override from worker
  await view.post('usage.updated', { ...SAMPLE_SNAPSHOT, range: '7d', language: 'en' })
  assert.ok(view.find({ label: 'Usage Breakdown (7d)' }))
  assert.ok(view.find({ text: '73% left' }))

  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.refusals, [])
  await view.unmount()
})
