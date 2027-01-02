<div align="center">

# dsh-cronkit

**DeepSeek Harness용 로컬 이벤트 트리거: POSIX Cron, 디바운스 `fs.watch`, 루프백 `127.0.0.1` HMAC-SHA256 Webhook 및 필수 예산 서킷 브레이커**

현재 버전 `v0.2.2` · `DSH >=0.3.0-rc.4 <0.5.0-0` · `Node ^24.22.3 || >=26.13.1` · `Zero Runtime Deps` · `Apache-2.0`

[简体中文](README.md) · [English](README-en.md) · [繁體中文](README-zh-TW.md) · [日本語](README-ja.md) · **한국어** · [हिन्दी](README-hi.md) · [Español](README-es.md) · [Português](README-pt.md) · [Français](README-fr.md) · [Deutsch](README-de.md) · [Русский](README-ru.md)

</div>

<!-- automd:compat -->
> 호환성: DSH `>=0.4.0-rc.1 <0.5.0-0` (`0.4.1-alpha.1` PTC 기본 모드 호환) · Node `^24.22.3 || >=26.13.1` · `Apache-2.0` · 런타임 의존성 없음
<!-- /automd:compat -->

## 배경과 포지셔닝

에이전트를 크론 스케줄, 파일 감시 또는 로컬 Webhook에 연결할 때 가드레일이 없으면 무한 루프로 토큰 비용이 급증하거나 로컬 Webhook 포트가 외부에 노출될 수 있습니다. `dsh-cronkit`(`perrylink-cron-triggers`)은 모든 트리거에 시간당 실행 횟수, 회당 토큰, 일일 비용 상한 및 재진입 잠금을 강제하며 기본값은 읽기 전용과 `127.0.0.1` 전용 바인딩입니다.

- **3가지 로컬 트리거 소스**: POSIX Cron(`dom`/`dow` OR 의미론, `dow=7` 일요일, 로컬 타임존 `minuteKey`), 디바운스 `fs.watch`(누락 경로 경고), `127.0.0.1` HMAC-SHA256 Webhook(`routePath` 404 검증, 1 MiB 본문 제한 413).
- **필수 예산 서킷 브레이커 & 재진입 잠금**: `maxRunsPerHour`, `maxTokensPerRun`, `maxDailyCostUsd`를 강제하며 초과 시 자동 일시정지 후 최대 500건 감사 이력에 기록합니다. `stateFilePath` 원자적 JSON 영속화를 지원합니다.
- **재전송 방지 서명 검증 & 외부 Routines 가져오기(`0.2.0`)**: 타임스탬프 헤더가 있는 Webhook은 `${timestamp}.${payload}` HMAC을 엄격 검증하며 원시 `payload` 폴백을 차단합니다. `importExternalRoutines` 및 `buildWebhookVerificationTemplate` 포함.

## 아키텍처와 데이터 흐름

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/dsh-cronkit-flow-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/dsh-cronkit-flow-light.svg">
  <img alt="dsh-cronkit 로컬 이벤트 트리거 및 예산 서킷 브레이커 아키텍처" src="docs/assets/dsh-cronkit-flow-light.svg" width="100%">
</picture>

1. **이벤트 수신 계층**: Cron, 디바운스 디렉터리 감시, `127.0.0.1` HMAC-SHA256 Webhook이 서명·라우트·본문 제한을 검증합니다.
2. **서킷 브레이커 & 잠금 계층**: 실행 전 시간당 횟수, 회당 토큰, 일일 비용 상한 및 재진입 잠금을 확인하고 초과 시 즉시 일시정지합니다.
3. **읽기 전용 보호 & 영속화 계층**: 기본 `readOnly: true`에서 읽기 도구 2개만 노출하며 변경 작업은 쓰기 모드와 Fail-Closed `ctx.approval`이 필요합니다.

## 3분 빠른 시작

### 1. 플러그인 설치

```bash
dsh plugin --profile <name> add dsh-cronkit
```

### 2. 최소 설정 (`cordis.patch.yml`)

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

### 3. 세션에서 동작 확인

설치 후 `trigger_list`로 등록된 트리거와 예산 상태를 확인하고 `trigger_history`로 최근 실행 감사 로그를 조회할 수 있습니다(두 읽기 전용 도구 모두 `isConcurrencySafe` 표시).

## 도구 목록

| 도구 | 기본 노출(`readOnly: true`) | 용도 |
| :--- | :--- | :--- |
| `trigger_list` | 기본 노출 | 등록된 트리거와 현재 서킷 브레이커 상태 조회 |
| `trigger_history` | 기본 노출 | 실행 기록과 예산 차단 감사 로그 조회(최대 500건) |
| `trigger_create` | 숨김(쓰기 모드 + 승인) | Cron, `fs.watch` 또는 루프백 Webhook 트리거 생성 |
| `trigger_toggle` | 숨김(쓰기 모드 + 승인) | 지정 트리거 활성화 또는 일시정지 |
| `trigger_run_now` | 숨김(쓰기 모드 + 승인) | 예산 및 재진입 제약 내에서 트리거 1회 즉시 실행 |

## 설정

전체 설정 안내는 [docs/configuration.md](docs/configuration.md)를 참고하세요:

| 키 | 기본값 | 설명 |
| :--- | :--- | :--- |
| `enabled` | `true` | `dsh-cronkit` 트리거 스케줄러 활성화 여부 |
| `readOnly` | `true` | 읽기 전용 마스터 스위치(쓰기 도구 숨김 및 `tools/pre-execute` 우회 차단) |
| `webhookBindHost` | `127.0.0.1` | 로컬 Webhook 바인딩 호스트(기본값 루프백 전용) |
| `stateFilePath` | `""` | 트리거 설정과 상태를 원자적 JSON으로 영속화할 선택 경로 |
| `defaultMaxRunsPerHour` | `12` | 신규 트리거의 기본 시간당 최대 실행 횟수 |
| `defaultMaxTokensPerRun` | `16000` | 신규 트리거의 기본 회당 최대 토큰 수 |
| `defaultMaxDailyCostUsd` | `2.0` | 신규 트리거의 기본 일일 최대 비용(USD) |

## 보안 경계 및 개발 검증

- **3계층 읽기 전용 및 루프백 경계**: Webhook은 `127.0.0.1` 전용이며 HMAC-SHA256 검증을 강제합니다. 쓰기 도구는 기본 숨김 및 `tools/pre-execute` 차단 상태이며 쓰기 모드에서도 Fail-Closed `ctx.approval`을 거쳐야 합니다.
- **로컬 검증 및 생태계**: `pnpm run check`로 타입 검사, 빌드, 단위 테스트, G1–G8 정적 게이트, 11개 언어 README 동기화를 실행합니다. 전체 플러그인은 [docs/family.md](docs/family.md) 참고. [Apache-2.0](LICENSE) 라이선스.
