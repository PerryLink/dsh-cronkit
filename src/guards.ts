import { createHmac, timingSafeEqual } from 'node:crypto'
import { CronTriggerError, type ApprovalGate, type TriggerBudget } from './contracts.js'

export function assertLoopbackBindHost(host: string): '127.0.0.1' {
  const norm = host.trim().toLowerCase()
  if (norm !== '127.0.0.1') {
    throw new CronTriggerError('E_TRIGGER_NON_LOOPBACK', `Webhook listener must bind strictly to 127.0.0.1, got "${host}"`)
  }
  return '127.0.0.1'
}

export interface WebhookVerifyOptions {
  timestamp?: number | string
  nonce?: string
  nowMs?: number
  windowMs?: number
  seenNonces?: Set<string>
}

function parseTimestampMs(raw: unknown): number | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw < 1e12 ? raw * 1000 : raw
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim()
    if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
      const n = Number(trimmed)
      if (Number.isFinite(n)) return n < 1e12 ? n * 1000 : n
    }
    const parsed = Date.parse(trimmed)
    if (Number.isFinite(parsed)) return parsed
  }
  return undefined
}

export function verifyWebhookHmacSha256(
  payload: string,
  signatureHex: string,
  secret: string,
  options?: WebhookVerifyOptions,
): boolean {
  if (!secret || !signatureHex) return false

  // Check timestamp / nonce replay protection when provided in options or JSON payload
  let tsRaw: unknown = options?.timestamp
  let nonce: string | undefined = options?.nonce
  if (tsRaw === undefined || nonce === undefined) {
    try {
      const parsed = JSON.parse(payload)
      if (parsed && typeof parsed === 'object') {
        const obj = parsed as Record<string, unknown>
        if (tsRaw === undefined) tsRaw = obj.timestamp ?? obj.ts
        if (nonce === undefined && typeof obj.nonce === 'string') nonce = obj.nonce
      }
    } catch {
      // non-JSON payload
    }
  }

  if (tsRaw !== undefined) {
    const tsMs = parseTimestampMs(tsRaw)
    if (tsMs === undefined) return false
    const nowMs = options?.nowMs ?? Date.now()
    const windowMs = options?.windowMs ?? 300_000
    if (Math.abs(nowMs - tsMs) > windowMs) return false
  }

  const provided = signatureHex.replace(/^sha256=/i, '').trim()
  // When a timestamp header is present, bind the HMAC strictly to timestamp + payload
  // so attackers cannot strip/forge timestamps against a bare-payload signature.
  const candidates =
    options?.timestamp !== undefined ? [`${options.timestamp}.${payload}`] : [payload]

  let matched = false
  for (const input of candidates) {
    const expected = createHmac('sha256', secret).update(input, 'utf8').digest('hex')
    const a = Buffer.from(expected, 'utf8')
    const b = Buffer.from(provided, 'utf8')
    if (a.length === b.length && timingSafeEqual(a, b)) {
      matched = true
      break
    }
  }
  if (!matched) return false

  if (nonce && options?.seenNonces) {
    if (options.seenNonces.has(nonce)) return false
    options.seenNonces.add(nonce)
    if (options.seenNonces.size > 10_000) {
      const first = options.seenNonces.values().next().value
      if (first !== undefined) options.seenNonces.delete(first)
    }
  }

  return true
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

export function isApprovalGranted(decision: unknown): { approved: boolean; reason?: string } {
  if (typeof decision === 'string') {
    const norm = decision.trim().toLowerCase()
    if (norm === 'allowed-once' || norm === 'allowed-always' || norm === 'allow' || norm === 'approved') {
      return { approved: true }
    }
    return { approved: false, reason: `Approval decision: ${decision}` }
  }
  if (decision && typeof decision === 'object') {
    const obj = decision as { approved?: boolean; reason?: string; decision?: string }
    if (typeof obj.approved === 'boolean') {
      return { approved: obj.approved, reason: obj.reason }
    }
    if (typeof obj.decision === 'string') {
      return isApprovalGranted(obj.decision)
    }
  }
  return { approved: false, reason: 'Unrecognized approval decision' }
}

export async function enforceTriggerWriteGate(params: {
  readOnly: boolean
  action: 'trigger_create' | 'trigger_toggle' | 'trigger_run_now'
  summary: string
  details: Record<string, unknown>
  approval?: ApprovalGate
  agent?: unknown
  callId?: string
  signal?: AbortSignal
}): Promise<void> {
  if (params.readOnly) {
    throw new CronTriggerError('E_TRIGGER_READONLY_BLOCKED', `${params.action} is blocked in readOnly mode`)
  }
  if (!params.approval) {
    throw new CronTriggerError('E_TRIGGER_APPROVAL_REQUIRED', `Fail-closed: ctx.approval required for ${params.action}`)
  }
  const decision = await params.approval.request({
    agent: params.agent ?? { session: { id: 'dsh-cronkit' } },
    toolName: params.action,
    callId: params.callId ?? `trg-${Date.now()}`,
    reason: params.summary,
    signal: params.signal,
    action: params.action,
    summary: params.summary,
    details: params.details,
  })
  const verdict = isApprovalGranted(decision)
  if (!verdict.approved) {
    throw new CronTriggerError('E_TRIGGER_APPROVAL_REJECTED', verdict.reason || 'Trigger action rejected by approval gate')
  }
}

export function clampSummary(text: string, maxBytes = 8192): string {
  if (Buffer.byteLength(text, 'utf8') <= maxBytes) return text
  const suffix = '\n...[truncated to <=8 KB budget]'
  const limit = Math.max(0, maxBytes - Buffer.byteLength(suffix, 'utf8'))
  let out = ''
  let used = 0
  for (const ch of text) {
    const chBytes = Buffer.byteLength(ch, 'utf8')
    if (used + chBytes > limit) break
    out += ch
    used += chBytes
  }
  return out + suffix
}
