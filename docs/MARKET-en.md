# Cron & Event Triggers (`dsh-cronkit`)

Local Cron, debounced `fs.watch`, and loopback `127.0.0.1` HMAC-SHA256 webhook triggers for DeepSeek Harness—with mandatory budget circuit breakers and re-entrancy locks.

## Trust & Resource Footprint

| Dimension | Specification |
| :--- | :--- |
| Model tool overhead | Default `readOnly: true` exposes only **2 read-only tools** (`trigger_list`, `trigger_history`); write tools stay hidden |
| Network boundary | **Zero outbound network egress**; webhook binds strictly to `127.0.0.1` with HMAC-SHA256 and 1 MiB body limit |
| Budget circuit breakers | Mandatory `maxRunsPerHour`, `maxTokensPerRun`, and `maxDailyCostUsd` auto-pause triggers when exceeded |
| Loop & audit safety | Per-trigger re-entrancy lock prevents self-trigger loops; 500-entry bounded audit history + optional atomic JSON persistence |
| Runtime dependencies | Zero third-party runtime dependencies |

![dsh-cronkit local triggers and budget circuit breaker architecture](docs/assets/dsh-cronkit-flow-light.svg)

## Why Local Triggers Need Hard Circuit Breakers

- **Stops runaway token loops**: File watchers or cron schedules that mutate watched paths can easily spiral into costly loops. Every trigger checks hourly runs, per-run tokens, daily spend caps, and a re-entrancy lock before firing.
- **Three local trigger sources**: POSIX-compliant Cron (`dom`/`dow` OR semantics, `dow=7` Sunday, local timezone), debounced `fs.watch` (with explicit missing-path audit records), and replay-hardened `127.0.0.1` HMAC-SHA256 webhooks (`${timestamp}.${payload}`).
- **Three-layer read-only protection**: Write tools stay hidden by default and blocked on `tools/pre-execute`; enabling writes still routes every mutation through Fail-Closed `ctx.approval`.

## Quick Install

### Option 1: DSH Official Market (Recommended)

Open **Discover** in DeepSeek Harness, search for `dsh-cronkit` or `Cron & Event Triggers`, click **Install**, and restart the profile when prompted.

### Option 2: CLI

```bash
dsh plugin --profile <name> add dsh-cronkit
```

## Minimal Configuration (`cordis.patch.yml`)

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

Call `trigger_list` to inspect active triggers and circuit-breaker quotas, or `trigger_history` to review bounded execution logs.

## Tool Surface

- `trigger_list` (default read-only): List registered triggers and live budget quotas.
- `trigger_history` (default read-only): Inspect execution and circuit-breaker audit records (capped at 500 entries).
- `trigger_create`, `trigger_toggle`, `trigger_run_now` (requires `readOnly: false` + approval): Create, toggle, or manually trigger within budget caps.

## Core Configuration

| Key | Default | Description |
| :--- | :--- | :--- |
| `enabled` | `true` | Enable the trigger scheduler |
| `readOnly` | `true` | Hide write tools and block bypasses on `tools/pre-execute` |
| `webhookBindHost` | `127.0.0.1` | Loopback bind address for local webhooks |
| `stateFilePath` | `""` | Optional path for atomic JSON trigger state persistence |
| `defaultMaxRunsPerHour` | `12` | Default hourly run cap per trigger |
| `defaultMaxTokensPerRun` | `16000` | Default per-run token cap |
| `defaultMaxDailyCostUsd` | `2.0` | Default daily spend cap (USD) |

## Security & Privacy Boundaries

- **Zero outbound egress & loopback isolation**: The plugin makes no external network calls; local webhooks bind strictly to `127.0.0.1` with mandatory HMAC-SHA256 + timestamp anti-replay verification and a 1 MiB body limit.
- **Three-layer read-only & circuit-breaker guard**: Default `readOnly: true` hides write tools and blocks bypasses at `tools/pre-execute`; write-mode mutations require Fail-Closed `ctx.approval`, and every trigger is bounded by hourly run, per-run token, daily cost caps, and a re-entrancy lock.
