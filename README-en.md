<div align="center">

# dsh-cronkit

**Local Event Triggers for DeepSeek Harness: POSIX Cron, Debounced `fs.watch`, and Loopback `127.0.0.1` HMAC-SHA256 Webhooks with Mandatory Budget Circuit Breakers**

Current version `v0.2.2` · `DSH >=0.3.0-rc.4 <0.5.0-0` · `Node ^24.22.3 || >=26.13.1` · `Zero Runtime Deps` · `Apache-2.0`

[简体中文](README.md) · **English** · [繁體中文](README-zh-TW.md) · [日本語](README-ja.md) · [한국어](README-ko.md) · [हिन्दी](README-hi.md) · [Español](README-es.md) · [Português](README-pt.md) · [Français](README-fr.md) · [Deutsch](README-de.md) · [Русский](README-ru.md)

</div>

<!-- automd:compat -->
> Compatibility: DSH `>=0.4.0-rc.1 <0.5.0-0` (aligned with `0.4.1-alpha.1` default PTC mode) · Node `^24.22.3 || >=26.13.1` · `Apache-2.0` · Zero runtime dependencies
<!-- /automd:compat -->

## Why dsh-cronkit

Connecting an agent to cron schedules, filesystem watchers, or webhooks without guardrails risks runaway token loops or accidentally exposing a local HTTP listener to the network. `dsh-cronkit` (`perrylink-cron-triggers`) binds mandatory hourly run caps, per-run token limits, daily cost ceilings, and re-entrancy locks to every trigger, defaulting to read-only mode and loopback-only (`127.0.0.1`) binding.

- **Three local trigger sources**: POSIX-compliant Cron (`dom`/`dow` OR semantics, `dow=7` Sunday, local timezone `minuteKey`), debounced `fs.watch` (explicit missing-path warning), and `127.0.0.1` HMAC-SHA256 webhooks (strict `routePath` 404 check, 1 MiB body limit returning 413).
- **Mandatory budget circuit breaker & re-entrancy lock**: Every trigger enforces `maxRunsPerHour`, `maxTokensPerRun`, and `maxDailyCostUsd`; breaching any threshold auto-pauses the trigger and writes to bounded audit history (500-entry cap), with optional atomic JSON persistence via `stateFilePath`.
- **Anti-replay verification & external routines import (`0.2.0`)**: Timestamped webhook requests strictly verify `${timestamp}.${payload}` HMAC without falling back to raw `payload`; includes `importExternalRoutines` and `buildWebhookVerificationTemplate`.

## Architecture & Flow

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/dsh-cronkit-flow-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/dsh-cronkit-flow-light.svg">
  <img alt="dsh-cronkit local trigger and budget circuit breaker architecture" src="docs/assets/dsh-cronkit-flow-light.svg" width="100%">
</picture>

1. **Event ingress**: Cron ticks, debounced directory watchers, and the `127.0.0.1` HMAC-SHA256 webhook verify signatures, routes, and payload limits.
2. **Circuit breaker & lock**: Before execution, the scheduler checks hourly runs, per-run tokens, daily cost ceilings, and the per-trigger re-entrancy lock; breaches immediately pause the trigger and record the reason.
3. **Read-only guard & persistence**: Defaults to `readOnly: true` exposing only 2 read-only tools; mutations require write mode plus Fail-Closed `ctx.approval`, with atomic JSON persistence via `stateFilePath` and a 500-entry audit log.

## Quickstart

### 1. Install the Plugin

```bash
dsh plugin --profile <name> add dsh-cronkit
```

### 2. Minimal Configuration (`cordis.patch.yml`)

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

### 3. Verify in Session

Call `trigger_list` to inspect active triggers and circuit-breaker quotas, and `trigger_history` to review recent execution audits (both read-only tools are marked `isConcurrencySafe`).

## Tool Reference

| Tool | Default Visibility (`readOnly: true`) | Purpose |
| :--- | :--- | :--- |
| `trigger_list` | Exposed by default | Lists registered triggers and current circuit-breaker quota states |
| `trigger_history` | Exposed by default | Inspects execution records and circuit-breaker audit logs (500-entry cap) |
| `trigger_create` | Hidden (write mode + approval) | Creates a Cron, `fs.watch`, or loopback Webhook trigger |
| `trigger_toggle` | Hidden (write mode + approval) | Enables or pauses a specified trigger |
| `trigger_run_now` | Hidden (write mode + approval) | Manually runs a trigger once within budget and re-entrancy guards |

## Configuration

Full configuration guide in [docs/configuration.md](docs/configuration.md):

| Key | Default | Description |
| :--- | :--- | :--- |
| `enabled` | `true` | Enable the `dsh-cronkit` trigger scheduler |
| `readOnly` | `true` | Read-only master switch; hides write tools and blocks bypasses on `tools/pre-execute` |
| `webhookBindHost` | `127.0.0.1` | Local Webhook bind host (loopback-only by default) |
| `stateFilePath` | `""` | Optional path for atomic JSON persistence of trigger configs and enabled states |
| `defaultMaxRunsPerHour` | `12` | Default hourly execution cap for newly created triggers |
| `defaultMaxTokensPerRun` | `16000` | Default per-run token cap for newly created triggers |
| `defaultMaxDailyCostUsd` | `2.0` | Default daily cost cap in USD for newly created triggers |

## Security & Development

- **Three-layer read-only & loopback boundaries**: Webhooks bind strictly to `127.0.0.1` with mandatory HMAC-SHA256 verification; write tools stay hidden by default and blocked on `tools/pre-execute`, requiring Fail-Closed `ctx.approval` when write mode is enabled. Schedules run only while the DSH host process is active.
- **Local verification & ecosystem**: Run `pnpm run check` for typecheck, build, unit tests, G1–G8 static gates, and 11-language README sync. See [docs/family.md](docs/family.md). Licensed under [Apache-2.0](LICENSE).

<!-- automd:footer -->
<!-- /automd:footer -->
