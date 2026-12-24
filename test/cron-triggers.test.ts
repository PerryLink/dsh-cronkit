import test from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { CronTriggerEngine } from '../lib/core.js'
import { assertLoopbackBindHost, verifyWebhookHmacSha256 } from '../lib/guards.js'
import { apply } from '../lib/index.js'

const allow = { request: async () => ({ approved: true }) }

test('budget circuit breaker auto-pauses trigger when maxRunsPerHour or maxDailyCostUsd is exceeded', async () => {
  const engine = new CronTriggerEngine({ readOnly: false })
  const trg = await engine.createTrigger(
    { name: 'hourly-check', kind: 'cron', scheduleOrPath: '*/15 * * * *', prompt: 'Check status', budget: { maxRunsPerHour: 1, maxTokensPerRun: 2000, maxDailyCostUsd: 1.0 } },
    allow,
  )
  const r1 = await engine.runNow(trg.triggerId, { estimatedTokens: 400, estimatedCostUsd: 0.1 }, allow)
  assert.equal(r1.status, 'ok')

  const r2 = await engine.runNow(trg.triggerId, { estimatedTokens: 400, estimatedCostUsd: 0.1 }, allow)
  assert.equal(r2.status, 'blocked_budget')
  assert.equal(engine.listTriggers()[0]?.enabled, false)
})

test('HMAC-SHA256 webhook verification and loopback-only binding enforced', () => {
  assert.throws(() => assertLoopbackBindHost('0.0.0.0'), /E_TRIGGER_NON_LOOPBACK/)
  assert.equal(assertLoopbackBindHost('127.0.0.1'), '127.0.0.1')
  const sig = createHmac('sha256', 'k1').update('{"ev":"push"}').digest('hex')
  assert.equal(verifyWebhookHmacSha256('{"ev":"push"}', `sha256=${sig}`, 'k1'), true)
  assert.equal(verifyWebhookHmacSha256('{"ev":"push"}', 'deadbeef', 'k1'), false)
})

test('readOnly hides mutating trigger tools and blocks tools/pre-execute', async () => {
  const registered: Array<{ name: string }> = []
  let hook: ((exec: { name: string; arguments?: unknown }, next: () => Promise<{ kind: 'allow' }>) => unknown) | undefined
  await apply({
    get: () => undefined,
    tools: { register: (t: { name: string }) => registered.push(t) },
    on: (ev: string, fn: (...args: any[]) => unknown) => { if (ev === 'tools/pre-execute') hook = fn as typeof hook },
  } as never)
  assert.deepEqual(registered.map((t) => t.name), ['trigger_list', 'trigger_history'])
  await assert.rejects(async () => await hook?.({ name: 'trigger_create', arguments: {} }, async () => ({ kind: 'allow' as const })), /E_TRIGGER_PREEXEC_BLOCKED/)
})
