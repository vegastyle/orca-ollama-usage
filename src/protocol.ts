/**
 * 面板（panel）与后台工作线程（worker）之间的共享协议与类型定义。
 * 所有请求名与推送事件均通过 declaration merging 挂载到 `orca` 模块，提供端到端类型校验。
 */

/** 支持的 Ollama Cloud 用量统计周期。 */
export type UsageRange = '24h' | '7d' | '30d'

/** 当前生效的 API Key 来源类型。 */
export type KeySource = 'secret' | 'env' | 'none'

/** Orca 语义色彩级别，与状态栏和徽章保持一致。 */
export type StatusTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger'

/** 标准订阅周期起止时间（ISO 8601 UTC 字符串）。 */
export interface BillingPeriod {
  /** 当前周期开始时间（含）。 */
  from: string
  /** 当前周期结束/重置时间（不含）。 */
  until: string
}

/** 旧版套餐按百分比计费的窗口配额信息。 */
export interface LegacyQuotaWindow {
  /** 剩余额度百分比（0~100）。 */
  remaining_percent: number
  /** 配额重置时间（ISO 8601 字符串）。 */
  resets_at?: string
}

/** `GET /api/balance` 返回的包含额度区块（兼容新版金额池与旧版百分比窗口）。 */
export interface IncludedBalance {
  /** 新版套餐：当前周期剩余可用金额（USD）。 */
  balance_usd?: number
  /** 新版套餐：当前周期总赠送额度（USD）。 */
  allowance_usd?: number
  /** 新版套餐：账单重置周期。 */
  period?: BillingPeriod
  /** 旧版套餐：短期会话窗口配额。 */
  session?: LegacyQuotaWindow
  /** 旧版套餐：每周窗口配额。 */
  weekly?: LegacyQuotaWindow
}

/** `GET /api/balance` 返回的额外充值余额区块。 */
export interface PurchasedBalance {
  /** 未过期的额外充值余额（USD）。 */
  balance_usd?: number
}

/** Ollama Cloud `/api/balance` 完整响应结构。 */
export interface BalanceData {
  /** 订阅套餐包含额度。 */
  included?: IncludedBalance
  /** 额外充值额度。 */
  purchased?: PurchasedBalance
}

/** Ollama Cloud `/api/usage` 聚合汇总指标。 */
export interface UsageTotals {
  /** 请求总次数。 */
  request_count: number
  /** 费用总计（USD）。 */
  usage_usd: number
  /** 标准输入 Token 总数。 */
  input_tokens: number
  /** 命中缓存的输入 Token 总数。 */
  cached_input_tokens: number
  /** 输出 Token 总数。 */
  output_tokens: number
}

/** Ollama Cloud `/api/usage` 单个时间分片（按小时或按天）明细。 */
export interface UsageBucket {
  /** 分片起始时间（ISO 8601）。 */
  from: string
  /** 分片结束时间（ISO 8601）。 */
  until: string
  /** 是否为当前尚未结束的活跃分片。 */
  partial?: boolean
  /** 分片内请求次数。 */
  request_count: number
  /** 分片内费用（USD）。 */
  usage_usd: number
  /** 分片内输入 Token 数。 */
  input_tokens: number
  /** 分片内缓存命中输入 Token 数。 */
  cached_input_tokens: number
  /** 分片内输出 Token 数。 */
  output_tokens: number
}

/** Ollama Cloud `/api/usage` 完整响应结构。 */
export interface UsageData {
  /** 查询的时间范围。 */
  range: UsageRange
  /** 数据作用域（如 self）。 */
  scope?: string
  /** 聚合粒度（hour / day）。 */
  granularity?: string
  /** 统计窗口起始时间。 */
  from?: string
  /** 统计窗口结束时间。 */
  until?: string
  /** 窗口内总计指标。 */
  totals: UsageTotals
  /** 按时间排序的分片列表。 */
  buckets: UsageBucket[]
}

/** 插件缓存并在面板与状态栏之间同步的完整快照。 */
export interface OllamaUsageSnapshot {
  /** 当前展示或查询的时间范围。 */
  range: UsageRange
  /** 当前是否有可用 API Key。 */
  hasKey: boolean
  /** 当前生效的 Key 来源（绝不向前端回传明文 Key）。 */
  keySource: KeySource
  /** 余额与配额详情（未拉取或无 Key 时为 null）。 */
  balance: BalanceData | null
  /** 指定时间范围的用量详情（未拉取或无 Key 时为 null）。 */
  usage: UsageData | null
  /** 最近一次成功拉取的时间戳（毫秒）。 */
  updatedAt: number | null
  /** 最近一次拉取失败的友好错误提示（成功时为 null）。 */
  error: string | null
}

declare module 'orca' {
  interface PluginRequests {
    /** 获取当前快照（无缓存且存在 Key 时会自动触发一次拉取）。 */
    'usage.get': {
      input?: { range?: UsageRange }
      output: OllamaUsageSnapshot
    }
    /** 强制立即向 Ollama Cloud 拉取最新余额与用量。 */
    'usage.refresh': {
      input?: { range?: UsageRange }
      output: OllamaUsageSnapshot
    }
    /** 将 API Key 写入 Orca 加密密钥库并立即测试拉取。 */
    'key.save': {
      input: { apiKey: string }
      output: OllamaUsageSnapshot
    }
    /** 清除 Orca 加密密钥库中的 API Key 并更新状态。 */
    'key.clear': {
      output: OllamaUsageSnapshot
    }
  }

  interface PluginPanelEvents {
    /** 后台轮询、命令刷新或 Key 变更完成后广播最新快照给所有打开的面板。 */
    'usage.updated': OllamaUsageSnapshot
  }
}
