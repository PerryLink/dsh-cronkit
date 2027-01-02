<div align="center">

# dsh-cronkit

**Локальные триггеры событий для DeepSeek Harness: POSIX Cron, `fs.watch` с дебаунсом и локальный `127.0.0.1` HMAC-SHA256 Webhook с обязательным бюджетным предохранителем**

Текущая версия `v0.2.2` · `DSH >=0.3.0-rc.4 <0.5.0-0` · `Node ^24.22.3 || >=26.13.1` · `Zero Runtime Deps` · `Apache-2.0`

[简体中文](README.md) · [English](README-en.md) · [繁體中文](README-zh-TW.md) · [日本語](README-ja.md) · [한국어](README-ko.md) · [हिन्दी](README-hi.md) · [Español](README-es.md) · [Português](README-pt.md) · [Français](README-fr.md) · [Deutsch](README-de.md) · **Русский**

</div>

<!-- automd:compat -->
> Совместимость: DSH `>=0.4.0-rc.1 <0.5.0-0` (совместим с режимом PTC по умолчанию в `0.4.1-alpha.1`) · Node `^24.22.3 || >=26.13.1` · `Apache-2.0` · Без runtime-зависимостей
<!-- /automd:compat -->

## Проблема и назначение

Подключение агента к расписаниям, отслеживанию файлов или вебхукам без ограничений грозит неконтролируемым расходом токенов в цикле или случайным открытием локального порта в сеть. `dsh-cronkit` (`perrylink-cron-triggers`) привязывает к каждому триггеру обязательные лимиты запусков в час, токенов за запуск, дневных расходов и блокировку повторного входа, работая по умолчанию в режиме только чтения и только на `127.0.0.1`.

- **Три локальных источника**: POSIX Cron (OR-семантика `dom`/`dow`, `dow=7` воскресенье, локальный `minuteKey`), `fs.watch` с дебаунсом (явное предупреждение при отсутствии пути) и `127.0.0.1` HMAC-SHA256 Webhook (строгая проверка `routePath` 404 и лимит 1 МиБ с ответом 413).
- **Бюджетный предохранитель и блокировка повторного входа**: Требует `maxRunsPerHour`, `maxTokensPerRun` и `maxDailyCostUsd`; при превышении автоматически приостанавливает триггер и пишет в ограниченный журнал (500 записей), поддерживая атомарную JSON-персистентность через `stateFilePath`.
- **Защита от повторов и импорт Routines (`0.2.0`)**: Вебхуки с заголовком времени строго проверяют `${timestamp}.${payload}` без отката к сырому `payload`; включены `importExternalRoutines` и `buildWebhookVerificationTemplate`.

## Архитектура и поток данных

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/dsh-cronkit-flow-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/dsh-cronkit-flow-light.svg">
  <img alt="Архитектура локальных триггеров и бюджетного предохранителя dsh-cronkit" src="docs/assets/dsh-cronkit-flow-light.svg" width="100%">
</picture>

1. **Приём событий**: Cron, `fs.watch` с дебаунсом и `127.0.0.1` HMAC-SHA256 Webhook проверяют подпись, маршрут и размер тела запроса.
2. **Предохранитель и блокировка**: Перед запуском проверяются часовой лимит, токены, дневной бюджет и блокировка повторного входа; при нарушении триггер сразу ставится на паузу.
3. **Режим чтения и хранение**: По умолчанию `readOnly: true` открывает лишь 2 инструмента чтения; изменения требуют режима записи и Fail-Closed `ctx.approval`.

## Быстрый старт за 3 минуты

### 1. Установите плагин

```bash
dsh plugin --profile <name> add dsh-cronkit
```

### 2. Минимальная конфигурация (`cordis.patch.yml`)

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

### 3. Проверка в сессии

Вызовите `trigger_list` для просмотра триггеров и квот, а `trigger_history` — для проверки журнала аудита (оба инструмента чтения помечены `isConcurrencySafe`).

## Инструменты

| Инструмент | Видимость по умолчанию (`readOnly: true`) | Назначение |
| :--- | :--- | :--- |
| `trigger_list` | Виден по умолчанию | Список зарегистрированных триггеров и их квот |
| `trigger_history` | Виден по умолчанию | Журнал выполнений и срабатываний предохранителя (до 500 записей) |
| `trigger_create` | Скрыт (режим записи + одобрение) | Создание триггера Cron, `fs.watch` или локального Webhook |
| `trigger_toggle` | Скрыт (режим записи + одобрение) | Включение или пауза указанного триггера |
| `trigger_run_now` | Скрыт (режим записи + одобрение) | Однократный ручной запуск в рамках бюджета и блокировки |

## Конфигурация

Полная справка приведена в [docs/configuration.md](docs/configuration.md):

| Ключ | По умолчанию | Описание |
| :--- | :--- | :--- |
| `enabled` | `true` | Включить планировщик триггеров `dsh-cronkit` |
| `readOnly` | `true` | Режим только чтения (скрывает запись и блокирует обход в `tools/pre-execute`) |
| `webhookBindHost` | `127.0.0.1` | Локальный адрес прослушивания Webhook (по умолчанию loopback) |
| `stateFilePath` | `""` | Опциональный путь для атомарной JSON-персистентности состояния |
| `defaultMaxRunsPerHour` | `12` | Лимит запусков в час по умолчанию для новых триггеров |
| `defaultMaxTokensPerRun` | `16000` | Лимит токенов за запуск по умолчанию |
| `defaultMaxDailyCostUsd` | `2.0` | Дневной лимит стоимости по умолчанию (USD) |

## Границы безопасности и проверка

- **Трёхслойный режим чтения и loopback**: Webhook привязан к `127.0.0.1` с обязательной подписью HMAC-SHA256; инструменты записи скрыты, блокируются в `tools/pre-execute` и требуют Fail-Closed `ctx.approval`.
- **Локальная проверка и экосистема**: Выполните `pnpm run check` для typecheck, сборки, тестов, проверок G1–G8 и синхронизации 11 README. Семейство плагинов — [docs/family.md](docs/family.md). Лицензия [Apache-2.0](LICENSE).
