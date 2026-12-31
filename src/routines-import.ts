/**
 * External Routines importer & signed inbound webhook template builder for `dsh-cronkit`.
 * Imports scheduled routines (Claude Code Routines / GitHub Actions cron / generic JSON)
 * with mandatory budget circuit-breaker floors (`maxRunsPerHour`, `maxTokensPerRun`, `maxDailyCost`).
 */

const CREDENTIAL_REF_RE = /^\$\{credential:[A-Za-z0-9._:/-]+\}$/

export interface ImportedRoutineTrigger {
  readonly id: string
  readonly name: string
  readonly kind: 'cron'
  readonly cron: string
  readonly scheduleOrPath: string
  readonly prompt: string
  readonly enabled: boolean
  readonly budget: {
    readonly maxRunsPerHour: number
    readonly maxTokensPerRun: number
    readonly maxDailyCost: number
  }
}

export interface WebhookTemplateSpec {
  readonly channel: string
  readonly path: string
  readonly signatureHeader: string
  readonly algorithm: 'hmac-sha256'
  readonly secretRef: string
  readonly bindHost: '127.0.0.1'
}

/**
 * Imports an array (or `{ routines: [...] }` object) of external scheduled routines
 * into `dsh-cronkit` trigger definitions with mandatory circuit-breaker caps.
 */
export function importExternalRoutines(payload: unknown): readonly ImportedRoutineTrigger[] {
  const list = Array.isArray(payload)
    ? payload
    : payload && typeof payload === 'object' && Array.isArray((payload as Record<string, unknown>).routines)
      ? ((payload as Record<string, unknown>).routines as unknown[])
      : []

  const out: ImportedRoutineTrigger[] = []
  for (let i = 0; i < list.length; i += 1) {
    const item = list[i]
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    const cron = String(rec.cron ?? rec.schedule ?? rec.scheduleOrPath ?? '').trim()
    const prompt = String(rec.prompt ?? rec.task ?? '').trim()
    if (!cron || !prompt) continue

    const rawBudget = (rec.budget && typeof rec.budget === 'object' ? rec.budget : {}) as Record<string, unknown>
    const dailyCost = Math.min(50, Math.max(0.1, Number(rawBudget.maxDailyCostUsd ?? rawBudget.maxDailyCost) || 2.0))
    out.push({
      id: String(rec.id || `routine_${i + 1}`),
      name: String(rec.name || `Imported Routine ${i + 1}`),
      kind: 'cron',
      cron,
      scheduleOrPath: cron,
      prompt,
      enabled: rec.enabled === true,
      budget: {
        maxRunsPerHour: Math.min(60, Math.max(1, Number(rawBudget.maxRunsPerHour) || 4)),
        maxTokensPerRun: Math.min(200_000, Math.max(1000, Number(rawBudget.maxTokensPerRun) || 32_000)),
        maxDailyCost: dailyCost,
      },
    })
  }
  return out
}

/**
 * Builds a loopback-bound HMAC-SHA256 inbound webhook template rejecting plaintext secrets.
 */
export function buildWebhookVerificationTemplate(options: {
  readonly channel: string
  readonly secretRef: string
  readonly path?: string
}): WebhookTemplateSpec {
  if (!CREDENTIAL_REF_RE.test(options.secretRef)) {
    throw new Error('secretRef must use ${credential:REF} syntax (plaintext secrets are rejected)')
  }
  const cleanChannel = options.channel.toLowerCase().replace(/[^a-z0-9_-]+/g, '') || 'custom'
  return {
    channel: cleanChannel,
    path: options.path || `/webhooks/${cleanChannel}`,
    signatureHeader: 'x-dsh-signature-256',
    algorithm: 'hmac-sha256',
    secretRef: options.secretRef,
    bindHost: '127.0.0.1',
  }
}
