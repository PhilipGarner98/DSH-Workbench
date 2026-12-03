import { afterEach, expect, it, vi } from 'vitest'
import { harnessRequest } from '../src/nod/routes.ts'
import { initialStreamState, streamReducer } from '../src/nod/web/lib/streams.ts'

afterEach(() => vi.unstubAllGlobals())

it('scopes task history, search and reconnects to the same conversation', () => {
  vi.stubGlobal('location', new URL('http://localhost/?threadId=task-2'))
  vi.stubGlobal('sessionStorage', { getItem: () => 'workspace-1' })
  for (const route of ['/api/state', '/api/events', '/api/messages/search?q=one', '/api/messages/around/m-3']) {
    const target = new URL(harnessRequest(route).path, location.href)
    expect(target.searchParams.get('workspace')).toBe('workspace-1')
    expect(target.searchParams.get('threadId')).toBe('task-2')
    if (route.includes('around')) {
      expect(target.pathname).toBe('/api/messages/around')
      expect(target.searchParams.get('id')).toBe('m-3')
    }
  }
})

it('recovers the stream prefix once and continues streaming', () => {
  const identity = { threadId: 'session', turnId: 'turn', streamId: 'message' }
  const old = streamReducer(initialStreamState, { ...identity, type: 'delta', text: 'a' })
  const resumed = streamReducer(old, { ...identity, type: 'snapshot', text: 'abc' })
  const current = streamReducer(resumed, { ...identity, type: 'delta', text: 'd' })
  expect(current.active.message?.text).toBe('abcd')
  const done = streamReducer(current, { type: 'persisted', threadId: 'session', streamIds: ['message'] })
  expect(streamReducer(done, { ...identity, type: 'snapshot', text: 'abc' }).active).toEqual({})
})
