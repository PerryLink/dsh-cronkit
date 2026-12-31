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
import { importExternalRoutines } from './routines-import.js'
import { clampSummary } from './guards.js'
import { formatSetupHintText, toStructuredSetupHint, type SetupHintPayload } from './internal/setup-hint.js'

export * from './contracts.js'
export * from './core.js'
export * from './guards.js'
export * from './routines-import.js'

type TextBlock = { type: 'text'; text: string }

function defineTool<S extends ParameterSchemaSpec, R>(options: {
  name: string
  description: string
  parameters: S
  output: { schema: ValueSchemaSpec; render: (args: InferArgs<S>, value: any) => TextBlock[] }
  isConcurrencySafe?: (args: InferArgs<S>) => boolean
  execute: (args: InferArgs<S>, exec?: any) => Promise<R>
}): ToolDefinition {
  return baseDefineTool(options as never)
}

export const name = 'dsh-cronkit'
export const inject = ['tools'] as const

export interface CronTriggersContext extends Context {
  approval?: ApprovalGate
}

const WRITE_TOOLS = new Set(['trigger_create', 'trigger_toggle', 'trigger_run_now', 'trigger_import'])
const text = (v: string) => [{ type: 'text' as const, text: clampSummary(v) }]

const SETUP_HINT_SCHEMA: ValueSchemaSpec = {
  type: 'object',
  additionalProperties: false,
  properties: {
    code: { type: 'string' },
    summary: { type: 'string' },
    nextAction: { type: 'string' },
    yamlSnippet: { type: 'string' },
    docUrl: { type: 'string' },
  },
}

const TRIGGER_BUDGET_SCHEMA: ValueSchemaSpec = {
  type: 'object',
  additionalProperties: false,
  properties: {
    maxRunsPerHour: { type: 'number' },
    maxTokensPerRun: { type: 'number' },
    maxDailyCostUsd: { type: 'number' },
  },
}

const TRIGGER_DEF_SCHEMA: ValueSchemaSpec = {
  type: 'object',
  additionalProperties: false,
  properties: {
    triggerId: { type: 'string' },
    name: { type: 'string' },
    kind: { type: 'string' },
    enabled: { type: 'boolean' },
    scheduleOrPath: { type: 'string' },
    prompt: { type: 'string' },
    budget: TRIGGER_BUDGET_SCHEMA,
    createdAt: { type: 'string' },
    pausedReason: { type: 'string' },
    webhookUrl: { type: 'string' },
  },
}

const TRIGGER_RUN_RECORD_SCHEMA: ValueSchemaSpec = {
  type: 'object',
  additionalProperties: false,
  properties: {
    runId: { type: 'string' },
    triggerId: { type: 'string' },
    startedAt: { type: 'string' },
    finishedAt: { type: 'string' },
    status: { type: 'string' },
    tokensUsed: { type: 'number' },
    costUsd: { type: 'number' },
    reason: { type: 'string' },
  },
}

