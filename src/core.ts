import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, watch as fsWatch, writeFileSync, type FSWatcher } from 'node:fs'
import { createServer, type Server as HttpServer } from 'node:http'
import { dirname } from 'node:path'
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

function cloneTrigger(def: TriggerDefinition): TriggerDefinition {
  const out: TriggerDefinition = {
    triggerId: def.triggerId,
    name: def.name,
    kind: def.kind,
    enabled: def.enabled,
    scheduleOrPath: def.scheduleOrPath,
    prompt: def.prompt,
    budget: { ...def.budget },
    createdAt: def.createdAt,
  }
  if (def.pausedReason !== undefined) out.pausedReason = def.pausedReason
  if (def.webhookUrl !== undefined) out.webhookUrl = def.webhookUrl
  return out
}

function cloneRecord(rec: TriggerRunRecord): TriggerRunRecord {
  const out: TriggerRunRecord = {
    runId: rec.runId,
    triggerId: rec.triggerId,
    startedAt: rec.startedAt,
    status: rec.status,
    tokensUsed: rec.tokensUsed,
    costUsd: rec.costUsd,
  }
  if (rec.finishedAt !== undefined) out.finishedAt = rec.finishedAt
  if (rec.reason !== undefined) out.reason = rec.reason
  return out
}

function matchCronField(expr: string, value: number, min: number, max: number): boolean {
  const parts = expr.split(',')
  for (const rawPart of parts) {
    const part = rawPart.trim()
    if (!part) continue
    const [rangePart, stepPart] = part.split('/')
    const step = stepPart !== undefined ? Number(stepPart) : 1
    if (!Number.isInteger(step) || step <= 0) continue

    if (rangePart === '*') {
      if ((value - min) % step === 0) return true
      continue
    }
    if (rangePart.includes('-')) {
      const [sStr, eStr] = rangePart.split('-')
      const s = Number(sStr)
      const e = Number(eStr)
      if (Number.isInteger(s) && Number.isInteger(e) && value >= s && value <= e && (value - s) % step === 0) {
        return true
      }
      continue
    }
    const single = Number(rangePart)
    if (Number.isInteger(single) && single >= min && single <= max && value === single) {
      return true
    }
  }
  return false
}

export function matchesCronExpression(expr: string, date: Date): boolean {
  const fields = expr.trim().split(/\s+/)
  if (fields.length !== 5) return false
  const [minF, hourF, domF, monF, dowF] = fields
  if (
    !matchCronField(minF, date.getMinutes(), 0, 59) ||
    !matchCronField(hourF, date.getHours(), 0, 23) ||
    !matchCronField(monF, date.getMonth() + 1, 1, 12)
  ) {
    return false
  }
  const domWild = domF === '*'
  const dowWild = dowF === '*'
  const domMatch = matchCronField(domF, date.getDate(), 1, 31)
  const dow = date.getDay()
  const dowMatch = matchCronField(dowF, dow, 0, 7) || (dow === 0 && matchCronField(dowF, 7, 0, 7))
  if (!domWild && !dowWild) return domMatch || dowMatch
  return domMatch && dowMatch
}

export interface RunNowTelemetry {
  estimatedTokens?: number
  estimatedCostUsd?: number
  webhookPayload?: string
  webhookSig?: string
  webhookSecret?: string
  webhookTimestamp?: number | string
  webhookNonce?: string
  agent?: unknown
  callId?: string
  signal?: AbortSignal
  onExecute?: (def: TriggerDefinition) => Promise<void> | void
}

