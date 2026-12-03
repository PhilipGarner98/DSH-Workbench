/** Adapt the NOD scheduling controls to the durable Harness Schedule service. */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-connection'
import type { WorkspaceId } from '@deepseek-ai/dsh-workspace'
import {
  createAtScheduleRecord, createCronScheduleRecord, ScheduleId, ScheduleInputError,
  type ScheduleCatalogEntry, type ScheduleDeliveryRecord, type SchedulePatch, type ScheduleService,
} from '@deepseek-ai/dsh-schedule'

class ScheduleRequestError extends Error {
  constructor(readonly status: number, message: string) { super(message) }
}

function requiredText(value: unknown, label: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new ScheduleRequestError(400, `${label} is required.`)
  return value.trim()
}

function calendarCron(row: ScheduleCatalogEntry): string | null {
  if (row.kind === 'cron') return row.expression
  if (row.kind !== 'daily' && row.kind !== 'weekly') return null
  const parts = /^(\d\d):(\d\d):00(?:\.000)?$/.exec(row.time)
  if (!parts) return null
  const weekdays = row.kind === 'weekly' ? row.weekdays.map(day => day % 7).join(',') : '*'
  return `${Number(parts[2])} ${Number(parts[1])} * * ${weekdays}`
}

function nativeRule(row: ScheduleCatalogEntry): string | null {
  if (row.kind === 'every') return `Every ${row.everySeconds} seconds`
  if (row.kind === 'rrule') return row.rrule
  if (row.kind === 'daily') return `Daily at ${row.time}`
  if (row.kind === 'weekly') return `Weekly on ${row.weekdays.map(day => ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][day - 1]).join(', ')} at ${row.time}`
  return null
}

/** Preserve native timing and expose a delivery receipt separately from model execution results. */
export function nodSchedule(row: ScheduleCatalogEntry) {
  const once = row.kind === 'at' || row.kind === 'after'
  const cron = calendarCron(row)
  return {
    id: row.id, title: row.title, prompt: row.prompt, kind: once ? 'once' : 'recurring',
    cron, runAt: once ? row.scheduledAt : null, timeZone: 'timeZone' in row ? row.timeZone : 'UTC',
    enabled: row.status === 'active', nextRun: row.status === 'active' ? row.scheduledAt : null,
    revision: row.updatedAt ? Date.parse(row.updatedAt) : 0,
    timingLabel: cron ? null : nativeRule(row), executing: row.executionActive === true, ended: row.status === 'ended',
    lastRun: null, activeRun: null, baselineObservation: null, watch: null, model: null, monthlyUsd: null,
  }
}

function accepted<T>(result: T): Exclude<T, { code: string }> {
  if (result && typeof result === 'object' && 'code' in result) {
    if (result.code === 'schedule_conflict') throw new ScheduleRequestError(409, 'This schedule changed. Refresh Scheduled and try again.')
    if (result.code === 'schedule_execution_pending') throw new ScheduleRequestError(409, 'This schedule already has a delivery in progress.')
    throw new ScheduleRequestError(404, 'The schedule or delivery could not be found.')
  }
  return result as Exclude<T, { code: string }>
}

type Fields = Record<string, unknown>
async function fields(request: Request): Promise<Fields> {
  const body: unknown = await request.json().catch(() => null)
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new ScheduleRequestError(400, 'A JSON object is required.')
  return body as Fields
}

function timing(input: Fields, previous?: ReturnType<typeof nodSchedule>) {
  const zone = requiredText(input.timeZone ?? previous?.timeZone, 'Time zone')
  if (input.kind === 'once' || previous?.kind === 'once') {
    // The NOD one-time picker resolves the local wall clock to an unambiguous UTC instant.
    return { kind: 'at', at: requiredText(input.runAt ?? previous?.runAt, 'Run time') } as const
  }
  if (input.kind !== undefined && input.kind !== 'recurring') throw new ScheduleRequestError(400, 'Unknown schedule kind.')
  return { kind: 'cron', cron: { expression: requiredText(input.cron ?? previous?.cron, 'Cron expression'), time_zone: zone } } as const
}

async function current(schedule: ScheduleService, params: URLSearchParams) {
  return accepted(await schedule.view({ id: ScheduleId(requiredText(params.get('id'), 'Schedule ID')) }))
}

function checkRevision(row: ScheduleCatalogEntry, revision: unknown) {
  if (typeof revision !== 'number' || !Number.isSafeInteger(revision)) throw new ScheduleRequestError(400, 'Missing schedule revision.')
  if (revision !== nodSchedule(row).revision) throw new ScheduleRequestError(409, 'This schedule changed. Refresh Scheduled and try again.')
}

type DeliveryCursor = NonNullable<Parameters<ScheduleService['history']>[0]['before']>
function delivery(record: ScheduleDeliveryRecord) {
  return {
    id: record.messageId, sessionId: record.targetSessionId, scheduledFor: record.scheduledAt,
    deliveredAt: record.deliveredAt, prompt: record.prompt ?? null,
  }
}

