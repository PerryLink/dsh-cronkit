# dsh-cronkit（本地事件触发器与预算熔断）

> **npm 包名**：`dsh-cronkit` · **Cordis Row ID**：`perrylink-cron-triggers` · **Wave 2 (P1)**

## 能力边界与安全模型
- 支持 Cron 定时、本地目录防抖 `fs.watch` 与仅监听 `127.0.0.1` 的 HMAC-SHA256 验签 Webhook。
- **预算熔断器**：强制要求 `maxRunsPerHour`、`maxTokensPerRun`、`maxDailyCostUsd` 与防重入锁；超限自动暂停并写入审计历史。
- **三层只读防绕过（G5）**：默认只读隐藏创建/启停/触发工具，开启写模式后强制触发 `ctx.approval`。

## 工具清单（5 个，只读默认暴露 2 个）
`trigger_list` · `trigger_create` · `trigger_toggle` · `trigger_run_now` · `trigger_history`
