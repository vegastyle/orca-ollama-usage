# Ollama Cloud Usage — Orca Plugin

[English](./README.md) | [简体中文](./README.zh-CN.md)

View real-time **Ollama Cloud** remaining quota, billing/window reset timers, and `24h` / `7d` / `30d` request & token usage statistics directly in **Orca IDE**'s bottom status bar and right sidebar.

## Features

- **Persistent Status Bar Indicator**: Displays remaining quota percentage and USD balance in real time (supports monthly credit-pool plans, legacy `5h / weekly` percentage windows, and pay-as-you-go balances). Automatically switches to a warning/danger tone below your configured threshold; click anytime to refresh.
- **Visual Sidebar Panel**:
  - Remaining quota progress bars and reset countdowns;
  - `24h` / `7d` / `30d` spend, request counts, input / prompt-cache hit rate / output token totals, and recent active bucket breakdowns;
  - Built-in encrypted API key management powered by Orca's native `secrets:own` store (never written to plaintext config files).
- **Bilingual UI (English & Simplified Chinese)**: Automatically follows Orca's UI language (`env.locale`) out of the box, with an optional `Language` setting override (`Auto` / `English` / `简体中文`).
- **Zero External Dependencies & Native Styling**: Built on Orca `worker-panel` (TypeScript + declarative TSX components), adapting automatically to Orca light and dark themes.

## Installation

### Option 1: Install from GitHub (Recommended)

```bash
orca plugin install wy3388/orca-ollama-usage
```

> When installing a code-executing plugin for the first time, Orca lists the requested capabilities (`storage:own`, `secrets:own`, `settings:own`) and prints a confirmation command with `--approve <fingerprint>`. Review and run that command to approve.

### Option 2: Load a Local Folder (Development)

```bash
orca plugin dev load /path/to/orca-ollama-usage
```

## Configure Ollama API Key

Either method is supported (encrypted plugin storage takes priority):

1. **Enter in the Sidebar Panel (Recommended)**: Open the **Ollama Cloud Usage** panel in the right sidebar, paste an API key from [ollama.com/settings/keys](https://ollama.com/settings/keys), and click **Save & Refresh** (stored securely in Orca's encrypted secret store).
2. **Environment Variable**: Set `OLLAMA_API_KEY` in the environment used to launch Orca.

## Settings (`Orca Settings → Plugins → Ollama Cloud Usage`)

| Setting | Default | Description |
| :--- | :--- | :--- |
| Language | `auto` | Display language (`auto` follows Orca UI, `en` for English, `zh` for Simplified Chinese) |
| Auto-refresh Interval (minutes) | `5` | Background polling interval for Ollama Cloud endpoints (`1–120` min) |
| Default Usage Range | `24h` | Default time window (`24h` / `7d` / `30d`) |
| Ollama API Base URL | `https://ollama.com` | Customize if routing through a self-hosted reverse proxy |
| Low Quota Warning Threshold (%) | `20` | Switch status bar to warning tone when remaining quota falls below this percentage |

## Local Development & Verification

```bash
# Validate manifest and host API usage
orca plugin validate . --json

# Run unit tests (worker + panel)
orca plugin test . --json

# Run multi-scenario offline render checks
orca plugin check . --json
```

## Privacy & Security

- Your API key is stored only in Orca's encrypted secret store or read from `OLLAMA_API_KEY`, and is never written to plaintext configs or logs;
- Only read-only `GET /api/balance` and `GET /api/usage` requests are sent to your configured Ollama API base URL (default `https://ollama.com`).

## License

MIT
