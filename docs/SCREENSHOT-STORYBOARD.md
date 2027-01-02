# dsh-cronkit 视觉资产盘点与 3 张分镜截屏清单

## 一、现有 `docs/assets/` 资产盘点
- `docs/assets/dsh-cronkit-flow-light.svg`（4.5 KB）：浅色主题架构与数据流图，保留并用于 GitHub README `<picture>` 与市场详情页 `docs/MARKET-{zh,en}.md`。
- `docs/assets/dsh-cronkit-flow-dark.svg`（4.5 KB）：暗色主题架构与数据流图，保留并用于 GitHub README `<picture>`。
- 暂无 `1440×900` 真实 UI 实拍 PNG；待无头实拍验收落位后，再统一嵌入全部 11 份 `README*.md` 第 11 行 `</div>` 之后，并向 `package.json#files` 补充 `"docs/assets/*.png"` 白名单。

## 二、3 张高转化分镜（统一 1440×900 · 浅色主题 · DPR 1 · `C:\dshcap\` 脱敏隔离）

`dsh-cronkit` 属于**自动化触发器与预算熔断工具类**插件（参照标杆仓 `dsh-lsp-actions` 与 `dsh-memento`），通过真实 DSH Web UI 展开工具卡片 `IN` / `OUT` 与 Fail-Closed `approveEscalation` 审批卡片完成实拍：

1. **Shot 01（`docs/assets/dsh-cronkit-shot01-triggers-quotas.png`）** — 首屏全宽 Hero：只读模式触发器清单与预算配额
   - **场景**：在隔离 `DSH_HOME`（`C:\dshcap\dsh-cronkit-cap`）中通过脱敏 `stateFilePath` 预置 2–3 条示例触发器（POSIX Cron、`fs.watch` 监听 `C:\dshcap\dsh-cronkit-demo\inbox`、`127.0.0.1` HMAC Webhook），默认 `readOnly: true` 仅暴露 2 个只读工具，展开 `trigger_list` 工具卡片 `IN` / `OUT`。
   - **必现元素**：清晰展示每条触发器的 `kind`、调度/路径与强制预算三元组（`maxRunsPerHour`、`maxTokensPerRun`、`maxDailyCostUsd`），无写工具暴露。
2. **Shot 02（`docs/assets/dsh-cronkit-shot02-write-approval.png`）** — 左栏：写模式触发 Fail-Closed 审批门
   - **场景**：在隔离 profile 中设置 `readOnly: false`，由 Agent 调用 `trigger_create`（或 `trigger_run_now`），捕获真实 DSH 宿主弹出的 `approveEscalation` 审批卡片。
   - **必现元素**：真实呈现宿主渲染的审批字段（工具名、权限模式、`justification` 与 `Reject / Allow once` 按钮）；若涉及 Webhook 密钥参数仅使用脱敏占位符，绝不露出真实密钥。
3. **Shot 03（`docs/assets/dsh-cronkit-shot03-breaker-audit.png`）** — 右栏：预算熔断与防重入审计历史闭环
   - **场景**：触发一次超出 `maxTokensPerRun` / `maxDailyCostUsd` 上限的演练运行，展开 `trigger_history` 工具卡片 `IN` / `OUT`，展示 `status: "blocked_budget"`（或 `blocked_reentrant`）及自动暂停原因与有界审计日志（500 条上限）。
   - **必现元素**：真实的 `runId`、`status`、`tokensUsed`、`costUsd` 与 `reason` 字段，清晰证明硬预算熔断生效。

## 三、无头 Playwright 实拍方案（`C:\dshcap\` 隔离规范）

1. **隔离目录**：在 `C:\dshcap\dsh-cronkit-cap\` 下建立独立 `DSH_HOME` 与演示工作区（严禁使用 `%TEMP%` 以防露出真实用户名）。
2. **宿主配置（`cordis.patch.yml`）**：
   - 切至 `standard` Agent Preset 并设 `legacyEnabled: true`（使直接工具卡片在 DSH `0.4.1-alpha.1` 下可见）。
   - 挂载 `dsh-cronkit`（Shot 01/03 用 `readOnly: true` + `stateFilePath: "C:\\dshcap\\dsh-cronkit-cap\\state.json"`，Shot 02 切 `readOnly: false`），配合 `D:\DSHproject\scripts\capture-flagship-20261231\mock-llm.mjs` 驱动确定性工具调用与审批弹窗。
3. **截屏与核验**：
   - 复用 `D:\DSHproject\scripts\capture-flagship-20261231` 的 Playwright Chromium，统一 `viewport: { width: 1440, height: 900 }`、`deviceScaleFactor: 1`、`colorScheme: 'light'`。
   - 带 token 的本地 URL 仅在内存中提取，绝不落盘。
   - 拍后用 Node `readUInt32BE(16)` / `readUInt32BE(20)` 核验 3 张 PNG 均为 `1440×900` 且单图 `< 200 KB`，复核脱敏无误后清理 `C:\dshcap\dsh-cronkit-cap\`。

## 四、脱敏与诚实核对点
- 画面中 `stateFilePath` 与 `fs.watch` 路径仅允许使用 `C:\dshcap\...` 脱敏短路径，严禁出现本机真实用户名。
- Webhook 仅绑定 `127.0.0.1`，不出现公网地址或真实 HMAC Secret。
- 11 语图注严格忠于画面实际渲染字段，不超前宣称未渲染元素。