/** Install owner-authenticated Fetch routes. The optional scheduler can be enabled or reloaded independently. */
export function installNodSchedules(ctx: Context): void {
  const running = new Set<string>()
  type Handler = (schedule: ScheduleService, request: Request, params: URLSearchParams) => Promise<unknown>
  function route(path: string, methods: ('GET' | 'POST')[], handle: Handler) {
    ctx.effect(() => ctx.connection.fetch.register({
      path, methods, requestBody: 'buffered',
      async fetch(request) {
        try {
          const service = ctx.get('schedule')
          if (!service) throw new ScheduleRequestError(503, 'Enable the Harness Schedule plugin to use Scheduled.')
          const result = await handle(service, request, new URL(request.url).searchParams)
          return Response.json(result, { headers: { 'cache-control': 'no-store' } })
        } catch (error) {
          const status = error instanceof ScheduleRequestError ? error.status : error instanceof ScheduleInputError ? 400 : 500
          if (status === 500) ctx.logger.warn('NOD schedule operation failed', error)
          return Response.json({ error: status === 500 ? 'The scheduler could not finish this request.' : (error as Error).message }, { status })
        }
      },
    }))
  }
  route('/api/schedules', ['GET', 'POST'], async (service, request, params) => {
    if (request.method === 'GET') return (await service.catalog()).map(nodSchedule)
    const input = await fields(request)
    const workspaceId = params.get('workspace')
    const workspace = workspaceId ? ctx.workspaceRegistry.get(workspaceId as WorkspaceId) : undefined
    if (workspaceId && !workspace) throw new ScheduleRequestError(404, 'The selected workspace no longer exists.')
    const row = await service.create({
      title: requiredText(input.title, 'Title'), prompt: requiredText(input.prompt, 'Instructions'), timing: timing(input),
      ...(workspace && { target: { kind: 'new_once', create: { cwd: workspace.path } } }),
    }, undefined, request.signal)
    return nodSchedule(row)
  })
  route('/api/schedule/update', ['POST'], async (service, request, params) => {
    const input = await fields(request)
    const row = await current(service, params)
    checkRevision(row, input.expectedRevision)
    if (input.enabled !== undefined && typeof input.enabled !== 'boolean') throw new ScheduleRequestError(400, 'Enabled must be a boolean.')
    const patch: SchedulePatch = {
      ...(typeof input.enabled === 'boolean' && { active: input.enabled }),
      ...(input.title !== undefined && { title: requiredText(input.title, 'Title') }),
      ...(input.prompt !== undefined && { prompt: requiredText(input.prompt, 'Instructions') }),
      ...(('runAt' in input || 'cron' in input || 'timeZone' in input) && { timing: timing(input, nodSchedule(row)) }),
    }
    const result = accepted(await service.edit({ id: row.id, action: 'update', patch, expectedUpdatedAt: row.updatedAt ?? null }, undefined, request.signal))
    if ('deleted' in result) throw new Error('Unexpected schedule deletion')
    return nodSchedule(result)
  })
  route('/api/schedule/delete', ['POST'], async (service, request, params) => {
    const row = await current(service, params)
    const revision = params.get('revision')
    if (revision !== null) checkRevision(row, Number(revision))
    return accepted(await service.edit({ id: row.id, action: 'delete', expectedUpdatedAt: row.updatedAt ?? null }, undefined, request.signal))
  })
  route('/api/schedule/preview', ['POST'], async (service, request, params) => {
    const row = await current(service, params)
    const draft = timing(await fields(request), nodSchedule(row))
    const preview = draft.kind === 'at'
      ? createAtScheduleRecord(row.id, row.prompt, draft.at, Date.now(), row.title)
      : createCronScheduleRecord(row.id, row.prompt, draft.cron, Date.now(), row.title)
    return { nextRun: preview.scheduledAt }
  })
  route('/api/schedule/run', ['POST'], async (service, request, params) => {
    const input = await fields(request)
    const id = ScheduleId(requiredText(params.get('id'), 'Schedule ID'))
    if (running.has(id)) throw new ScheduleRequestError(409, 'This schedule already has a delivery in progress.')
    running.add(id)
    try {
      const row = accepted(await service.view({ id }))
      // A committed delivery advances updatedAt. Replaying a request with the old revision cannot start it again.
      checkRevision(row, input.expectedRevision)
      const next = accepted(await service.run({ id }, request.signal))
      return nodSchedule(next)
    } finally { running.delete(id) }
  })
  route('/api/schedule-runs', ['GET'], async (service, _request, params) => {
    const id = ScheduleId(requiredText(params.get('scheduleId'), 'Schedule ID'))
    const limit = Number(params.get('limit') ?? 10)
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new ScheduleRequestError(400, 'Limit must be between 1 and 100.')
    const cursor = params.get('cursor')
    const page = accepted(await service.history({ id, limit, ...(cursor && { before: cursor as DeliveryCursor }) }))
    const workspaces = ctx.workspaceRegistry.list()
    const deliveries = page.records.map(record => ({
      ...delivery(record), workspaceId: workspaces.find(workspace => workspace.sessionIds.includes(record.targetSessionId))?.id ?? null,
    }))
    return { deliveries, nextCursor: page.nextBefore ?? null }
  })
}
