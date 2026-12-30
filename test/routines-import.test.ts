import test from 'node:test'
import assert from 'node:assert/strict'
import { buildWebhookVerificationTemplate, importExternalRoutines } from '../lib/index.js'

test('importExternalRoutines enforces circuit-breaker caps and disabled-by-default safety', () => {
  const imported = importExternalRoutines({
    routines: [
      { id: 'nightly-audit', name: 'Nightly Audit', cron: '0 2 * * *', prompt: 'Run audit', budget: { maxDailyCost: 999 } },
      { name: 'Invalid Missing Cron', prompt: 'No cron' },
    ],
  })
  assert.equal(imported.length, 1)
  assert.equal(imported[0]?.id, 'nightly-audit')
  assert.equal(imported[0]?.enabled, false)
  assert.equal(imported[0]?.budget.maxDailyCost, 50)
  assert.equal(imported[0]?.budget.maxRunsPerHour, 4)
})

test('buildWebhookVerificationTemplate rejects plaintext secrets and binds to loopback', () => {
  assert.throws(
    () => buildWebhookVerificationTemplate({ channel: 'github', secretRef: 'raw-secret-123' }),
    /plaintext secrets are rejected/
  )
  const tpl = buildWebhookVerificationTemplate({
    channel: 'GitHub',
    secretRef: '${credential:cronkit/github-webhook}',
  })
  assert.equal(tpl.channel, 'github')
  assert.equal(tpl.bindHost, '127.0.0.1')
  assert.equal(tpl.path, '/webhooks/github')
  assert.equal(tpl.algorithm, 'hmac-sha256')
})
