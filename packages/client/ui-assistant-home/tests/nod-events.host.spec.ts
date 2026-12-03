import { expect, it, vi } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import type { SessionFollowFrame } from '@deepseek-ai/dsh-api-session-controller/types'
import { SessionId } from '@deepseek-ai/dsh-session/types'
import { createNodEvents } from '../src/nod/events.ts'

const key = SessionId('assistant-w1')

function listeners(follow?: () => AsyncIterable<SessionFollowFrame>) {
  const handlers = new Map<string, (...args: unknown[]) => unknown>()
  const ctx = {
    on: (name: string, handler: (...args: unknown[]) => unknown) => handlers.set(name, handler),
    effect: (fn: () => unknown) => fn(),
    workspaceRegistry: { list: () => [{ id: 'w1', sessionIds: [key, 'nod-task-1'] }] },
    sessionController: { follow },
  }
  return { events: createNodEvents(ctx as unknown as Context), handlers }
}

it('keeps a native approval pending until a managed task receives an explicit answer, even without a desktop', async () => {
  const { events, handlers } = listeners()
  const session = { id: 'nod-task-1', header: {} }
  handlers.get('session/event')!(session, { type: 'approval/asked', data: { id: 'ask-1', toolName: 'write_file', callId: 'call-1' } })
  const next = vi.fn()
  const result = handlers.get('approval/request')!({ agent: { session }, toolName: 'write_file', callId: 'call-1', reason: 'Write README?' }, next)
  expect(events.pending.get('ask-1')).toMatchObject({ home: key, thread: session.id, message: { approval: { state: 'pending', body: 'Write README?' } } })
  expect(next).not.toHaveBeenCalled()
  events.pending.get('ask-1')!.decide('rejected')
  await expect(result).resolves.toBe('rejected')
  expect(events.pending.size).toBe(0)
})

it('preserves ordinary Harness approval ownership outside Workbench and cancels abandoned native requests', async () => {
  const { events, handlers } = listeners()
  const next = vi.fn(() => 'next-handler')
  const ask = handlers.get('approval/request')!
  const record = handlers.get('session/event')!
  const session = { id: 'other', header: {} }
  record(session, { type: 'approval/asked', data: { id: 'q1', toolName: 'write' } })
  expect(ask({ agent: { session }, toolName: 'write' }, next)).toBe('next-handler')
  const owned = { id: key, header: {} }
  record(owned, { type: 'approval/asked', data: { id: 'q2', toolName: 'edit' } })
  const abort = new AbortController()
  const promise = ask({ agent: { session: owned }, toolName: 'edit', signal: abort.signal }, next)
  abort.abort()
  await expect(promise).resolves.toBe('cancelled')
  expect(events.pending.size).toBe(0)
})

it('emits committed refresh, absolute reconnect prefix, and only visible text deltas', async () => {
  const frames = [
    { type: 'snapshot', assistantStream: { activeAttempt: { turn: 4, step: 1, stream: [{ type: 'text-chunks', texts: ['Hi'] }] } } },
    { type: 'assistant-stream', frame: { type: 'chunk', chunk: { type: 'reasoning-delta', text: 'hidden' } } },
    { type: 'assistant-stream', frame: { type: 'chunk', chunk: { type: 'text-delta', text: ' there' } } },
    { type: 'assistant-stream', frame: { type: 'end', outcome: { kind: 'committed' } } },
  ] as unknown as SessionFollowFrame[]
  const { events } = listeners(async function* () { yield* frames })
  const response = events.connect({ kind: 'session', sessionId: key }, key, new Request('http://localhost/api/events'))
  const stream = (await response.text()).trim().split('\n\n').map(line => JSON.parse(line.slice(6)))
  expect(stream).toMatchObject([{ type: 'refresh' }, { type: 'stream-snapshot', text: 'Hi', streamId: key + ':turn:4:step:1' },
    { type: 'delta', text: ' there', streamId: key + ':turn:4:step:1' }])
})
