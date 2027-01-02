<div align="center">

# dsh-cronkit

**DeepSeek Harness 向けローカルイベントトリガー：POSIX Cron・デバウンス `fs.watch`・`127.0.0.1` 専用 HMAC-SHA256 Webhook（強制予算サーキットブレーカー＆再入ロック内蔵）**

現在バージョン `v0.2.1` · `DSH >=0.3.0-rc.4 <0.5.0-0` · `Node ^24.22.3 || >=26.13.1` · `Zero Runtime Deps` · `Apache-2.0`

[简体中文](README.md) · [English](README-en.md) · [繁體中文](README-zh-TW.md) · **日本語** · [한국어](README-ko.md) · [हिन्दी](README-hi.md) · [Español](README-es.md) · [Português](README-pt.md) · [Français](README-fr.md) · [Deutsch](README-de.md) · [Русский](README-ru.md)

</div>

<!-- automd:compat -->
> 互換性：DSH `>=0.4.0-rc.1 <0.5.0-0`（`0.4.1-alpha.1` PTC デフォルトモード対応） · Node `^24.22.3 || >=26.13.1` · `Apache-2.0` · ランタイム依存ゼロ
<!-- /automd:compat -->

## 課題と位置づけ

エージェントを定期実行・ファイル監視・Webhook に接続する際、制御を欠くと無限ループでトークン予算を消費したり、ローカル Webhook を外部へ誤公開するリスクがあります。`dsh-cronkit`（`perrylink-cron-triggers`）は全トリガーに時間あたり実行回数・1 回あたりトークン・日次コスト上限と再入ロックを強制適用し、既定で読み取り専用かつ `127.0.0.1` のみにバインドします。

- **3 種類のローカルトリガー**：POSIX 準拠 Cron（`dom`/`dow` OR 意味論、`dow=7` 日曜、ローカル時刻 `minuteKey`）、デバウンス付き `fs.watch`（パス欠損時は明示警告）、`127.0.0.1` HMAC-SHA256 Webhook（`routePath` 厳密照合 404・1 MiB 上限 413）。
- **強制予算サーキットブレーカー＆再入ロック**：`maxRunsPerHour`・`maxTokensPerRun`・`maxDailyCostUsd` を必須化し、上限到達で自動一時停止して最大 500 件の監査履歴へ記録。`stateFilePath` によるアトミック JSON 永続化にも対応。
- **リプレイ防止署名検証と外部 Routines 取込（`0.2.0`）**：タイムスタンプヘッダー付き Webhook は `${timestamp}.${payload}` HMAC を厳密検証し、生 `payload` へフォールバックしません。`importExternalRoutines` と `buildWebhookVerificationTemplate` を同梱。

## アーキテクチャとデータフロー

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/dsh-cronkit-flow-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/dsh-cronkit-flow-light.svg">
  <img alt="dsh-cronkit ローカルトリガーと予算サーキットブレーカー構成図" src="docs/assets/dsh-cronkit-flow-light.svg" width="100%">
</picture>

1. **イベント受信層**：Cron・デバウンス `fs.watch`・`127.0.0.1` HMAC-SHA256 Webhook が署名・ルート・ペイロードサイズを検証して取り込みます。
2. **サーキットブレーカー＆ロック層**：実行前に時間回数・トークン上限・日次費用・再入ロックを確認し、超過時は即座に一時停止して理由を記録します。
3. **読み取り専用保護＆永続化層**：既定 `readOnly: true` で読み取り 2 ツールのみ公開。変更操作は書き込みモード＋ Fail-Closed `ctx.approval` を要し、`stateFilePath` へアトミック保存します。

## 3 分クイックスタート

### 1. プラグインをインストール

```bash
dsh plugin --profile <name> add dsh-cronkit
```

### 2. 最小構成（`cordis.patch.yml`）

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

### 3. セッションで動作確認

導入後は `trigger_list` で登録済みトリガーと予算残量を確認し、`trigger_history` で直近の監査ログを参照できます（いずれも読み取り専用かつ `isConcurrencySafe` 対応）。

## ツール一覧

| ツール | 既定の可視性（`readOnly: true`） | 用途 |
| :--- | :--- | :--- |
| `trigger_list` | 既定で公開 | 登録済みトリガーと現在のサーキットブレーカー状態を表示 |
| `trigger_history` | 既定で公開 | 実行履歴と予算遮断の監査ログを表示（最大 500 件） |
| `trigger_create` | 非表示（書き込み＋承認） | Cron・`fs.watch`・ローカル Webhook トリガーを作成 |
| `trigger_toggle` | 非表示（書き込み＋承認） | 指定トリガーの有効化・一時停止を切替 |
| `trigger_run_now` | 非表示（書き込み＋承認） | 予算・再入制御内で指定トリガーを即時 1 回実行 |

## 設定

詳細な設定ガイドは [docs/configuration.md](docs/configuration.md) を参照してください：

| キー | 既定値 | 説明 |
| :--- | :--- | :--- |
| `enabled` | `true` | `dsh-cronkit` トリガースケジューラーを有効にする |
| `readOnly` | `true` | 読み取り専用スイッチ（書き込みツール非表示＋ `tools/pre-execute` 遮断） |
| `webhookBindHost` | `127.0.0.1` | ローカル Webhook バインド先（既定はループバック専用） |
| `stateFilePath` | `""` | トリガー設定と有効状態をアトミック JSON 永続化する任意パス |
| `defaultMaxRunsPerHour` | `12` | 新規トリガーの既定 1 時間あたり最大実行回数 |
| `defaultMaxTokensPerRun` | `16000` | 新規トリガーの既定 1 回あたり最大トークン数 |
| `defaultMaxDailyCostUsd` | `2.0` | 新規トリガーの既定日次コスト上限（USD） |

## セキュリティ境界と開発検証

- **3 層読み取り専用とループバック境界**：Webhook は `127.0.0.1` に限定し HMAC-SHA256 を必須化。書き込みツールは既定非表示かつ `tools/pre-execute` でバイパスを遮断し、有効化後も Fail-Closed `ctx.approval` を強制します。
- **ローカル検証とエコシステム**：`pnpm run check` で型検査・ビルド・単体テスト・G1–G8 静的ゲート・11 言語 README 同期を実行します。プラグイン一覧は [docs/family.md](docs/family.md) を参照。[Apache-2.0](LICENSE) ライセンスで公開されています。