export class CronTriggerEngine {
  readonly #config: CronTriggersConfig
  readonly #triggers = new Map<string, TriggerDefinition>()
  readonly #history: TriggerRunRecord[] = []
  readonly #inFlight = new Set<string>()
  readonly #hourlyTimestamps = new Map<string, number[]>()
  readonly #dailyCost = new Map<string, { day: string; usd: number }>()
  readonly #seenNonces = new Set<string>()
  readonly #watchers = new Map<string, FSWatcher>()
  readonly #debounceTimers = new Map<string, ReturnType<typeof setTimeout>>()
  readonly #webhookServers = new Map<string, HttpServer>()
  readonly #webhookSecrets = new Map<string, string>()
  readonly #lastCronMinute = new Map<string, string>()
  #cronTimer?: ReturnType<typeof setInterval>
  #onTriggerFired?: (def: TriggerDefinition, rec: TriggerRunRecord) => Promise<void> | void

  constructor(
    config: Partial<CronTriggersConfig> = {},
    onTriggerFired?: (def: TriggerDefinition, rec: TriggerRunRecord) => Promise<void> | void,
  ) {
    this.#config = { ...DEFAULT_CRON_TRIGGERS_CONFIG, ...config }
    assertLoopbackBindHost(this.#config.webhookBindHost)
    this.#onTriggerFired = onTriggerFired
    this.#loadPersistedState()
  }

  #loadPersistedState(): void {
    const filePath = this.#config.stateFilePath
    if (!filePath || !existsSync(filePath)) return
    try {
      const raw = JSON.parse(readFileSync(filePath, 'utf8')) as { triggers?: TriggerDefinition[] }
      if (Array.isArray(raw?.triggers)) {
        for (const def of raw.triggers) {
          if (def && typeof def.triggerId === 'string' && typeof def.name === 'string') {
            this.#triggers.set(def.triggerId, cloneTrigger(def))
          }
        }
      }
    } catch {
      // Ignore corrupt persisted state rather than crashing plugin boot
    }
  }

