import { randomUUID } from 'node:crypto'
import {
  CronTriggerError,
  DEFAULT_CRON_TRIGGERS_CONFIG,
  type ApprovalGate,
  type CronTriggersConfig,
  type TriggerBudget,
  type TriggerDefinition,
  type TriggerKind,
  type TriggerRunRecord,
} from './contracts.js'
import {
  assertLoopbackBindHost,
  assertValidBudget,
  enforceTriggerWriteGate,
  verifyWebhookHmacSha256,
} from './guards.js'

export class CronTriggerEngine {
  readonly #config: CronTriggersConfig
  readonly #triggers = new Map<string, TriggerDefinition>()
  readonly #history: TriggerRunRecord[] = []
  readonly #inFlight = new Set<string>()
  readonly #hourlyTimestamps = new Map<string, number[]>()
  readonly #dailyCost = new Map<string, { day: string; usd: number }>()

  constructor(config: Partial<CronTriggersConfig> = {}) {
    this.#config = { ...DEFAULT_CRON_TRIGGERS_CONFIG, ...config }
    assertLoopbackBindHost(this.#config.webhookBindHost)
  }

  listTriggers(): TriggerDefinition[] {
    return [...this.#triggers.values()]
  }

  getHistory(triggerId?: string, limit = 50): TriggerRunRecord[] {
    const filtered = triggerId ? this.#history.filter((h) => h.triggerId === triggerId) : this.#history
    return filtered.slice(-limit)
  }

  async createTrigger(
    input: {
      name: string
      kind: TriggerKind
      scheduleOrPath: string
      prompt: string
      budget?: Partial<TriggerBudget>
    },
    approval?: ApprovalGate,
  ): Promise<TriggerDefinition> {
    const budget: TriggerBudget = {
      maxRunsPerHour: input.budget?.maxRunsPerHour ?? this.#config.defaultMaxRunsPerHour,
      maxTokensPerRun: input.budget?.maxTokensPerRun ?? this.#config.defaultMaxTokensPerRun,
      maxDailyCostUsd: input.budget?.maxDailyCostUsd ?? this.#config.defaultMaxDailyCostUsd,
    }
    assertValidBudget(budget)
    await enforceTriggerWriteGate({
      readOnly: this.#config.readOnly,
      action: 'trigger_create',
      summary: `Create ${input.kind} trigger "${input.name}" (${input.scheduleOrPath})`,
      details: { name: input.name, kind: input.kind, scheduleOrPath: input.scheduleOrPath, budget },
      approval,
    })

    const def: TriggerDefinition = {
      triggerId: `trg-${randomUUID().slice(0, 8)}`,
      name: input.name,
      kind: input.kind,
      enabled: true,
      scheduleOrPath: input.scheduleOrPath,
      prompt: input.prompt,
      budget,
      createdAt: new Date().toISOString(),
    }
    this.#triggers.set(def.triggerId, def)
    return def
  }

  async toggleTrigger(triggerId: string, enabled: boolean, approval?: ApprovalGate): Promise<TriggerDefinition> {
    const def = this.#requireTrigger(triggerId)
    await enforceTriggerWriteGate({
      readOnly: this.#config.readOnly,
      action: 'trigger_toggle',
      summary: `${enabled ? 'Enable' : 'Pause'} trigger "${def.name}"`,
      details: { triggerId, enabled },
      approval,
    })
    def.enabled = enabled
    if (enabled) def.pausedReason = undefined
    return { ...def }
  }

  async runNow(
    triggerId: string,
    telemetry: { estimatedTokens?: number; estimatedCostUsd?: number; webhookPayload?: string; webhookSig?: string; webhookSecret?: string } = {},
    approval?: ApprovalGate,
  ): Promise<TriggerRunRecord> {
    const def = this.#requireTrigger(triggerId)
    await enforceTriggerWriteGate({
      readOnly: this.#config.readOnly,
      action: 'trigger_run_now',
      summary: `Execute trigger "${def.name}" (${triggerId})`,
      details: { triggerId, kind: def.kind },
      approval,
    })

    if (def.kind === 'webhook-hmac') {
      const ok = verifyWebhookHmacSha256(
        telemetry.webhookPayload ?? '',
        telemetry.webhookSig ?? '',
        telemetry.webhookSecret ?? '',
      )
      if (!ok) {
        throw new CronTriggerError('E_TRIGGER_HMAC_INVALID', 'Webhook HMAC-SHA256 signature verification failed')
      }
    }

    if (this.#inFlight.has(triggerId)) {
      const rec: TriggerRunRecord = {
        runId: `run-${randomUUID().slice(0, 8)}`,
        triggerId,
        startedAt: new Date().toISOString(),
        status: 'blocked_reentrant',
        tokensUsed: 0,
        costUsd: 0,
        reason: 'Re-entrancy lock prevented overlapping execution',
      }
      this.#history.push(rec)
      return rec
    }

    const now = Date.now()
    const recent = (this.#hourlyTimestamps.get(triggerId) ?? []).filter((ts) => now - ts < 3600_000)
    const estTokens = telemetry.estimatedTokens ?? 500
    const estCost = telemetry.estimatedCostUsd ?? 0.05
    const today = new Date().toISOString().slice(0, 10)
    const dayBucket = this.#dailyCost.get(triggerId)
    const spentToday = dayBucket && dayBucket.day === today ? dayBucket.usd : 0

    if (
      recent.length >= def.budget.maxRunsPerHour ||
      estTokens > def.budget.maxTokensPerRun ||
      spentToday + estCost > def.budget.maxDailyCostUsd
    ) {
      def.enabled = false
      def.pausedReason = 'Auto-paused by budget circuit breaker'
      const rec: TriggerRunRecord = {
        runId: `run-${randomUUID().slice(0, 8)}`,
        triggerId,
        startedAt: new Date().toISOString(),
        status: 'blocked_budget',
        tokensUsed: 0,
        costUsd: 0,
        reason: def.pausedReason,
      }
      this.#history.push(rec)
      return rec
    }

    this.#inFlight.add(triggerId)
    try {
      recent.push(now)
      this.#hourlyTimestamps.set(triggerId, recent)
      this.#dailyCost.set(triggerId, { day: today, usd: spentToday + estCost })
      const rec: TriggerRunRecord = {
        runId: `run-${randomUUID().slice(0, 8)}`,
        triggerId,
        startedAt: new Date().toISOString(),
        status: 'ok',
        tokensUsed: estTokens,
        costUsd: estCost,
      }
      this.#history.push(rec)
      return rec
    } finally {
      this.#inFlight.delete(triggerId)
    }
  }

  #requireTrigger(triggerId: string): TriggerDefinition {
    const def = this.#triggers.get(triggerId)
    if (!def) throw new CronTriggerError('E_TRIGGER_NOT_FOUND', `Trigger not found: ${triggerId}`)
    return def
  }
}
