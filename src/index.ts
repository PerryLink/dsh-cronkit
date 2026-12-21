import { defineTool as baseDefineTool, type InferArgs, type ParameterSchemaSpec, type ToolDefinition, type ValueSchemaSpec } from '@deepseek-ai/dsh-tools'
import type { Context } from '@deepseek-ai/cordis'
import {
  CronTriggerError,
  DEFAULT_CRON_TRIGGERS_CONFIG,
  type ApprovalGate,
  type CronTriggersConfig,
  type TriggerKind,
} from './contracts.js'
import { CronTriggerEngine } from './core.js'
import { clampSummary } from './guards.js'

export * from './contracts.js'
export * from './core.js'
export * from './guards.js'

type TextBlock = { type: 'text'; text: string }

function defineTool<S extends ParameterSchemaSpec, R>(options: {
  name: string
  description: string
  parameters: S
  output: { schema: ValueSchemaSpec; render: (args: InferArgs<S>, value: any) => TextBlock[] }
  execute: (args: InferArgs<S>, exec?: any) => Promise<R>
}): ToolDefinition {
  return baseDefineTool(options as never)
}

export const name = 'dsh-cronkit'
export const inject = {
  required: ['tools'] as const,
  optional: ['approval'] as const,
}

export interface CronTriggersContext extends Context {
  approval?: ApprovalGate
}

const WRITE_TOOLS = new Set(['trigger_create', 'trigger_toggle', 'trigger_run_now'])
const text = (v: string) => [{ type: 'text' as const, text: clampSummary(v) }]

export function createTools(engine: CronTriggerEngine, config: CronTriggersConfig, approval?: ApprovalGate) {
  const triggerList = defineTool({
    name: 'trigger_list',
    description: 'List configured Cron, fs.watch, and loopback HMAC webhook triggers with budget caps.',
    parameters: {},
    output: { schema: { type: 'object', additionalProperties: true }, render: (_a, v: { triggers: unknown[] }) => text(`${v.triggers.length} trigger(s).`) },
    async execute() { return { triggers: engine.listTriggers() } },
  })
  const triggerCreate = defineTool({
    name: 'trigger_create',
    description: 'Create a budgeted event trigger (requires readOnly=false and ctx.approval).',
    parameters: {
      name: { type: 'string', required: true },
      kind: { type: 'string', required: true },
      scheduleOrPath: { type: 'string', required: true },
      prompt: { type: 'string', required: true },
      maxRunsPerHour: { type: 'number' },
      maxTokensPerRun: { type: 'number' },
      maxDailyCostUsd: { type: 'number' },
    },
    output: { schema: { type: 'object', additionalProperties: true }, render: (_a, v: { triggerId: string }) => text(`Created trigger ${v.triggerId}`) },
    async execute(args) {
      return engine.createTrigger(
        {
          name: args.name,
          kind: args.kind as TriggerKind,
          scheduleOrPath: args.scheduleOrPath,
          prompt: args.prompt,
          budget: { maxRunsPerHour: args.maxRunsPerHour, maxTokensPerRun: args.maxTokensPerRun, maxDailyCostUsd: args.maxDailyCostUsd },
        },
        approval,
      )
    },
  })
  const triggerToggle = defineTool({
    name: 'trigger_toggle',
    description: 'Enable or pause an existing trigger (requires readOnly=false and ctx.approval).',
    parameters: { triggerId: { type: 'string', required: true }, enabled: { type: 'boolean', required: true } },
    output: { schema: { type: 'object', additionalProperties: true }, render: (_a, v: { triggerId: string; enabled: boolean }) => text(`Trigger ${v.triggerId} enabled=${v.enabled}`) },
    async execute(args) { return engine.toggleTrigger(args.triggerId, args.enabled, approval) },
  })
  const triggerRunNow = defineTool({
    name: 'trigger_run_now',
    description: 'Run a trigger immediately subject to budget circuit breaker and re-entrancy lock.',
    parameters: { triggerId: { type: 'string', required: true } },
    output: { schema: { type: 'object', additionalProperties: true }, render: (_a, v: { runId: string; status: string }) => text(`Run ${v.runId} status=${v.status}`) },
    async execute(args) { return engine.runNow(args.triggerId, {}, approval) },
  })
  const triggerHistory = defineTool({
    name: 'trigger_history',
    description: 'Read trigger execution and circuit-breaker audit history.',
    parameters: { triggerId: { type: 'string' }, limit: { type: 'number' } },
    output: { schema: { type: 'object', additionalProperties: true }, render: (_a, v: { records: unknown[] }) => text(`${v.records.length} run record(s).`) },
    async execute(args) { return { records: engine.getHistory(args.triggerId, args.limit) } },
  })

  return config.readOnly
    ? [triggerList, triggerHistory]
    : [triggerList, triggerCreate, triggerToggle, triggerRunNow, triggerHistory]
}

export async function apply(ctx: CronTriggersContext, rawConfig: Partial<CronTriggersConfig> = {}): Promise<CronTriggerEngine> {
  const config: CronTriggersConfig = { ...DEFAULT_CRON_TRIGGERS_CONFIG, ...rawConfig }
  const engine = new CronTriggerEngine(config)
  if (!config.enabled) return engine

  ctx.on?.('tools/pre-execute', async (exec, next) => {
    if (exec.name && WRITE_TOOLS.has(exec.name) && config.readOnly) {
      throw new CronTriggerError('E_TRIGGER_PREEXEC_BLOCKED', `tools/pre-execute blocked ${exec.name} in readOnly mode`)
    }
    return next()
  })

  const registerAll = () => {
    for (const tool of createTools(engine, config, ctx.approval)) ctx.tools.register(tool)
  }
  if (typeof ctx.effect === 'function') ctx.effect(() => { registerAll(); return () => {} })
  else registerAll()
  return engine
}
