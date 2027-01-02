<div align="center">

# dsh-cronkit

**面向 DeepSeek Harness 的本地事件触发器：Cron 定时、防抖 `fs.watch` 与本机 `127.0.0.1` HMAC-SHA256 Webhook，内置强制预算熔断与防重入锁**

当前版本 `v0.2.1` · `DSH >=0.3.0-rc.4 <0.5.0-0` · `Node ^24.22.3 || >=26.13.1` · `Zero Runtime Deps` · `Apache-2.0`

**简体中文** · [English](README-en.md) · [繁體中文](README-zh-TW.md) · [日本語](README-ja.md) · [한국어](README-ko.md) · [हिन्दी](README-hi.md) · [Español](README-es.md) · [Português](README-pt.md) · [Français](README-fr.md) · [Deutsch](README-de.md) · [Русский](README-ru.md)

</div>

<!-- automd:compat -->
> 兼容性：DSH `>=0.4.0-rc.1 <0.5.0-0`（兼容 `0.4.1-alpha.1` PTC 默认模式） · Node `^24.22.3 || >=26.13.1` · `Apache-2.0` · 零运行时依赖
<!-- /automd:compat -->

## 痛点与定位

让 Agent 响应定时任务、本地文件变更或本地 Webhook 时，最危险的问题是触发器失控循环刷爆 Token 账单，或不小心把 Webhook 端口暴露到公网。`dsh-cronkit`（`perrylink-cron-triggers`）为每条触发器强制绑定小时次数、单次 Token 与日费用上限以及防重入锁，默认以只读模式运行并仅监听 `127.0.0.1` 回环地址。

- **三类本地触发源**：支持符合 POSIX 语义的 Cron（`dom`/`dow` OR 语义、`dow=7` 为周日、本地时区 `minuteKey`）、防抖 `fs.watch`（缺失路径显式告警）以及 `127.0.0.1` HMAC-SHA256 验签 Webhook（严格校对 `routePath` 返回 404、1 MiB 请求体上限返回 413）。
- **强制预算熔断与防重入锁**：必须配置 `maxRunsPerHour`、`maxTokensPerRun` 与 `maxDailyCostUsd`，触及任一上限自动暂停并写入有界审计历史（上限 500 条）；支持 `stateFilePath` 原子 JSON 持久化。
- **防重放验签与外部 Routines 导入（`0.2.0`）**：携带时间戳头的 Webhook 严格校验 `${timestamp}.${payload}` HMAC，不再回退裸 `payload`；内置 `importExternalRoutines` 与 `buildWebhookVerificationTemplate`。

## 架构与数据流

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/dsh-cronkit-flow-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/dsh-cronkit-flow-light.svg">
  <img alt="dsh-cronkit 本地事件触发与预算熔断架构图" src="docs/assets/dsh-cronkit-flow-light.svg" width="100%">
</picture>

1. **事件接入层**：Cron 调度器、防抖目录监听器与 `127.0.0.1` HMAC-SHA256 Webhook 接收事件并完成签名、路由与请求体上限校验。
2. **熔断与并发控制层**：执行前核对小时频次、单次 Token、日费用预算与单触发器防重入锁，超限立即暂停触发器并记录原因。
3. **只读保护与持久化层**：默认 `readOnly: true` 仅暴露 2 个只读工具；开启写模式后变更动作须经 Fail-Closed `ctx.approval`，状态通过 `stateFilePath` 原子落盘并维护 500 条有界审计历史。

## 3 分钟上手

### 1. 安装插件

```bash
dsh plugin --profile <name> add dsh-cronkit
```

### 2. 最小配置（`cordis.patch.yml`）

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

### 3. 在会话中验证

安装后可直接调用 `trigger_list` 查看当前触发器与熔断配额状态，并用 `trigger_history` 查看最近执行审计（两项只读工具均标注 `isConcurrencySafe`）。

## 工具清单

| 工具 | 默认可见性（`readOnly: true`） | 用途 |
| :--- | :--- | :--- |
| `trigger_list` | 默认暴露 | 列出已注册触发器及当前熔断配额状态 |
| `trigger_history` | 默认暴露 | 查看触发执行记录与熔断审计日志（有界 500 条） |
| `trigger_create` | 隐藏（写模式 + 审批） | 创建 Cron、`fs.watch` 或本机 Webhook 触发器 |
| `trigger_toggle` | 隐藏（写模式 + 审批） | 启用或暂停指定触发器 |
| `trigger_run_now` | 隐藏（写模式 + 审批） | 在预算与防重入约束内立即执行一次触发器 |

## 配置

完整配置说明与示例见 [docs/configuration.md](docs/configuration.md)：

| 配置键 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `enabled` | `true` | 是否启用 `dsh-cronkit` 触发器调度器 |
| `readOnly` | `true` | 只读模式总开关；为 `true` 时隐藏写工具并在 `tools/pre-execute` 拦截绕过 |
| `webhookBindHost` | `127.0.0.1` | 本机 Webhook 监听地址（默认仅限本机回环） |
| `stateFilePath` | `""` | 可选路径，开启触发器配置与启停状态的原子 JSON 持久化 |
| `defaultMaxRunsPerHour` | `12` | 新建触发器默认每小时最大触发次数 |
| `defaultMaxTokensPerRun` | `16000` | 新建触发器默认单次执行最大 Token 上限 |
| `defaultMaxDailyCostUsd` | `2.0` | 新建触发器默认每日最大费用上限（美元） |

## 安全边界与开发验证

- **三层只读与回环边界**：Webhook 严格绑定 `127.0.0.1` 并强制验证 HMAC-SHA256；默认隐藏写工具并在 `tools/pre-execute` 拦截绕过，开启写模式后变更均须经过 Fail-Closed `ctx.approval`；定时与监听仅在 DSH 宿主进程运行期间有效。
- **本地验证与生态**：运行 `pnpm run check` 执行类型检查、构建、单测、G1–G8 静态门禁与 11 语 README 同步校验。插件家族见 [docs/family.md](docs/family.md)，基于 [Apache-2.0](LICENSE) 开源。

<!-- automd:footer -->
<!-- /automd:footer -->