export function createTools(engine: CronTriggerEngine, config: CronTriggersConfig, approval?: ApprovalGate) {
  const triggerList = defineTool({
    name: 'trigger_list',
    description: 'List configured Cron, fs.watch, and loopback HMAC webhook triggers with budget caps.',
    parameters: {},
    isConcurrencySafe: () => true,
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          triggers: { type: 'array', items: TRIGGER_DEF_SCHEMA },
          setupHint: SETUP_HINT_SCHEMA,
        },
      },
      render: (_a, v: { triggers: unknown[]; setupHint?: SetupHintPayload }) =>
        text(v.triggers.length > 0 ? `${v.triggers.length} trigger(s).` : (v.setupHint ? formatSetupHintText(v.setupHint) : '0 trigger(s).')),
    },
    async execute() {
      const triggers = engine.listTriggers()
      if (triggers.length === 0) {
        return {
          triggers,
          setupHint: toStructuredSetupHint({
            code: 'E_TRIGGER_EMPTY',
            summary: '当前尚未配置任何定时或事件触发器。',
            nextAction: '如需创建触发器，请在 profile 中设置 readOnly: false 并确保已启用审批网关，再调用 trigger_create。',
            yamlSnippet: 'config:\n  enabled: true\n  readOnly: false',
          }),
        }
      }
      return { triggers }
    },
  })
  const triggerCreate = defineTool({
    name: 'trigger_create',
    description: 'Create a budgeted event trigger (requires readOnly=false and ctx.approval).',
    parameters: {
      name: { type: 'string', required: true },
      kind: { type: 'string', required: true },
      scheduleOrPath: { type: 'string', required: true },
      prompt: { type: 'string', required: true },
      webhookSecret: { type: 'string' },
      maxRunsPerHour: { type: 'number' },
      maxTokensPerRun: { type: 'number' },
      maxDailyCostUsd: { type: 'number' },
    },
    output: { schema: TRIGGER_DEF_SCHEMA, render: (_a, v: { triggerId: string }) => text(`Created trigger ${v.triggerId}`) },
    async execute(args, exec) {
      return engine.createTrigger(
        {
          name: args.name,
          kind: args.kind as TriggerKind,
          scheduleOrPath: args.scheduleOrPath,
          prompt: args.prompt,
          webhookSecret: args.webhookSecret,
          budget: { maxRunsPerHour: args.maxRunsPerHour, maxTokensPerRun: args.maxTokensPerRun, maxDailyCostUsd: args.maxDailyCostUsd },
          agent: exec?.agent,
          callId: exec?.callId,
          signal: exec?.signal,
        },
        approval,
      )
    },
  })
  const triggerToggle = defineTool({
    name: 'trigger_toggle',
    description: 'Enable or pause an existing trigger (requires readOnly=false and ctx.approval).',
    parameters: { triggerId: { type: 'string', required: true }, enabled: { type: 'boolean', required: true } },
    output: { schema: TRIGGER_DEF_SCHEMA, render: (_a, v: { triggerId: string; enabled: boolean }) => text(`Trigger ${v.triggerId} enabled=${v.enabled}`) },
    async execute(args, exec) {
      return engine.toggleTrigger(args.triggerId, args.enabled, approval, {
        agent: exec?.agent,
        callId: exec?.callId,
        signal: exec?.signal,
      })
    },
  })
  const triggerRunNow = defineTool({
    name: 'trigger_run_now',
    description: 'Run a trigger immediately subject to budget circuit breaker and re-entrancy lock.',
    parameters: {
      triggerId: { type: 'string', required: true },
      estimatedTokens: { type: 'number' },
      estimatedCostUsd: { type: 'number' },
      webhookPayload: { type: 'string' },
      webhookSig: { type: 'string' },
      webhookSecret: { type: 'string' },
      webhookTimestamp: { type: 'string' },
      webhookNonce: { type: 'string' },
    },
    output: { schema: TRIGGER_RUN_RECORD_SCHEMA, render: (_a, v: { runId: string; status: string }) => text(`Run ${v.runId} status=${v.status}`) },
    async execute(args, exec) {
      return engine.runNow(
        args.triggerId,
        {
          estimatedTokens: args.estimatedTokens,
          estimatedCostUsd: args.estimatedCostUsd,
          webhookPayload: args.webhookPayload,
          webhookSig: args.webhookSig,
          webhookSecret: args.webhookSecret,
          webhookTimestamp: args.webhookTimestamp,
          webhookNonce: args.webhookNonce,
          agent: exec?.agent,
          callId: exec?.callId,
          signal: exec?.signal,
        },
        approval,
      )
    },
  })
  const triggerHistory = defineTool({
    name: 'trigger_history',
    description: 'Read trigger execution and circuit-breaker audit history.',
    parameters: { triggerId: { type: 'string' }, limit: { type: 'number' } },
    isConcurrencySafe: () => true,
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          records: { type: 'array', items: TRIGGER_RUN_RECORD_SCHEMA },
        },
      },
      render: (_a, v: { records: unknown[] }) => text(`${v.records.length} run record(s).`),
    },
    async execute(args) { return { records: engine.getHistory(args.triggerId, args.limit) } },
  })

  return config.readOnly
    ? [triggerList, triggerHistory]
    : [triggerList, triggerCreate, triggerToggle, triggerRunNow, triggerHistory]
}

