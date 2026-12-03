import { expect, it } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import type { ConnectionFetchRoute } from '@deepseek-ai/dsh-client-connection'
import { agentFor, harness } from '../../../schedule/schedule/tests/harness.ts'
import { installNodSchedules, nodSchedule } from '../src/nod/schedules.ts'

it('edits real Harness schedules and rejects stale projections through the NOD controls', async () => {
  const { ctx, service, resolve } = await harness()
  const routes = new Map<string, ConnectionFetchRoute>()
  ctx.provide('connection', { fetch: {
    register(route: ConnectionFetchRoute) {
      if (routes.has(route.path)) throw new Error('Duplicate exact path')
      routes.set(route.path, route)
      return async () => { routes.delete(route.path) }
    },
  } } as Context['connection'])
  try {
    installNodSchedules(ctx)
    const request = async (target: string, body?: Record<string, unknown>, method = body ? 'POST' : 'GET') => {
      const url = new URL(target, 'https://workbench.test')
      const route = routes.get(url.pathname)!
      expect(route.methods).toContain(method)
      return route.fetch(new Request(url, { method, ...(body && { body: JSON.stringify(body) }) }))
    }
    const created = await (await request('/api/schedules', {
      title: 'Order check', prompt: 'Prepare an order summary', kind: 'recurring',
      cron: '30 8 * * 1-5', timeZone: 'Europe/Stockholm',
    })).json()
    expect(created).toMatchObject({ title: 'Order check', cron: '30 8 * * 1-5', enabled: true, timeZone: 'Europe/Stockholm' })
    expect((await service.catalog()).map(nodSchedule)).toEqual([created])
    const preview = await (await request('/api/schedule/preview?id=' + created.id, { cron: '0 10 * * *' })).json()
    expect(Date.parse(preview.nextRun)).toBeGreaterThan(Date.now())
    expect(await (await request('/api/schedules')).json()).toEqual([created])
    const path = '/api/schedule/update?id=' + created.id
    const paused = await (await request(path, { enabled: false, expectedRevision: created.revision })).json()
    expect(paused).toMatchObject({ enabled: false, nextRun: null })
    expect((await request(path, { title: 'Stale', expectedRevision: created.revision })).status).toBe(409)
    const [entry] = await service.catalog()
    if (entry?.target.kind !== 'new_once') throw new Error('Expected a reserved task session')
    const agent = agentFor(ctx, entry.target.sessionId)
    resolve.mockResolvedValue({ agent })
    ctx.provide('workspaceRegistry', { archivedSessionIds: [], list: () => [{ id: 'workspace', sessionIds: [agent.session.id] }] } as unknown as Context['workspaceRegistry'])
    const run = '/api/schedule/run?id=' + created.id
    const delivered = await (await request(run, { expectedRevision: paused.revision })).json()
    expect(delivered.revision).toBeGreaterThan(paused.revision)
    expect((await request(run, { expectedRevision: paused.revision })).status).toBe(409)
    const page = await (await request('/api/schedule-runs?scheduleId=' + created.id)).json()
    expect(page.deliveries).toMatchObject([{ sessionId: agent.session.id, workspaceId: 'workspace', prompt: 'Prepare an order summary' }])
    const deleted = await request('/api/schedule/delete?id=' + created.id + '&revision=' + delivered.revision, {})
    expect(await deleted.json()).toMatchObject({ deleted: true })
    expect(await service.catalog()).toEqual([])
    expect((await request('/api/schedules', {
      title: 'Invalid', prompt: 'Example', kind: 'recurring', cron: 'bad', timeZone: 'UTC',
    })).status).toBe(400)
  } finally { await ctx.fiber.dispose() }
})
