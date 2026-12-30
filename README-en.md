# dsh-cronkit

[简体中文](README.md) · [English](README-en.md)

[![License](https://img.shields.io/badge/license-Apache%202.0-blue.svg)](LICENSE) [![DSH plugin](https://img.shields.io/badge/dsh--plugin-✅-green)](https://github.com/topics/dsh-plugin)

English | [简体中文](README-zh.md)

**Local Cron, debounced `fs.watch`, and loopback `127.0.0.1` HMAC-SHA256 webhook event triggers for DeepSeek Harness with mandatory budget circuit breakers and re-entrancy locks.**

<!-- automd:compat -->
DSH `>=0.4.0-rc.1 <0.5.0-0` · Node `^24.22.3 || >=26.13.1` · Apache-2.0 · Zero runtime dependencies
<!-- /automd:compat -->

## Overview

`dsh-cronkit` lets DeepSeek Harness react to local schedules (Cron), debounced filesystem changes (`fs.watch`), and loopback-only (`127.0.0.1`) HMAC-SHA256 signed webhooks. Every trigger requires explicit budget circuit-breaker ceilings (`maxRunsPerHour`, `maxTokensPerRun`, `maxDailyCostUsd`) plus a re-entrancy lock so runaway loops pause automatically and leave an auditable history.

## Quick Start

> **Before You Start**: Defaults to `readOnly: true` (exposing only `trigger_list` and `trigger_history`). Switch `readOnly: false` to enable approval-gated trigger creation (`trigger_create`).

Install the plugin and add its profile patch (`cordis.patch.yml`):

```bash
dsh plugin --profile <name> add dsh-cronkit
# Replace <name> with `desktop` (DSH Desktop) or `web` (CLI/Web)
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

**First prompt to try**: `List all active triggers and recent execution history` (calls `trigger_list` / `trigger_history`; set `readOnly: false` to enable approval-gated trigger creation, toggling, and manual runs).

## Core Capabilities

- **Three local trigger sources**: Supports Cron schedules, debounced local directory `fs.watch`, and loopback `127.0.0.1` HMAC-SHA256 verified webhooks.
- **Mandatory budget circuit breakers**: Enforces `maxRunsPerHour`, `maxTokensPerRun`, and `maxDailyCostUsd` on every trigger; breaching any limit automatically pauses the trigger and logs an audit entry.
- **Re-entrancy locks**: Prevents overlapping runs of the same trigger when a previous execution is still in progress.
- **Three-layer read-only defaults**: Defaults to `readOnly: true`, exposing only `trigger_list` and `trigger_history` while gating `trigger_create`, `trigger_toggle`, and `trigger_run_now` behind write mode and Fail-Closed `ctx.approval`.
- **External Routines import & webhook verification templates (`0.2.0`)**: Adds `importExternalRoutines` and `buildWebhookVerificationTemplate` (`src/routines-import.ts`) to import external scheduled routines and generate standardized HMAC verification templates.

## How It Works

Triggers are registered with explicit rate, token, and daily-cost caps plus a per-trigger re-entrancy lock. When a Cron tick, debounced filesystem event, or valid HMAC-SHA256 loopback webhook arrives, `dsh-cronkit` checks the circuit breaker and lock before dispatching; if any ceiling is reached, the trigger transitions to paused and records the breach in `trigger_history`.

## Commands, Tools & UI

| Tool | Default Visibility (`readOnly: true`) | Purpose |
|---|---|---|
| `trigger_list` | Exposed | List registered triggers and current circuit-breaker state |
| `trigger_history` | Exposed | Inspect trigger execution and circuit-breaker audit logs |
| `trigger_create` | Hidden (write mode + approval) | Create a Cron, `fs.watch`, or loopback webhook trigger |
| `trigger_toggle` | Hidden (write mode + approval) | Enable or pause an existing trigger |
| `trigger_run_now` | Hidden (write mode + approval) | Run a trigger immediately within budget and lock limits |

## Configuration

Configurable options include `enabled` (`true`), `readOnly` (`true`), `webhookBindHost` (`127.0.0.1`), `defaultMaxRunsPerHour` (`12`), `defaultMaxTokensPerRun` (`16000`), and `defaultMaxDailyCostUsd` (`2.0`). See [docs/configuration.md](docs/configuration.md) for the complete schema.

## Security Boundaries, Permissions & Known Limitations

- **Loopback-only webhooks**: Webhook listeners bind to `127.0.0.1` and require HMAC-SHA256 signature verification.
- **Three-layer read-only protection**: `readOnly: true` hides all mutating trigger tools and blocks bypass attempts at `tools/pre-execute`; write mode enforces Fail-Closed `ctx.approval`.
- **Mandatory budget ceilings**: No trigger can be created without `maxRunsPerHour`, `maxTokensPerRun`, and `maxDailyCostUsd` bounds.
- **Local process lifecycle**: Cron and `fs.watch` triggers operate while the DeepSeek Harness host process is running.

## Compatibility

- **DeepSeek Harness**: `>=0.4.0-rc.1 <0.5.0-0`
- **Node.js**: `>=24.9.0 <25 || >=26.13.1`
- **Peer dependencies**: `@deepseek-ai/cordis ^4.2.1`, `@deepseek-ai/dsh-tools >=0.3.0-rc.4 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0`
- **Runtime dependencies**: None (zero dependencies)

## Extensions & Advanced Usage

- **File-drop pipelines**: Combine `fs.watch` triggers with `dsh-ingest` to automatically probe and index newly added PDFs under a watch folder.
- **Audit visibility**: Review `trigger_history` periodically to tune `defaultMaxRunsPerHour` and `defaultMaxDailyCostUsd` for recurring workflows.

## FAQ

**Can a runaway trigger burn unlimited tokens?**
No. Every trigger enforces `maxRunsPerHour`, `maxTokensPerRun`, `maxDailyCostUsd`, and a re-entrancy lock; exceeding any limit automatically pauses the trigger.

**Are webhooks exposed to the public internet?**
No. The webhook server binds strictly to `127.0.0.1` and verifies HMAC-SHA256 signatures on every request.

**How many tools are visible by default?**
2 read-only tools (`trigger_list` and `trigger_history`). Mutating tools require `readOnly: false` and Fail-Closed `ctx.approval`.

## Ecosystem & Interoperability

`dsh-cronkit` (`perrylink-cron-triggers`) is part of the PerryLink Wave 2 automation suite and pairs cleanly with `dsh-ingest`, `dsh-mailgate`, and `dsh-pkm`. Browse the full catalog in [docs/family.md](docs/family.md).

## Development & License

```bash
pnpm install
pnpm run check
```

Licensed under the [Apache-2.0](LICENSE) license.

<!-- automd:footer -->
<!-- /automd:footer -->
