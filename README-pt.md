<div align="center">

# dsh-cronkit

**Gatilhos locais de eventos para DeepSeek Harness: Cron POSIX, `fs.watch` com debounce e Webhook HMAC-SHA256 em `127.0.0.1` com disjuntor de orçamento obrigatório**

Versão atual `v0.2.1` · `DSH >=0.3.0-rc.4 <0.5.0-0` · `Node ^24.22.3 || >=26.13.1` · `Zero Runtime Deps` · `Apache-2.0`

[简体中文](README.md) · [English](README-en.md) · [繁體中文](README-zh-TW.md) · [日本語](README-ja.md) · [한국어](README-ko.md) · [हिन्दी](README-hi.md) · [Español](README-es.md) · **Português** · [Français](README-fr.md) · [Deutsch](README-de.md) · [Русский](README-ru.md)

</div>

<!-- automd:compat -->
> Compatibilidade: DSH `>=0.4.0-rc.1 <0.5.0-0` (compatível com o modo padrão PTC em `0.4.1-alpha.1`) · Node `^24.22.3 || >=26.13.1` · `Apache-2.0` · Zero dependências de execução
<!-- /automd:compat -->

## Problema e posicionamento

Conectar um agente a tarefas Cron, monitoramento de arquivos ou webhooks sem travas pode causar loops de gasto infinito de tokens ou expor uma porta local à rede. O `dsh-cronkit` (`perrylink-cron-triggers`) vincula limites obrigatórios de execuções por hora, tokens por execução, custo diário e trava anti-reentrada a cada gatilho, rodando por padrão em modo somente leitura e ligado apenas a `127.0.0.1`.

- **Três fontes locais**: Cron POSIX (semântica OR `dom`/`dow`, `dow=7` domingo, `minuteKey` local), `fs.watch` com debounce (aviso explícito para caminho ausente) e Webhook HMAC-SHA256 em `127.0.0.1` (`routePath` estrito 404, limite de 1 MiB retornando 413).
- **Disjuntor de orçamento e trava anti-reentrada**: Exige `maxRunsPerHour`, `maxTokensPerRun` e `maxDailyCostUsd`; ao atingir qualquer limite, pausa o gatilho e registra no histórico limitado (500 entradas), com persistência JSON atômica opcional via `stateFilePath`.
- **Verificação anti-replay e importação de Routines (`0.2.0`)**: Webhooks com cabeçalho de timestamp validam estritamente `${timestamp}.${payload}` sem fallback para `payload` bruto; inclui `importExternalRoutines` e `buildWebhookVerificationTemplate`.

## Arquitetura e fluxo de dados

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/dsh-cronkit-flow-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/dsh-cronkit-flow-light.svg">
  <img alt="Arquitetura de gatilhos locais e disjuntor de orçamento do dsh-cronkit" src="docs/assets/dsh-cronkit-flow-light.svg" width="100%">
</picture>

1. **Entrada de eventos**: Cron, `fs.watch` com debounce e Webhook HMAC-SHA256 em `127.0.0.1` validam assinatura, rota e limite de payload.
2. **Disjuntor e trava**: Antes da execução verifica cota horária, tokens, custo diário e trava anti-reentrada; excessos pausam o gatilho imediatamente.
3. **Somente leitura e persistência**: Com `readOnly: true` padrão, expõe apenas 2 ferramentas de leitura; mutações exigem modo escrita e `ctx.approval` Fail-Closed.

## Início rápido em 3 minutos

### 1. Instalar o plugin

```bash
dsh plugin --profile <name> add dsh-cronkit
```

### 2. Configuração mínima (`cordis.patch.yml`)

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

### 3. Verificar na sessão

Use `trigger_list` para inspecionar gatilhos e cotas ativas e `trigger_history` para consultar o log de auditoria recente (ambas as ferramentas somente leitura são marcadas como `isConcurrencySafe`).

## Ferramentas

| Ferramenta | Visibilidade padrão (`readOnly: true`) | Finalidade |
| :--- | :--- | :--- |
| `trigger_list` | Visível por padrão | Lista gatilhos registrados e estado atual das cotas |
| `trigger_history` | Visível por padrão | Consulta histórico de execuções e auditoria (máx. 500) |
| `trigger_create` | Oculta (modo escrita + aprovação) | Cria um gatilho Cron, `fs.watch` ou Webhook local |
| `trigger_toggle` | Oculta (modo escrita + aprovação) | Ativa ou pausa um gatilho específico |
| `trigger_run_now` | Oculta (modo escrita + aprovação) | Executa manualmente um gatilho dentro dos limites |

## Configuração

Referência completa em [docs/configuration.md](docs/configuration.md):

| Chave | Padrão | Descrição |
| :--- | :--- | :--- |
| `enabled` | `true` | Ativa o agendador de gatilhos `dsh-cronkit` |
| `readOnly` | `true` | Chave de somente leitura (oculta ferramentas de escrita e bloqueia `tools/pre-execute`) |
| `webhookBindHost` | `127.0.0.1` | Host local do Webhook (loopback por padrão) |
| `stateFilePath` | `""` | Caminho opcional para persistência JSON atômica de configuração e estado |
| `defaultMaxRunsPerHour` | `12` | Limite padrão de execuções por hora para novos gatilhos |
| `defaultMaxTokensPerRun` | `16000` | Limite padrão de tokens por execução |
| `defaultMaxDailyCostUsd` | `2.0` | Limite padrão de custo diário em USD |

## Segurança e validação local

- **Somente leitura em 3 camadas e loopback**: Webhook restrito a `127.0.0.1` com HMAC-SHA256 obrigatório; gravações ficam ocultas e bloqueadas em `tools/pre-execute`, exigindo `ctx.approval` Fail-Closed quando habilitadas.
- **Verificação local e ecossistema**: Execute `pnpm run check` para typecheck, build, testes, portões G1–G8 e sincronização dos 11 READMEs. Veja [docs/family.md](docs/family.md). Licenciado sob [Apache-2.0](LICENSE).
