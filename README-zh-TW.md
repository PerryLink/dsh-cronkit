<div align="center">

# dsh-cronkit

**面向 DeepSeek Harness 的本地事件觸發器：Cron 定時、防抖 `fs.watch` 與本機 `127.0.0.1` HMAC-SHA256 Webhook，內建強制預算熔斷與防重入鎖**

目前版本 `v0.2.1` · `DSH >=0.3.0-rc.4 <0.5.0-0` · `Node ^24.22.3 || >=26.13.1` · `Zero Runtime Deps` · `Apache-2.0`

[简体中文](README.md) · [English](README-en.md) · **繁體中文** · [日本語](README-ja.md) · [한국어](README-ko.md) · [हिन्दी](README-hi.md) · [Español](README-es.md) · [Português](README-pt.md) · [Français](README-fr.md) · [Deutsch](README-de.md) · [Русский](README-ru.md)

</div>

<!-- automd:compat -->
> 相容性：DSH `>=0.4.0-rc.1 <0.5.0-0`（相容 `0.4.1-alpha.1` PTC 預設模式） · Node `^24.22.3 || >=26.13.1` · `Apache-2.0` · 零執行期依賴
<!-- /automd:compat -->

## 痛點與定位

讓 Agent 回應定時任務、本地檔案變更或本機 Webhook 時，最常見的風險是觸發器失控循環耗盡 Token 額度，或誤將 Webhook 埠暴露至公網。`dsh-cronkit`（`perrylink-cron-triggers`）為每條觸發器強制綁定每小時次數、單次 Token 與每日費用上限及防重入鎖，預設採唯讀模式並僅監聽 `127.0.0.1`。

- **三類本地觸發源**：支援符合 POSIX 語意的 Cron（`dom`/`dow` OR 語意、`dow=7` 為週日、本地時區 `minuteKey`）、防抖 `fs.watch`（缺失路徑顯式告警）及 `127.0.0.1` HMAC-SHA256 驗簽 Webhook（嚴格校對 `routePath` 回傳 404、1 MiB 請求體上限回傳 413）。
- **強制預算熔斷與防重入鎖**：必須設定 `maxRunsPerHour`、`maxTokensPerRun` 與 `maxDailyCostUsd`，觸及任一上限即自動暫停並寫入有界審計歷史（上限 500 筆）；支援 `stateFilePath` 原子 JSON 持久化。
- **防重放驗簽與外部 Routines 匯入（`0.2.0`）**：攜帶時間戳標頭的 Webhook 嚴格校驗 `${timestamp}.${payload}` HMAC，不再回退裸 `payload`；內建 `importExternalRoutines` 與 `buildWebhookVerificationTemplate`。

## 架構與資料流

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/dsh-cronkit-flow-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/dsh-cronkit-flow-light.svg">
  <img alt="dsh-cronkit 本地事件觸發與預算熔斷架構圖" src="docs/assets/dsh-cronkit-flow-light.svg" width="100%">
</picture>

1. **事件接入層**：Cron 排程器、防抖目錄監聽器與 `127.0.0.1` HMAC-SHA256 Webhook 接收事件並完成簽章、路由與請求體上限校驗。
2. **熔斷與並發控制層**：執行前核對小時頻次、單次 Token、每日費用預算與防重入鎖，超限立即暫停並記錄原因。
3. **唯讀保護與持久化層**：預設 `readOnly: true` 僅暴露 2 個唯讀工具；開啟寫模式後變更須經 Fail-Closed `ctx.approval`，狀態透過 `stateFilePath` 原子寫入並維護 500 筆有界審計紀錄。

## 3 分鐘上手

### 1. 安裝外掛

```bash
dsh plugin --profile <name> add dsh-cronkit
```

### 2. 最小設定（`cordis.patch.yml`）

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

### 3. 在對話中驗證

安裝後可直接呼叫 `trigger_list` 查看觸發器與熔斷配額狀態，並以 `trigger_history` 檢視近期執行審計（兩項唯讀工具皆標註 `isConcurrencySafe`）。

## 工具清單

| 工具 | 預設可見性（`readOnly: true`） | 用途 |
| :--- | :--- | :--- |
| `trigger_list` | 預設暴露 | 列出已註冊觸發器及目前熔斷配額狀態 |
| `trigger_history` | 預設暴露 | 檢視觸發執行紀錄與熔斷審計日誌（上限 500 筆） |
| `trigger_create` | 隱藏（寫模式 + 審批） | 建立 Cron、`fs.watch` 或本機 Webhook 觸發器 |
| `trigger_toggle` | 隱藏（寫模式 + 審批） | 啟用或暫停指定觸發器 |
| `trigger_run_now` | 隱藏（寫模式 + 審批） | 在預算與防重入約束內立即執行一次觸發器 |

## 設定

完整設定說明與範例見 [docs/configuration.md](docs/configuration.md)：

| 設定鍵 | 預設值 | 說明 |
| :--- | :--- | :--- |
| `enabled` | `true` | 是否啟用 `dsh-cronkit` 觸發器排程器 |
| `readOnly` | `true` | 唯讀模式總開關；為 `true` 時隱藏寫工具並於 `tools/pre-execute` 攔截繞過 |
| `webhookBindHost` | `127.0.0.1` | 本機 Webhook 監聽位址（預設僅限本機迴圈） |
| `stateFilePath` | `""` | 可選路徑，開啟觸發器設定與啟停狀態的原子 JSON 持久化 |
| `defaultMaxRunsPerHour` | `12` | 新建觸發器預設每小時最大觸發次數 |
| `defaultMaxTokensPerRun` | `16000` | 新建觸發器預設單次執行最大 Token 上限 |
| `defaultMaxDailyCostUsd` | `2.0` | 新建觸發器預設每日最大費用上限（美元） |

## 安全邊界與開發驗證

- **三層唯讀與迴圈邊界**：Webhook 嚴格綁定 `127.0.0.1` 並強制驗證 HMAC-SHA256；預設隱藏寫工具並於 `tools/pre-execute` 攔截繞過，開啟寫模式後變更須經 Fail-Closed `ctx.approval`；排程僅在 DSH 宿主行程運作期間觸發。
- **本地驗證與生態**：執行 `pnpm run check` 完成型別檢查、建置、單元測試、G1–G8 門禁與 11 語 README 同步校驗。外掛家族見 [docs/family.md](docs/family.md)，基於 [Apache-2.0](LICENSE) 授權開源。
