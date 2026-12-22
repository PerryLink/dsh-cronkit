# Configuration — dsh-cronkit (`perrylink-cron-triggers`)

This document describes the configuration schema and registered tools for `dsh-cronkit` (Cordis Row ID: `perrylink-cron-triggers`).

## Profile Configuration (`cordis.patch.yml`)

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

## Parameters

| Key | Type | Default | Description |
|---|---|---|---|
| `enabled` | `boolean` | `true` | Enable or disable the local event triggers plugin. |
| `readOnly` | `boolean` | `true` | Exposes only `trigger_list` and `trigger_history`; hides mutating trigger tools and blocks bypass attempts at `tools/pre-execute`. |
| `webhookBindHost` | `string` | `127.0.0.1` | Loopback bind host for HMAC-SHA256 verified local webhooks. |
| `defaultMaxRunsPerHour` | `number` | `12` | Default hourly run ceiling enforced by the budget circuit breaker. |
| `defaultMaxTokensPerRun` | `number` | `16000` | Default per-run token budget ceiling. |
| `defaultMaxDailyCostUsd` | `number` | `2.0` | Default daily USD cost cap; exceeding any limit automatically pauses the trigger and logs an audit entry. |

## Registered Tools

| Tool | Default Visibility (`readOnly: true`) | Purpose |
|---|---|---|
| `trigger_list` | Exposed | List registered Cron, `fs.watch`, and loopback webhook triggers with circuit-breaker status. |
| `trigger_history` | Exposed | Inspect execution and circuit-breaker audit history. |
| `trigger_create` | Hidden (write mode + approval) | Create a trigger with mandatory budget circuit-breaker limits and re-entrancy lock. |
| `trigger_toggle` | Hidden (write mode + approval) | Enable or pause an existing trigger. |
| `trigger_run_now` | Hidden (write mode + approval) | Execute a trigger immediately within budget and re-entrancy constraints. |
