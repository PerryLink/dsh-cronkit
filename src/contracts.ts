export type TriggerKind = 'cron' | 'fs-watch' | 'webhook-hmac'

export interface TriggerBudget {
  maxRunsPerHour: number
  maxTokensPerRun: number
  maxDailyCostUsd: number
}

export interface TriggerDefinition {
  triggerId: string
  name: string
  kind: TriggerKind
  enabled: boolean
  pausedReason?: string
  scheduleOrPath: string
  prompt: string
  budget: TriggerBudget
  createdAt: string
}

export interface TriggerRunRecord {
  runId: string
  triggerId: string
  startedAt: string
  status: 'ok' | 'blocked_budget' | 'blocked_reentrant' | 'error'
  tokensUsed: number
  costUsd: number
  reason?: string
}

export interface ApprovalGate {
  request(params: {
    action: string
    summary: string
    details: Record<string, unknown>
  }): Promise<{ approved: boolean; reason?: string }>
}

export interface CronTriggersConfig {
  enabled: boolean
  readOnly: boolean
  webhookBindHost: '127.0.0.1' | '::1'
  defaultMaxRunsPerHour: number
  defaultMaxTokensPerRun: number
  defaultMaxDailyCostUsd: number
}

export const DEFAULT_CRON_TRIGGERS_CONFIG: CronTriggersConfig = {
  enabled: true,
  readOnly: true,
  webhookBindHost: '127.0.0.1',
  defaultMaxRunsPerHour: 12,
  defaultMaxTokensPerRun: 16000,
  defaultMaxDailyCostUsd: 2.0,
}

export class CronTriggerError extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(`${code}: ${message}`)
    this.name = 'CronTriggerError'
    this.code = code
  }
}
