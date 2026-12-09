/**
 * 侧边栏组件面板交互单元测试：验证未配置态、保存 Key、刷新与周期切换渲染。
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

test('面板正确渲染未配置态并在保存 API Key 后展示余额与用量', async () => {
  let current: OllamaUsageSnapshot = {
    range: '24h',
    hasKey: false,
    keySource: 'none',
    balance: null,
    usage: null,
    updatedAt: null,
    error: null
  }

  const host = mockHost({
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

  const view = await mount(panel, { host })
  assert.ok(view.find({ label: '尚未配置 Ollama API Key' }))

  await view.type({ label: 'Ollama API Key' }, 'my-secret-key')
  await view.press({ text: '保存并刷新' })

  assert.ok(view.find({ text: '剩余 73%' }))
  assert.ok(view.find({ text: '$72.50 / $100.00' }))
  assert.ok(view.find({ text: '15 次' }))

  // 切换周期到 7d
  await view.select({ label: '统计周期' }, '7d')
  assert.ok(view.find({ label: '用量明细（7d）' }))

  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.refusals, [])
  await view.unmount()
})
