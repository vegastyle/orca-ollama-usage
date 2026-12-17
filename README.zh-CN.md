# Ollama Cloud Usage — Orca 插件

[English](./README.md) | [简体中文](./README.zh-CN.md)

在 **Orca IDE** 底部状态栏和右侧边栏实时查看 **Ollama Cloud** 的剩余额度、账单/配额重置周期以及 `24h` / `7d` / `30d` 的请求与 Token 用量统计。

## 核心特性

- **底部状态栏常驻显示**：实时展示剩余额度百分比与金额（兼容新版月度额度池、旧版 `5h / 周` 百分比窗口以及纯按量充值账户），低于阈值自动切换告警色；点击即可手动刷新。
- **侧边栏可视化面板**：
  - 剩余额度进度条与周期重置倒计时；
  - `24h` / `7d` / `30d` 消费金额、请求次数、输入 / 缓存命中率 / 输出 Token 汇总及最近活跃时段明细；
  - 内置加密 API Key 管理（使用 Orca 原生 `secrets:own` 加密存储，绝不明文落盘）。
- **中英双语支持**：默认自动跟随 Orca 界面语言（`env.locale`），也可在插件设置中手动固定为 **English** 或 **简体中文**。
- **零外部依赖、原生风格**：基于 Orca `worker-panel`（TypeScript + TSX 语义组件），自动跟随 Orca 浅色/深色主题。

## 安装方式

### 方式一：通过 GitHub 仓库直接安装（推荐）

```bash
orca plugin install wy3388/orca-ollama-usage
```

> 首次安装运行代码的插件时，Orca 会列出所需权限（`storage:own`、`secrets:own`、`settings:own`）并输出带 `--approve <fingerprint>` 的确认命令，核对无误后执行确认即可。

### 方式二：本地文件夹加载（开发调试）

```bash
orca plugin dev load /path/to/orca-ollama-usage
```

## 配置 Ollama API Key

支持以下两种方式（任选其一，插件加密存储优先）：

1. **在插件面板里填写（推荐）**：打开右侧 **Ollama Cloud Usage** 面板，粘贴从 [ollama.com/settings/keys](https://ollama.com/settings/keys) 创建的 API Key，点击 **保存并刷新**（通过 Orca 本地加密密钥库安全保存）。
2. **通过环境变量提供**：在启动 Orca 的环境中配置 `OLLAMA_API_KEY`。

## 可用设置项（Orca 设置 → 插件 → Ollama Cloud Usage）

| 设置项 | 默认值 | 说明 |
| :--- | :--- | :--- |
| 界面语言（Language） | `auto` | 默认自动跟随 Orca 界面语言，也可手动选择 `en`（English）或 `zh`（简体中文） |
| 自动刷新间隔（分钟） | `5` | 后台定时轮询 Ollama Cloud 接口的周期（`1~120` 分钟） |
| 默认用量统计周期 | `24h` | 可选 `24h` / `7d` / `30d` |
| Ollama API 基础地址 | `https://ollama.com` | 可自定义为自建反代地址 |
| 低额度告警阈值（%） | `20` | 剩余额度低于该值时状态栏切换为告警色 |

## 本地开发与验证

```bash
# 校验 manifest 与主机 API 调用
orca plugin validate . --json

# 运行单元测试（Worker + 面板）
orca plugin test . --json

# 多场景渲染自检
orca plugin check . --json
```

## 隐私与安全

- API Key 仅保存在 Orca 加密密钥库中，或从本机环境变量读取，不会写入明文配置或日志；
- 仅向用户配置的 Ollama API 地址（默认 `https://ollama.com`）发起只读 `GET /api/balance` 与 `GET /api/usage` 请求。

## License

MIT
