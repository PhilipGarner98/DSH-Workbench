/** Real Host composition for a shared assistant's first use, rename, and archive lifecycle. */
import { randomUUID } from 'node:crypto'
import { expect, it } from 'vitest'
import { SessionId } from '@deepseek-ai/dsh-session/types'
import { launchWebScaffold } from './scaffold.ts'

it('opens one durable workspace assistant across concurrent clients and preserves a renamed or archived conversation', async () => {
  const host = await launchWebScaffold({})
  try {
    const workspace = await host.ctx.workspaceRegistry.create(host.workspaceCwd)
    const home = SessionId(`assistant-${workspace.id}`)
    const request = (): RequestInit => ({
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ type: 'client-request', method: 'open', rpcId: randomUUID(), payload: workspace.id }),
    })
    async function open() {
      const response = await host.hostFetch('/assistant-home/open', request())
      expect(response.status).toBe(200)
      return (await response.json() as { result: { ok: boolean; value?: string; error?: { code: string } } }).result
    }

    expect((await fetch(new URL('/assistant-home/open', host.baseUrl), request())).status).toBe(401)
    const first = await Promise.all([open(), open(), open()])
    expect(first).toEqual(Array(3).fill({ ok: true, value: home }))
    expect(workspace.sessionIds).toEqual([home])

    await host.ctx.sessionController.rename({ sessionId: home, title: 'Renamed by the user' })
    expect(await open()).toEqual({ ok: true, value: home })
    const separate = await host.ctx.sessionController.create({ workspaceId: workspace.id })
    expect(separate.sessionId).not.toBe(home)
    await host.ctx.workspaceRegistry.archiveSession(home)
    expect(await open()).toMatchObject({ ok: false, error: { code: 'assistant/open' } })
    await host.ctx.workspaceRegistry.unarchiveSession(home)
    expect(await open()).toEqual({ ok: true, value: home })
    expect(new Set(workspace.sessionIds)).toEqual(new Set([home, separate.sessionId]))
    const list = await host.ctx.sessionController.list({}, new AbortController().signal)
    expect(list.items.find(item => item.sessionId === home)?.projections?.values.title).toBe('Renamed by the user')
  } finally {
    await host.close()
  }
})
