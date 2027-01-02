<div align="center">

# dsh-cronkit

**Lokale Ereignis-Trigger für DeepSeek Harness: POSIX-Cron, entprelltes `fs.watch` und Loopback-`127.0.0.1`-HMAC-SHA256-Webhook mit verpflichtendem Budget-Schutzschalter**

Aktuelle Version `v0.2.1` · `DSH >=0.3.0-rc.4 <0.5.0-0` · `Node ^24.22.3 || >=26.13.1` · `Zero Runtime Deps` · `Apache-2.0`

[简体中文](README.md) · [English](README-en.md) · [繁體中文](README-zh-TW.md) · [日本語](README-ja.md) · [한국어](README-ko.md) · [हिन्दी](README-hi.md) · [Español](README-es.md) · [Português](README-pt.md) · [Français](README-fr.md) · **Deutsch** · [Русский](README-ru.md)

</div>

<!-- automd:compat -->
> Kompatibilität: DSH `>=0.4.0-rc.1 <0.5.0-0` (kompatibel mit dem PTC-Standardmodus in `0.4.1-alpha.1`) · Node `^24.22.3 || >=26.13.1` · `Apache-2.0` · Keine Laufzeitabhängigkeiten
<!-- /automd:compat -->

## Problem und Positionierung

Wer einen Agenten ohne Leitplanken an Cron-Jobs, Dateisystem-Watcher oder Webhooks anbindet, riskiert unkontrollierte Token-Schleifen oder versehentlich öffentlich erreichbare Webhook-Ports. `dsh-cronkit` (`perrylink-cron-triggers`) koppelt jeden Trigger zwingend an stündliche Ausführungsgrenzen, Token-Limits pro Lauf, Tageskosten-Obergrenzen und eine Wiedereintrittssperre – standardmäßig schreibgeschützt und ausschließlich an `127.0.0.1` gebunden.

- **Drei lokale Trigger-Quellen**: POSIX-Cron (`dom`/`dow`-OR-Semantik, `dow=7` Sonntag, lokaler `minuteKey`), entprelltes `fs.watch` (explizite Warnung bei fehlendem Pfad) sowie `127.0.0.1`-HMAC-SHA256-Webhook (strikte `routePath`-Prüfung 404, 1-MiB-Limit mit 413).
- **Pflicht-Budget-Schutzschalter & Re-entrancy-Lock**: Erzwingt `maxRunsPerHour`, `maxTokensPerRun` und `maxDailyCostUsd`; bei Überschreitung wird der Trigger automatisch pausiert und in der begrenzten Audit-Historie (max. 500 Einträge) protokolliert, optional atomar persistiert über `stateFilePath`.
- **Anti-Replay-Prüfung & Routines-Import (`0.2.0`)**: Webhooks mit Zeitstempel-Header prüfen strikt `${timestamp}.${payload}` ohne Fallback auf rohes `payload`; enthält `importExternalRoutines` und `buildWebhookVerificationTemplate`.

## Architektur und Datenfluss

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/dsh-cronkit-flow-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/dsh-cronkit-flow-light.svg">
  <img alt="dsh-cronkit Architektur für lokale Trigger und Budget-Schutzschalter" src="docs/assets/dsh-cronkit-flow-light.svg" width="100%">
</picture>

1. **Ereigniseingang**: Cron, entprelltes `fs.watch` und der `127.0.0.1`-HMAC-SHA256-Webhook prüfen Signatur, Route und Payload-Größe.
2. **Schutzschalter & Sperre**: Prüft vor der Ausführung Stundenquote, Token-Limit, Tageskosten und Wiedereintrittssperre und pausiert bei Überschreitung sofort.
3. **Schreibschutz & Persistenz**: Standardmäßig legt `readOnly: true` nur 2 Lese-Tools offen; Änderungen erfordern Schreibmodus plus Fail-Closed-`ctx.approval`.

## 3-Minuten-Schnellstart

### 1. Plugin installieren

```bash
dsh plugin --profile <name> add dsh-cronkit
```

### 2. Minimalkonfiguration (`cordis.patch.yml`)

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

### 3. In der Sitzung prüfen

Nutze `trigger_list` für registrierte Trigger samt Quotenstatus und `trigger_history` für das jüngste Ausführungs-Audit (beide Lese-Tools sind als `isConcurrencySafe` markiert).

## Tool-Übersicht

| Tool | Standard-Sichtbarkeit (`readOnly: true`) | Zweck |
| :--- | :--- | :--- |
| `trigger_list` | Standardmäßig sichtbar | Listet registrierte Trigger und aktuelle Quoten auf |
| `trigger_history` | Standardmäßig sichtbar | Zeigt Ausführungs- und Audit-Historie (max. 500 Einträge) |
| `trigger_create` | Versteckt (Schreibmodus + Freigabe) | Erstellt einen Cron-, `fs.watch`- oder Loopback-Webhook-Trigger |
| `trigger_toggle` | Versteckt (Schreibmodus + Freigabe) | Aktiviert oder pausiert einen Trigger |
| `trigger_run_now` | Versteckt (Schreibmodus + Freigabe) | Führt einen Trigger einmalig innerhalb aller Limits aus |

## Konfiguration

Vollständige Konfigurationsreferenz siehe [docs/configuration.md](docs/configuration.md):

| Schlüssel | Standard | Beschreibung |
| :--- | :--- | :--- |
| `enabled` | `true` | Aktiviert den `dsh-cronkit`-Trigger-Scheduler |
| `readOnly` | `true` | Schreibschutz-Hauptschalter (blendet Schreib-Tools aus und blockiert `tools/pre-execute`) |
| `webhookBindHost` | `127.0.0.1` | Lokaler Webhook-Bind-Host (standardmäßig nur Loopback) |
| `stateFilePath` | `""` | Optionaler Pfad für atomare JSON-Persistenz von Konfiguration und Zustand |
| `defaultMaxRunsPerHour` | `12` | Standard-Limit für Ausführungen pro Stunde bei neuen Triggern |
| `defaultMaxTokensPerRun` | `16000` | Standard-Token-Limit pro Ausführung |
| `defaultMaxDailyCostUsd` | `2.0` | Standard-Tageskostenlimit in USD |

## Sicherheitsgrenzen und lokale Prüfung

- **Dreistufiger Schreibschutz & Loopback**: Webhook bindet strikt an `127.0.0.1` mit Pflicht-HMAC-SHA256; Schreib-Tools bleiben standardmäßig verborgen und auf `tools/pre-execute` blockiert und erfordern aktiviert Fail-Closed-`ctx.approval`.
- **Lokale Verifikation & Ökosystem**: `pnpm run check` führt Typecheck, Build, Tests, G1–G8-Gates und 11-sprachigen README-Abgleich aus. Siehe [docs/family.md](docs/family.md). Lizenz: [Apache-2.0](LICENSE).
