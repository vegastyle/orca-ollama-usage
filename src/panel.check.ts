/**
 * `orca plugin check` scenarios: verify panel rendering offline across key business states and locales.
 */
import { defineCheck } from 'orca/testing'

const creditSnapshot = {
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
      request_count: 18,
      usage_usd: 0.42,
      input_tokens: 128000,
      cached_input_tokens: 42000,
      output_tokens: 19600
    },
    buckets: [
      {
        from: '2026-12-09T07:00:00Z',
        until: '2026-12-09T08:00:00Z',
        request_count: 10,
        usage_usd: 0.25,
        input_tokens: 80000,
        cached_input_tokens: 30000,
        output_tokens: 12000
      },
      {
        from: '2026-12-09T08:00:00Z',
        until: '2026-12-09T08:30:00Z',
        partial: true,
        request_count: 8,
        usage_usd: 0.17,
        input_tokens: 48000,
        cached_input_tokens: 12000,
        output_tokens: 7600
      }
    ]
  },
  updatedAt: 1796808600000,
  error: null
}

const legacySnapshot = {
  range: '24h',
  hasKey: true,
  keySource: 'env',
  balance: {
    included: {
      session: {
        remaining_percent: 78,
        resets_at: '2026-12-09T13:00:00Z'
      },
      weekly: {
        remaining_percent: 32,
        resets_at: '2026-12-14T00:00:00Z'
      }
    },
    purchased: {
      balance_usd: 10
    }
  },
  usage: {
    range: '24h',
    granularity: 'hour',
    totals: {
      request_count: 5,
      usage_usd: 0.05,
      input_tokens: 32000,
      cached_input_tokens: 8000,
      output_tokens: 4500
    },
    buckets: []
  },
  updatedAt: 1796808600000,
  error: null
}

export default defineCheck({
  noKey: {},
  creditPlan: {
    secrets: { ollamaApiKey: 'demo-key-not-used-because-cached' },
    storage: { snapshot: creditSnapshot }
  },
  legacyPlan: {
    secrets: { ollamaApiKey: 'demo-key-not-used-because-cached' },
    storage: { snapshot: legacySnapshot }
  },
  creditPlanZh: {
    settings: { language: 'zh' },
    secrets: { ollamaApiKey: 'demo-key-not-used-because-cached' },
    storage: { snapshot: creditSnapshot }
  }
})
