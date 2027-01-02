<div align="center">

# dsh-cronkit

**Disparadores locales de eventos para DeepSeek Harness: Cron POSIX, `fs.watch` con debounce y Webhook HMAC-SHA256 en `127.0.0.1` con cortacircuitos de presupuesto obligatorio**

Versión actual `v0.2.2` · `DSH >=0.3.0-rc.4 <0.5.0-0` · `Node ^24.22.3 || >=26.13.1` · `Zero Runtime Deps` · `Apache-2.0`

[简体中文](README.md) · [English](README-en.md) · [繁體中文](README-zh-TW.md) · [日本語](README-ja.md) · [한국어](README-ko.md) · [हिन्दी](README-hi.md) · **Español** · [Português](README-pt.md) · [Français](README-fr.md) · [Deutsch](README-de.md) · [Русский](README-ru.md)

</div>

<!-- automd:compat -->
> Compatibilidad: DSH `>=0.4.0-rc.1 <0.5.0-0` (compatible con modo PTC predeterminado en `0.4.1-alpha.1`) · Node `^24.22.3 || >=26.13.1` · `Apache-2.0` · Sin dependencias en tiempo de ejecución
<!-- /automd:compat -->

## Problema y enfoque

Conectar un agente a tareas programadas, vigilancia de archivos o webhooks sin salvaguardas puede provocar bucles de consumo descontrolado de tokens o exponer accidentalmente un puerto local a la red. `dsh-cronkit` (`perrylink-cron-triggers`) impone límites obligatorios de ejecuciones por hora, tokens por ejecución, coste diario y bloqueo anti-reentrada en cada disparador, operando en modo solo lectura y enlazado únicamente a `127.0.0.1` por defecto.

- **Tres fuentes locales**: Cron POSIX (semántica OR `dom`/`dow`, `dow=7` domingo, `minuteKey` local), `fs.watch` con debounce (aviso explícito si falta la ruta) y Webhook HMAC-SHA256 en `127.0.0.1` (verificación estricta de `routePath` 404 y límite de 1 MiB devolviendo 413).
- **Cortacircuitos de presupuesto y bloqueo anti-reentrada**: Exige `maxRunsPerHour`, `maxTokensPerRun` y `maxDailyCostUsd`; al superar cualquier umbral pausa el disparador y registra el motivo en un historial acotado (500 entradas), con persistencia JSON atómica opcional vía `stateFilePath`.
- **Anti-reproducción e importación de Routines (`0.2.0`)**: Los webhooks con marca temporal validan estrictamente `${timestamp}.${payload}` sin volver al `payload` simple; incluye `importExternalRoutines` y `buildWebhookVerificationTemplate`.

## Arquitectura y flujo de datos

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/dsh-cronkit-flow-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/dsh-cronkit-flow-light.svg">
  <img alt="Arquitectura de disparadores locales y cortacircuitos de presupuesto de dsh-cronkit" src="docs/assets/dsh-cronkit-flow-light.svg" width="100%">
</picture>

1. **Entrada de eventos**: Cron, `fs.watch` con debounce y el Webhook HMAC-SHA256 en `127.0.0.1` validan firma, ruta y tamaño de carga.
2. **Cortacircuitos y bloqueo**: Antes de ejecutar verifica cuota horaria, tokens, coste diario y bloqueo anti-reentrada; cualquier exceso pausa el disparador al instante.
3. **Solo lectura y persistencia**: Por defecto `readOnly: true` solo expone 2 herramientas de lectura; las mutaciones requieren modo escritura y `ctx.approval` Fail-Closed.

## Inicio rápido en 3 minutos

### 1. Instalar el plugin

```bash
dsh plugin --profile <name> add dsh-cronkit
```

### 2. Configuración mínima (`cordis.patch.yml`)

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

### 3. Verificar en sesión

Usa `trigger_list` para inspeccionar disparadores y cuotas activas, y `trigger_history` para revisar el registro de auditoría reciente (ambas herramientas de solo lectura están marcadas como `isConcurrencySafe`).

## Herramientas

| Herramienta | Visibilidad por defecto (`readOnly: true`) | Propósito |
| :--- | :--- | :--- |
| `trigger_list` | Visible por defecto | Lista los disparadores registrados y su estado de cuota |
| `trigger_history` | Visible por defecto | Consulta el historial de ejecuciones y auditoría (máx. 500) |
| `trigger_create` | Oculta (modo escritura + aprobación) | Crea un disparador Cron, `fs.watch` o Webhook local |
| `trigger_toggle` | Oculta (modo escritura + aprobación) | Activa o pausa un disparador específico |
| `trigger_run_now` | Oculta (modo escritura + aprobación) | Ejecuta manualmente un disparador dentro de sus límites |

## Configuración

Guía completa en [docs/configuration.md](docs/configuration.md):

| Clave | Valor por defecto | Descripción |
| :--- | :--- | :--- |
| `enabled` | `true` | Habilita el planificador de disparadores `dsh-cronkit` |
| `readOnly` | `true` | Interruptor de solo lectura (oculta herramientas de escritura y bloquea `tools/pre-execute`) |
| `webhookBindHost` | `127.0.0.1` | Host local del Webhook (solo loopback por defecto) |
| `stateFilePath` | `""` | Ruta opcional para persistencia JSON atómica de configuración y estado |
| `defaultMaxRunsPerHour` | `12` | Límite por defecto de ejecuciones por hora para nuevos disparadores |
| `defaultMaxTokensPerRun` | `16000` | Límite por defecto de tokens por ejecución |
| `defaultMaxDailyCostUsd` | `2.0` | Límite por defecto de coste diario en USD |

## Seguridad y validación local

- **Protección de solo lectura y loopback**: El Webhook enlaza solo a `127.0.0.1` con HMAC-SHA256 obligatorio; las escrituras están ocultas y bloqueadas en `tools/pre-execute`, exigiendo `ctx.approval` Fail-Closed al habilitarse.
- **Verificación local y ecosistema**: Ejecuta `pnpm run check` para typecheck, build, pruebas, puertas G1–G8 y sincronización de los 11 README. Familia de plugins en [docs/family.md](docs/family.md). Licencia [Apache-2.0](LICENSE).
