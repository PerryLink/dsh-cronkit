import test from 'node:test'
import assert from 'node:assert/strict'
import { apply } from '../lib/index.js'

test('trigger_list returns structured setupHint when empty and readOnly block includes actionable guidance', async () => {
  const registered: Array<{ name: string; execute: (args?: unknown) => Promise<Record<string, unknown>> }> = []
  let hook: ((exec: { name: string; arguments?: unknown }, next: () => Promise<{ kind: 'allow' }>) => unknown) | undefined
  await apply({
    get: () => undefined,
    tools: { register: (t: { name: string; execute: (args?: unknown) => Promise<Record<string, unknown>> }) => registered.push(t) },
    on: (ev: string, fn: (...args: any[]) => unknown) => { if (ev === 'tools/pre-execute') hook = fn as typeof hook },
  } as never)

  const listTool = registered.find((t) => t.name === 'trigger_list')
  assert.ok(listTool)
  const out = await listTool.execute({})
  assert.deepEqual(out.triggers, [])
  const hint = out.setupHint as { code?: string; nextAction?: string } | undefined
  assert.ok(hint && typeof hint === 'object')
  assert.match(hint.code ?? '', /^E_/)
  assert.ok(typeof hint.nextAction === 'string' && hint.nextAction.length > 0)

  await assert.rejects(
    async () => await hook?.({ name: 'trigger_create', arguments: {} }, async () => ({ kind: 'allow' as const })),
    /E_TRIGGER_PREEXEC_BLOCKED/,
  )
})
