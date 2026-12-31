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
  webhookUrl?: string
}

export interface TriggerRunRecord {
  runId: string
  triggerId: string
  startedAt: string
  finishedAt?: string
  status: 'ok' | 'blocked_budget' | 'blocked_reentrant' | 'error'
  tokensUsed: number
  costUsd: number
  reason?: string
}

export type DshApprovalDecision = 'allowed-once' | 'allowed-always' | 'rejected' | 'cancelled' | 'unavailable' | string

export interface LegacyApprovalDecision {
  approved: boolean
  reason?: string
}

export interface ApprovalRequestParams {
  // Legacy ApprovalGate fields
  action?: string
  summary?: string
  details?: Record<string, unknown>
  // DSH 0.4.1 ApprovalService fields
  agent?: unknown
  toolName?: string
  callId?: string
  reason?: string
  signal?: AbortSignal
}

export interface ApprovalGate {
  request(params: ApprovalRequestParams): Promise<LegacyApprovalDecision | DshApprovalDecision>
}

export interface CronTriggersConfig {
  enabled: boolean
  readOnly: boolean
  webhookBindHost: '127.0.0.1'
  webhookSecret?: string
  stateFilePath?: string
  replayWindowMs?: number
  debounceMs?: number
  defaultMaxRunsPerHour: number
  defaultMaxTokensPerRun: number
  defaultMaxDailyCostUsd: number
  routines?: unknown
}

export const DEFAULT_CRON_TRIGGERS_CONFIG: CronTriggersConfig = {
  enabled: true,
  readOnly: true,
  webhookBindHost: '127.0.0.1',
  replayWindowMs: 300_000,
  debounceMs: 150,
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
