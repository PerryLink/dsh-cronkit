# 本地事件触发器与预算熔断（dsh-cronkit）

面向 DeepSeek Harness 的本地定时与事件触发底座：支持 POSIX Cron、防抖 `fs.watch` 与本机 `127.0.0.1` HMAC-SHA256 Webhook，强制绑定预算熔断与死循环防重入锁。

## 信任与资源边界

| 维度 | 当前规格 |
| :--- | :--- |
| 模型工具占用 | 默认 `readOnly: true` 仅暴露 **2 个只读工具**（`trigger_list`、`trigger_history`）；写工具默认隐藏 |
| 网络边界 | **零外网出口请求**；Webhook 严格绑定本机回环 `127.0.0.1`，强制 HMAC-SHA256 验签与 1 MiB 请求体上限 |
| 预算熔断 | 强制配置 `maxRunsPerHour`、`maxTokensPerRun`、`maxDailyCostUsd`，触及任一上限自动暂停 |
| 防重入与审计 | 单触发器防重入锁杜绝死循环；维护 500 条有界审计历史并支持原子 JSON 状态持久化 |
| 运行时依赖 | 零第三方运行时依赖，纯 Node.js 原生实现 |

![dsh-cronkit 本地事件触发与预算熔断架构](docs/assets/dsh-cronkit-flow-light.svg)

## 为什么自动化触发器必须带硬熔断

- **防账单失控与死循环**：定时或文件监听一旦触发 Agent 修改被监听目录，极易形成自激循环。本插件在执行前强制校验小时频次、单次 Token、日费用上限及防重入锁，越界即刻自动暂停并记入审计日志。
- **三类本地触发源**：支持符合 POSIX 语义的 Cron（`dom`/`dow` OR 语义、`dow=7` 为周日、本地时区）、防抖 `fs.watch`（路径缺失显式告警）以及带防重放时间戳校验（`${timestamp}.${payload}`）的本机 HMAC Webhook。
- **三层只读保护**：默认隐藏创建/启停/手动触发 3 个写工具，并在 `tools/pre-execute` 拦截绕过；显式关闭 `readOnly` 后所有变更仍须经 Fail-Closed `ctx.approval`。

## 快速安装

### 方式一：DSH 官方市场（推荐）

在 DeepSeek Harness 打开 **Discover（插件市场）**，搜索 `dsh-cronkit` 或 `本地事件触发器与预算熔断`，点击 **Install** 并按提示重启 profile 生效。

### 方式二：CLI 命令安装

```bash
dsh plugin --profile <name> add dsh-cronkit
```

## 最小配置示例（`cordis.patch.yml`）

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

安装后可直接调用 `trigger_list` 查看触发器与熔断配额状态，或用 `trigger_history` 查看最近执行审计。

## 工具清单

- `trigger_list`（默认只读）：列出已注册触发器及当前熔断配额。
- `trigger_history`（默认只读）：查看执行与熔断审计日志（上限 500 条）。
- `trigger_create` / `trigger_toggle` / `trigger_run_now`（需 `readOnly: false` + 审批）：创建、启停或在预算约束内立即试跑触发器。

## 常用配置项

| 配置键 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `enabled` | `true` | 是否启用触发器调度器 |
| `readOnly` | `true` | 只读总开关，隐藏写工具并拦截绕过 |
| `webhookBindHost` | `127.0.0.1` | Webhook 监听地址（默认仅本机回环） |
| `stateFilePath` | `""` | 可选原子 JSON 持久化状态文件路径 |
| `defaultMaxRunsPerHour` | `12` | 每小时最大触发次数上限 |
| `defaultMaxTokensPerRun` | `16000` | 单次触发最大 Token 上限 |
| `defaultMaxDailyCostUsd` | `2.0` | 每日最大费用上限（美元） |

## 安全与隐私边界

- **零外网出口与回环隔离**：插件不发起任何外部网络请求；Webhook 严格绑定 `127.0.0.1` 并强制校验 HMAC-SHA256 与时间戳防重放，单请求体上限 1 MiB。
- **三层只读与硬熔断兜底**：默认 `readOnly: true` 隐藏写工具并在 `tools/pre-execute` 拦截绕过；写模式所有变更须经 Fail-Closed `ctx.approval`，且每条触发器均受小时频次、单次 Token、日费用上限与防重入锁约束。