  #persistState(): void {
    const filePath = this.#config.stateFilePath
    if (!filePath) return
    try {
      mkdirSync(dirname(filePath), { recursive: true })
      const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`
      const payload = JSON.stringify({ version: 1, triggers: this.listTriggers() }, null, 2)
      try {
        writeFileSync(tmp, `${payload}\n`, 'utf8')
        renameSync(tmp, filePath)
      } catch (err) {
        try { rmSync(tmp, { force: true }) } catch { /* ignore */ }
        throw err
      }
    } catch {
      // Best-effort persistence
    }
  }

  listTriggers(): TriggerDefinition[] {
    return [...this.#triggers.values()].map(cloneTrigger)
  }

  getHistory(triggerId?: string, limit = 50): TriggerRunRecord[] {
    if (!Number.isFinite(limit) || limit <= 0) return []
    const filtered = triggerId ? this.#history.filter((h) => h.triggerId === triggerId) : this.#history
    return filtered.slice(-Math.floor(limit)).map(cloneRecord)
  }

  #recordAudit(
    triggerId: string,
    status: TriggerRunRecord['status'],
    reason: string,
    tokensUsed = 0,
    costUsd = 0,
  ): TriggerRunRecord {
    const nowIso = new Date().toISOString()
    const rec: TriggerRunRecord = {
      runId: `run-${randomUUID().slice(0, 8)}`,
      triggerId,
      startedAt: nowIso,
      finishedAt: nowIso,
      status,
      tokensUsed,
      costUsd,
      reason,
    }
    if (this.#history.length >= 500) this.#history.shift()
    this.#history.push(rec)
    return cloneRecord(rec)
  }

  async createTrigger(
    input: {
      name: string
      kind: TriggerKind
      scheduleOrPath: string
      prompt: string
      budget?: Partial<TriggerBudget> & { maxDailyCost?: number }
      webhookSecret?: string
      agent?: unknown
      callId?: string
      signal?: AbortSignal
    },
    approval?: ApprovalGate,
  ): Promise<TriggerDefinition> {
    const budget: TriggerBudget = {
      maxRunsPerHour: input.budget?.maxRunsPerHour ?? this.#config.defaultMaxRunsPerHour,
      maxTokensPerRun: input.budget?.maxTokensPerRun ?? this.#config.defaultMaxTokensPerRun,
      maxDailyCostUsd:
        input.budget?.maxDailyCostUsd ?? input.budget?.maxDailyCost ?? this.#config.defaultMaxDailyCostUsd,
    }
    assertValidBudget(budget)
    try {
      await enforceTriggerWriteGate({
        readOnly: this.#config.readOnly,
        action: 'trigger_create',
        summary: `Create ${input.kind} trigger "${input.name}" (${input.scheduleOrPath})`,
        details: { name: input.name, kind: input.kind, scheduleOrPath: input.scheduleOrPath, budget },
        approval,
        agent: input.agent,
        callId: input.callId,
        signal: input.signal,
      })
    } catch (err) {
      this.#recordAudit(`pending:${input.name}`, 'error', err instanceof Error ? err.message : String(err))
      throw err
    }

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
    if (input.webhookSecret) {
      this.#webhookSecrets.set(def.triggerId, input.webhookSecret)
    }

    await this.#activateTriggerSource(def)
    this.#persistState()
    this.#recordAudit(def.triggerId, 'ok', `created:${def.kind}`)
    return cloneTrigger(def)
  }

  async toggleTrigger(
    triggerId: string,
    enabled: boolean,
    approval?: ApprovalGate,
    meta?: { agent?: unknown; callId?: string; signal?: AbortSignal },
  ): Promise<TriggerDefinition> {
    let def: TriggerDefinition
    try {
      def = this.#requireTrigger(triggerId)
    } catch (err) {
      this.#recordAudit(triggerId, 'error', err instanceof Error ? err.message : String(err))
      throw err
    }
    try {
      await enforceTriggerWriteGate({
        readOnly: this.#config.readOnly,
        action: 'trigger_toggle',
        summary: `${enabled ? 'Enable' : 'Pause'} trigger "${def.name}"`,
        details: { triggerId, enabled },
        approval,
        agent: meta?.agent,
        callId: meta?.callId,
        signal: meta?.signal,
      })
    } catch (err) {
      this.#recordAudit(triggerId, 'error', err instanceof Error ? err.message : String(err))
      throw err
    }
    def.enabled = enabled
    if (enabled) {
      delete def.pausedReason
      await this.#activateTriggerSource(def)
    } else {
      def.pausedReason = 'Paused by user'
      await this.#deactivateTriggerSource(triggerId)
    }
    this.#persistState()
    this.#recordAudit(triggerId, 'ok', `toggled:enabled=${enabled}`)
    return cloneTrigger(def)
  }

  async runNow(
    triggerId: string,
    telemetry: RunNowTelemetry = {},
    approval?: ApprovalGate,
    taskHandler?: (def: TriggerDefinition) => Promise<void> | void,
  ): Promise<TriggerRunRecord> {
    let def: TriggerDefinition
    try {
      def = this.#requireTrigger(triggerId)
    } catch (err) {
      this.#recordAudit(triggerId, 'error', err instanceof Error ? err.message : String(err))
      throw err
    }

    if (this.#inFlight.has(triggerId)) {
      return this.#recordAudit(triggerId, 'blocked_reentrant', 'Re-entrancy lock prevented overlapping execution')
    }

    this.#inFlight.add(triggerId)
    try {
      await enforceTriggerWriteGate({
        readOnly: this.#config.readOnly,
        action: 'trigger_run_now',
        summary: `Execute trigger "${def.name}" (${triggerId})`,
        details: { triggerId, kind: def.kind },
        approval,
        agent: telemetry.agent,
        callId: telemetry.callId,
        signal: telemetry.signal,
      })

      if (!def.enabled) {
        return this.#recordAudit(
          triggerId,
          'blocked_budget',
          def.pausedReason || 'Trigger is paused',
        )
      }

      if (def.kind === 'webhook-hmac') {
        const secret = telemetry.webhookSecret ?? this.#webhookSecrets.get(triggerId) ?? this.#config.webhookSecret ?? ''
        const ok = verifyWebhookHmacSha256(
          telemetry.webhookPayload ?? '',
          telemetry.webhookSig ?? '',
          secret,
          {
            timestamp: telemetry.webhookTimestamp,
            nonce: telemetry.webhookNonce,
            windowMs: this.#config.replayWindowMs,
            seenNonces: this.#seenNonces,
          },
        )
        if (!ok) {
          this.#recordAudit(triggerId, 'error', 'E_TRIGGER_HMAC_INVALID')
          throw new CronTriggerError('E_TRIGGER_HMAC_INVALID', 'Webhook HMAC-SHA256 signature or replay check failed')
        }
      }

      return await this.#executeBudgeted(def, telemetry, taskHandler)
    } catch (err) {
      if (err instanceof CronTriggerError && err.code !== 'E_TRIGGER_HMAC_INVALID') {
        this.#recordAudit(triggerId, 'error', err.message)
      }
      throw err
    } finally {
      this.#inFlight.delete(triggerId)
    }
  }

  async #executeBudgeted(
    def: TriggerDefinition,
    telemetry: RunNowTelemetry,
    taskHandler?: (def: TriggerDefinition) => Promise<void> | void,
  ): Promise<TriggerRunRecord> {
    if (!def.enabled) {
      return this.#recordAudit(def.triggerId, 'blocked_budget', def.pausedReason || 'Trigger is paused')
    }
    const now = Date.now()
    const recent = (this.#hourlyTimestamps.get(def.triggerId) ?? []).filter((ts) => now - ts < 3600_000)
    const estTokens = telemetry.estimatedTokens ?? 500
    const estCost = telemetry.estimatedCostUsd ?? 0.05
    const today = new Date().toISOString().slice(0, 10)
    const dayBucket = this.#dailyCost.get(def.triggerId)
    const spentToday = dayBucket && dayBucket.day === today ? dayBucket.usd : 0

    if (
      recent.length >= def.budget.maxRunsPerHour ||
      estTokens > def.budget.maxTokensPerRun ||
      spentToday + estCost > def.budget.maxDailyCostUsd
    ) {
      def.enabled = false
      def.pausedReason = 'Auto-paused by budget circuit breaker'
      await this.#deactivateTriggerSource(def.triggerId)
      return this.#recordAudit(def.triggerId, 'blocked_budget', def.pausedReason)
    }

    const startedAt = new Date().toISOString()
    recent.push(now)
    this.#hourlyTimestamps.set(def.triggerId, recent)
    this.#dailyCost.set(def.triggerId, { day: today, usd: spentToday + estCost })

    try {
      const executor = taskHandler ?? telemetry.onExecute
      if (executor) {
        await executor(cloneTrigger(def))
      }
      const rec: TriggerRunRecord = {
        runId: `run-${randomUUID().slice(0, 8)}`,
        triggerId: def.triggerId,
        startedAt,
        finishedAt: new Date().toISOString(),
        status: 'ok',
        tokensUsed: estTokens,
        costUsd: estCost,
        ...(!executor ? { reason: 'No task handler attached (dry execution)' } : {}),
      }
      if (this.#history.length >= 500) this.#history.shift()
      this.#history.push(rec)
      await this.#onTriggerFired?.(cloneTrigger(def), cloneRecord(rec))
      return cloneRecord(rec)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      const errRec: TriggerRunRecord = {
        runId: `run-${randomUUID().slice(0, 8)}`,
        triggerId: def.triggerId,
        startedAt,
        finishedAt: new Date().toISOString(),
        status: 'error',
        tokensUsed: estTokens,
        costUsd: estCost,
        reason: msg,
      }
      if (this.#history.length >= 500) this.#history.shift()
      this.#history.push(errRec)
      throw err
    }
  }

  async #fireFromBackgroundSource(triggerId: string): Promise<void> {
    const def = this.#triggers.get(triggerId)
    if (!def || !def.enabled) return
    if (this.#inFlight.has(triggerId)) {
      this.#recordAudit(triggerId, 'blocked_reentrant', 'Re-entrancy lock prevented overlapping execution')
      return
    }
    this.#inFlight.add(triggerId)
    try {
      await this.#executeBudgeted(def, {})
    } catch {
      // background error already recorded in history
    } finally {
      this.#inFlight.delete(triggerId)
    }
  }

  async #activateTriggerSource(def: TriggerDefinition): Promise<void> {
    if (!def.enabled) return
    if (def.kind === 'cron') {
      this.#ensureCronScheduler()
      return
    }
    if (def.kind === 'fs-watch') {
      if (this.#watchers.has(def.triggerId)) return
      if (!existsSync(def.scheduleOrPath)) {
        this.#recordAudit(def.triggerId, 'error', `E_FS_WATCH_PATH_MISSING: ${def.scheduleOrPath}`)
        return
      }
      const watcher = fsWatch(def.scheduleOrPath, { persistent: false }, () => {
        const prev = this.#debounceTimers.get(def.triggerId)
        if (prev) clearTimeout(prev)
        const timer = setTimeout(() => {
          this.#debounceTimers.delete(def.triggerId)
          void this.#fireFromBackgroundSource(def.triggerId)
        }, this.#config.debounceMs ?? 150)
        timer.unref?.()
        this.#debounceTimers.set(def.triggerId, timer)
      })
      watcher.on('error', () => {
        // ignore transient watcher errors
      })
      this.#watchers.set(def.triggerId, watcher)
      return
    }
    if (def.kind === 'webhook-hmac') {
      if (this.#webhookServers.has(def.triggerId)) return
      const host = assertLoopbackBindHost(this.#config.webhookBindHost)
      const requestedPort = /^\d+$/.test(def.scheduleOrPath.trim()) ? Number(def.scheduleOrPath.trim()) : 0
      const routePath = def.scheduleOrPath.startsWith('/') ? def.scheduleOrPath : '/webhook'
      const MAX_WEBHOOK_BYTES = 1024 * 1024
      const server = createServer((req, res) => {
        const reqPath = (req.url ?? '/').split('?')[0]
        if (reqPath !== routePath) {
          res.writeHead(404, { 'content-type': 'application/json' })
          res.end(JSON.stringify({ error: 'Not Found' }))
          return
        }
        if (req.method !== 'POST') {
          res.writeHead(405, { 'content-type': 'application/json' })
          res.end(JSON.stringify({ error: 'Method Not Allowed' }))
          return
        }
        const chunks: Buffer[] = []
        let totalBytes = 0
        let tooLarge = false
        req.on('data', (c: Buffer) => {
          if (tooLarge) return
          totalBytes += c.length
          if (totalBytes > MAX_WEBHOOK_BYTES) {
            tooLarge = true
            req.pause()
            res.writeHead(413, { 'content-type': 'application/json' })
            res.end(JSON.stringify({ error: 'Payload Too Large' }))
            return
          }
          chunks.push(c)
        })
        req.on('end', () => {
          if (tooLarge) return
          const payload = Buffer.concat(chunks).toString('utf8')
          const sig = String(req.headers['x-hub-signature-256'] ?? req.headers['x-signature-256'] ?? req.headers['x-dsh-signature-256'] ?? '')
          const tsHeader = req.headers['x-webhook-timestamp']
          const nonceHeader = req.headers['x-webhook-nonce']
          const secret = this.#webhookSecrets.get(def.triggerId) ?? this.#config.webhookSecret ?? ''
          const ok = verifyWebhookHmacSha256(payload, sig, secret, {
            timestamp: typeof tsHeader === 'string' ? tsHeader : undefined,
            nonce: typeof nonceHeader === 'string' ? nonceHeader : undefined,
            windowMs: this.#config.replayWindowMs,
            seenNonces: this.#seenNonces,
          })
          if (!ok) {
            this.#recordAudit(def.triggerId, 'error', 'E_TRIGGER_HMAC_INVALID')
            res.writeHead(401, { 'content-type': 'application/json' })
            res.end(JSON.stringify({ error: 'E_TRIGGER_HMAC_INVALID' }))
            return
          }
          void this.#fireFromBackgroundSource(def.triggerId).then(() => {
            const latest = this.#history[this.#history.length - 1]
            if (latest && latest.triggerId === def.triggerId && latest.status === 'blocked_budget') {
              res.writeHead(429, { 'content-type': 'application/json' })
              res.end(JSON.stringify({ ok: false, error: latest.reason, triggerId: def.triggerId }))
              return
            }
            res.writeHead(200, { 'content-type': 'application/json' })
            res.end(JSON.stringify({ ok: true, triggerId: def.triggerId }))
          }).catch(() => {
            if (!res.headersSent) {
              res.writeHead(500, { 'content-type': 'application/json' })
              res.end(JSON.stringify({ ok: false, error: 'Trigger execution failed' }))
            }
          })
        })
      })
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject)
        server.listen(requestedPort, host, () => {
          server.removeListener('error', reject)
          server.unref()
          resolve()
        })
      })
      const addr = server.address()
      if (addr && typeof addr === 'object') {
        def.webhookUrl = `http://${host}:${addr.port}${routePath}`
      }
      this.#webhookServers.set(def.triggerId, server)
    }
  }

  #ensureCronScheduler(): void {
    if (this.#cronTimer) return
    this.#cronTimer = setInterval(() => {
      const now = new Date()
      const minuteKey = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}-${now.getHours()}-${now.getMinutes()}`
      for (const def of this.#triggers.values()) {
        if (!def.enabled || def.kind !== 'cron') continue
        if (this.#lastCronMinute.get(def.triggerId) === minuteKey) continue
        if (matchesCronExpression(def.scheduleOrPath, now)) {
          this.#lastCronMinute.set(def.triggerId, minuteKey)
          void this.#fireFromBackgroundSource(def.triggerId)
        }
      }
    }, 1000)
    this.#cronTimer.unref?.()
  }

  async #deactivateTriggerSource(triggerId: string): Promise<void> {
    const debounce = this.#debounceTimers.get(triggerId)
    if (debounce) {
      clearTimeout(debounce)
      this.#debounceTimers.delete(triggerId)
    }
    const watcher = this.#watchers.get(triggerId)
    if (watcher) {
      try {
        watcher.close()
      } catch {
        // ignore
      }
      this.#watchers.delete(triggerId)
    }
    const server = this.#webhookServers.get(triggerId)
    if (server) {
      this.#webhookServers.delete(triggerId)
      await new Promise<void>((resolve) => {
        server.close(() => resolve())
      })
    }
  }

  async dispose(): Promise<void> {
    if (this.#cronTimer) {
      clearInterval(this.#cronTimer)
      this.#cronTimer = undefined
    }
    for (const timer of this.#debounceTimers.values()) clearTimeout(timer)
    this.#debounceTimers.clear()
    for (const watcher of this.#watchers.values()) {
      try {
        watcher.close()
      } catch {
        // ignore
      }
    }
    this.#watchers.clear()
    const servers = [...this.#webhookServers.values()]
    this.#webhookServers.clear()
    await Promise.all(
      servers.map(
        (srv) =>
          new Promise<void>((resolve) => {
            srv.close(() => resolve())
          }),
      ),
    )
  }

  #requireTrigger(triggerId: string): TriggerDefinition {
    const def = this.#triggers.get(triggerId)
    if (!def) throw new CronTriggerError('E_TRIGGER_NOT_FOUND', `Trigger not found: ${triggerId}`)
    return def
  }
}
