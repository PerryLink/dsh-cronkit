import { createHmac, timingSafeEqual } from 'node:crypto'
import { CronTriggerError, type ApprovalGate, type TriggerBudget } from './contracts.js'

export function assertLoopbackBindHost(host: string): '127.0.0.1' | '::1' {
  const norm = host.trim().toLowerCase()
  if (norm !== '127.0.0.1' && norm !== '::1') {
    throw new CronTriggerError('E_TRIGGER_NON_LOOPBACK', `Webhook listener must bind strictly to 127.0.0.1 or ::1, got "${host}"`)
  }
  return norm
}

export function verifyWebhookHmacSha256(payload: string, signatureHex: string, secret: string): boolean {
  const expected = createHmac('sha256', secret).update(payload, 'utf8').digest('hex')
  const a = Buffer.from(expected, 'utf8')
  const b = Buffer.from(signatureHex.replace(/^sha256=/i, '').trim(), 'utf8')
  if (a.length !== b.length) return false
  return timingSafeEqual(a, b)
}

export function assertValidBudget(budget: TriggerBudget): void {
  if (!Number.isFinite(budget.maxRunsPerHour) || budget.maxRunsPerHour <= 0 || budget.maxRunsPerHour > 360) {
    throw new CronTriggerError('E_TRIGGER_INVALID_BUDGET', 'maxRunsPerHour must be between 1 and 360')
  }
  if (!Number.isFinite(budget.maxTokensPerRun) || budget.maxTokensPerRun <= 0) {
    throw new CronTriggerError('E_TRIGGER_INVALID_BUDGET', 'maxTokensPerRun must be > 0')
  }
  if (!Number.isFinite(budget.maxDailyCostUsd) || budget.maxDailyCostUsd <= 0) {
    throw new CronTriggerError('E_TRIGGER_INVALID_BUDGET', 'maxDailyCostUsd must be > 0')
  }
}

export async function enforceTriggerWriteGate(params: {
  readOnly: boolean
  action: 'trigger_create' | 'trigger_toggle' | 'trigger_run_now'
  summary: string
  details: Record<string, unknown>
  approval?: ApprovalGate
}): Promise<void> {
  if (params.readOnly) {
    throw new CronTriggerError('E_TRIGGER_READONLY_BLOCKED', `${params.action} is blocked in readOnly mode`)
  }
  if (!params.approval) {
    throw new CronTriggerError('E_TRIGGER_APPROVAL_REQUIRED', `Fail-closed: ctx.approval required for ${params.action}`)
  }
  const decision = await params.approval.request({
    action: params.action,
    summary: params.summary,
    details: params.details,
  })
  if (!decision.approved) {
    throw new CronTriggerError('E_TRIGGER_APPROVAL_REJECTED', decision.reason || 'Trigger action rejected by approval gate')
  }
}

export function clampSummary(text: string, maxBytes = 8192): string {
  if (Buffer.byteLength(text, 'utf8') <= maxBytes) return text
  const suffix = '\n...[truncated to <=8 KB budget]'
  return Buffer.from(text, 'utf8').subarray(0, maxBytes - Buffer.byteLength(suffix, 'utf8')).toString('utf8') + suffix
}
