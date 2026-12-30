# dsh-cronkit

[简体中文](README.md) · [English](README-en.md)

[![License](https://img.shields.io/badge/license-Apache%202.0-blue.svg)](LICENSE) [![DSH plugin](https://img.shields.io/badge/dsh--plugin-✅-green)](https://github.com/topics/dsh-plugin)


**面向 DeepSeek Harness 的本地事件触发器：支持 Cron 定时、防抖 `fs.watch` 与仅监听 `127.0.0.1` 的 HMAC-SHA256 Webhook，内置强制预算熔断与防重入锁。**

<!-- automd:compat -->
DSH `>=0.4.0-rc.1 <0.5.0-0`（兼容 `0.4.1-alpha.1` PTC 默认模式） · Node `^24.22.3 || >=26.13.1` · Apache-2.0 · 零运行时依赖
<!-- /automd:compat -->


### 装完后第一句试试

> 用 `trigger_list` 列出当前已配置的 Cron / `fs.watch` / Webhook 触发器与熔断配额状态，并用 `trigger_history` 查看最近执行审计。

## 简介

`dsh-cronkit`让 DeepSeek Harness 安全响应本地定时任务（Cron）、目录文件变更（防抖 `fs.watch`）以及仅绑定本机回环 `127.0.0.1` 的 HMAC-SHA256 验签 Webhook。每条触发器都必须配置预算熔断上限（`maxRunsPerHour`、`maxTokensPerRun`、`maxDailyCostUsd`）与防重入锁，超限自动暂停并写入审计历史。

## 快速上手

安装插件并在 Profile 中引入 `cordis.patch.yml`：

```bash
dsh plugin --profile <name> add dsh-cronkit
```

```yaml
- insert:
    - id: perrylink-cron-triggers
      name: 'dsh-cronkit'
      config:
        enabled: true
        readOnly: true
        webhookBindHost: 127.0.0.1
        defaultMaxRunsPerHour: 12
        defaultMaxTokensPerRun: 16000
        defaultMaxDailyCostUsd: 2.0
```

默认可使用 `trigger_list` 查看触发器与 `trigger_history` 查看审计日志（例如直接发送：“用 `trigger_list` 列出当前已配置的定时与 Webhook 触发器”）；需要新建、启停或手动执行触发器时再开启写模式并通过审批。


### 从 DSH Desktop 市场安装

所有 PerryLink 插件均可在 DSH Desktop 内置市场中浏览：**市场 → 来源 → 添加来源 → 粘贴** `https://perrylink-dsh-catalog.perrylink.workers.dev/catalog-source.json` **→ 选中**。安装仍需通过市场的 npm 身份校验与你的确认。

## 核心能力

- **三类本地触发源**：支持 Cron 定时表达式、防抖本地目录 `fs.watch` 以及 `127.0.0.1` HMAC-SHA256 验签 Webhook。
- **强制预算熔断器**：强制校验 `maxRunsPerHour`、`maxTokensPerRun` 与 `maxDailyCostUsd`，触发任一阈值即自动暂停并落盘审计记录。
- **防重入锁**：上一次任务尚未结束时阻断同触发器并发重入，避免级联堆积。
- **三层只读防绕过**：默认 `readOnly: true` 仅暴露 2 个只读工具，开启写模式后创建、启停与立即运行均强制触发 Fail-Closed `ctx.approval`。
- **外部 Routines 导入与 Webhook 验签模板（`0.2.0`）**：新增 `importExternalRoutines` 与 `buildWebhookVerificationTemplate`（`src/routines-import.ts`），支持导入外部定时/Routines 定义并生成标准化 HMAC 验签模板。

## 工作原理

触发器注册时即绑定速率、单次 Token 与日费用上限以及防重入锁。每当 Cron 到点、目录事件防抖完成或本机 HMAC-SHA256 Webhook 验签通过时，调度器先核对熔断配额与锁状态；若超限则立刻暂停该触发器并将原因写入 `trigger_history`。

## 命令、工具与界面

| 工具 | 默认可见性（`readOnly: true`） | 用途 |
|---|---|---|
| `trigger_list` | 默认暴露 | 列出已注册触发器及当前熔断状态 |
| `trigger_history` | 默认暴露 | 查看触发执行记录与熔断审计日志 |
| `trigger_create` | 隐藏（写模式 + 审批） | 创建 Cron、`fs.watch` 或本机 Webhook 触发器 |
| `trigger_toggle` | 隐藏（写模式 + 审批） | 启用或暂停指定触发器 |
| `trigger_run_now` | 隐藏（写模式 + 审批） | 在预算与防重入约束内立即执行一次触发器 |

## 配置

支持 `enabled`（`true`）、`readOnly`（`true`）、`webhookBindHost`（`127.0.0.1`）、`defaultMaxRunsPerHour`（`12`）、`defaultMaxTokensPerRun`（`16000`）与 `defaultMaxDailyCostUsd`（`2.0`）。完整配置说明见 [docs/configuration.md](docs/configuration.md)。

## 安全边界、权限与已知限制

- **仅监听本机回环**：Webhook 服务严格绑定 `127.0.0.1` 且强制验证 HMAC-SHA256 签名。
- **三层只读保护**：默认隐藏写工具并在 `tools/pre-execute` 拦截绕过；写模式强制触发 Fail-Closed `ctx.approval`。
- **预算上限不可缺省**：未设置小时次数、单次 Token 与日费用上限的触发器无法生效。
- **宿主进程生命周期**：定时与目录监听仅在 DeepSeek Harness 宿主进程运行期间触发。

## 兼容性

- **DeepSeek Harness**：`>=0.4.0-rc.1 <0.5.0-0`（兼容 `0.4.1-alpha.1` PTC 默认模式）
- **Node.js**：`^24.22.3 || >=26.13.1`
- **对等依赖**：`@deepseek-ai/cordis ^4.3.0`、`@deepseek-ai/dsh-tools >=0.3.0-rc.4 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0`
- **运行时依赖**：无（零依赖）

## 扩展与进阶

- **文档落地自动化**：结合 `fs.watch` 与 `dsh-ingest`，在监听目录出现新 PDF 时自动探测并建立本地缓存索引。
- **成本审计调优**：定期查看 `trigger_history` 调整 `defaultMaxRunsPerHour` 与 `defaultMaxDailyCostUsd`。

## FAQ

**触发器失控循环会无限消耗 Token 吗？**
不会。每条触发器都受 `maxRunsPerHour`、`maxTokensPerRun`、`maxDailyCostUsd` 与防重入锁四重约束，触及上限即自动暂停。

**Webhook 端口会暴露到公网吗？**
不会。默认仅监听 `127.0.0.1` 且每次请求均校验 HMAC-SHA256 签名。

**默认会暴露几个工具？**
默认仅暴露 `trigger_list` 与 `trigger_history` 两个只读工具，写工具需关闭只读并通过审批。

## 生态与互操作

`dsh-cronkit`（`perrylink-cron-triggers`）属于 PerryLink Wave 2 自动化套件，可与 `dsh-ingest`、`dsh-mailgate`、`dsh-pkm` 联动。完整插件家族见 [docs/family.md](docs/family.md)。

## 开发与许可证

```bash
pnpm install
pnpm run check
```

基于 [Apache-2.0](LICENSE) 许可证开源。

<!-- automd:footer -->
<!-- /automd:footer -->