export interface NativeScheduleLike {
  submit?(payload: { source: string; triggerId: string; prompt: string; workspaceId?: string }): Promise<unknown> | unknown
}

export async function apply(ctx: CronTriggersContext, rawConfig: Partial<CronTriggersConfig> = {}): Promise<void> {
  const fiber = (ctx as { fiber?: { isDisposed?: boolean; signal?: AbortSignal; task?: <T>(p: PromiseLike<T>) => PromiseLike<T> } }).fiber
  if (fiber?.isDisposed || fiber?.signal?.aborted) return
  const config: CronTriggersConfig = { ...DEFAULT_CRON_TRIGGERS_CONFIG, ...rawConfig }
  const engine = new CronTriggerEngine(config, async (def) => {
    await forwardTriggerToNativeSchedule(ctx, { triggerId: def.triggerId, prompt: def.prompt })
  })
  if (!config.enabled) return

  ctx.provide?.('perrylinkCronTriggers', engine)

  ctx.on?.('tools/pre-execute', async (exec, next) => {
    if (fiber?.isDisposed || fiber?.signal?.aborted) return next()
    if (exec.name && WRITE_TOOLS.has(exec.name)) {
      if (config.readOnly) {
        throw new CronTriggerError(
          'E_TRIGGER_PREEXEC_BLOCKED',
          formatSetupHintText({
            code: 'E_TRIGGER_PREEXEC_BLOCKED',
            summary: `tools/pre-execute blocked ${exec.name} in readOnly mode.`,
            nextAction: '在 dsh-cronkit 配置中设置 readOnly: false 并重启 profile 后再执行写操作。',
            yamlSnippet: 'config:\n  readOnly: false',
          }),
        )
      }
      return {
        kind: 'ask' as const,
        reason: `Trigger write operation: ${exec.name}`,
      }
    }
    return next()
  })

  const approval = typeof ctx.get === 'function' ? ctx.get('approval') : ctx.approval
  const registerAll = (): (() => void) => {
    const disposers: Array<() => void> = []
    for (const tool of createTools(engine, config, approval)) {
      const dispose = ctx.tools.register(tool)
      if (typeof dispose === 'function') disposers.push(dispose)
    }
    return () => {
      for (const dispose of disposers.reverse()) dispose()
      void engine.dispose()
    }
  }
  if (typeof ctx.effect === 'function') ctx.effect(registerAll, 'dsh-cronkit: tools')
  else registerAll()

  if (!config.readOnly && config.routines !== undefined) {
    const importedRoutines = importExternalRoutines(config.routines)
    for (const r of importedRoutines) {
      await engine.createTrigger(
        {
          name: r.name,
          kind: r.kind,
          scheduleOrPath: r.scheduleOrPath,
          prompt: r.prompt,
          budget: {
            maxRunsPerHour: r.budget.maxRunsPerHour,
            maxTokensPerRun: r.budget.maxTokensPerRun,
            maxDailyCostUsd: r.budget.maxDailyCost,
          },
        },
        approval,
      )
    }
  }
}

/** Optional bridge forwarding a budgeted `dsh-cronkit` trigger into native DSH `ctx.schedule.submit()`. */
export async function forwardTriggerToNativeSchedule(
  ctx: Context,
  trigger: { triggerId: string; prompt: string; workspaceId?: string },
): Promise<boolean> {
  const fiber = (ctx as { fiber?: { isDisposed?: boolean; signal?: AbortSignal; task?: <T>(p: PromiseLike<T>) => PromiseLike<T> } }).fiber
  if (fiber?.isDisposed || fiber?.signal?.aborted) return false
  const schedule = (typeof ctx.get === 'function' ? ctx.get('schedule' as never) : undefined) as NativeScheduleLike | undefined
  if (!schedule || typeof schedule.submit !== 'function') return false
  const pending = Promise.resolve(schedule.submit({
    source: 'dsh-cronkit',
    triggerId: trigger.triggerId,
    prompt: trigger.prompt,
    workspaceId: trigger.workspaceId,
  }))
  if (typeof fiber?.task === 'function') fiber.task(pending)
  await pending
  return true
}
