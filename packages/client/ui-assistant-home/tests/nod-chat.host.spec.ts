import { describe, expect, it, vi } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import type { SessionHistoryRecord } from '@deepseek-ai/dsh-api-session-controller/types'
import type { ConnectionFetchRoute } from '@deepseek-ai/dsh-client-connection'
import { SessionId } from '@deepseek-ai/dsh-session/types'
import { installNodChat } from '../src/nod/routes.ts'
import { transcript } from '../src/nod/transcript.ts'

const thread = 'assistant-workspace'
const source = { kind: 'user', rpcId: 'message-1' }
const user = { id: 'durable-user-id', source, content: [{ type: 'text', text: 'Write a note' }] }
const journal = [
  ['agent/inbox/spliced', { target: 'next-turn', start: 0, inserted: [user] }],
  ['turn/start', { turn: 1 }],
  ['agent/inbox/spliced', { target: 'next-turn', start: 0, removedCount: 1, inserted: [] }],
  ['user/message', user],
  ['user/message', { ...user, source: { kind: 'injection' } }],
  ['tool/call', { turn: 1, step: 0, callId: 'tool-1', name: 'write_file' }],
  ['approval/asked', { id: 'decision-1', toolName: 'write_file', reason: 'Write notes.txt?' }],
  ['approval/decided', { id: 'decision-1', outcome: 'allowed-once' }],
  ['tool/result', { turn: 1, step: 0, message: { toolCallId: 'tool-1', content: [{ type: 'text', text: 'Wrote file' }] } }],
  ['assistant/message', { turn: 1, step: 1, message: { id: 'msg-2', content: [{ type: 'reasoning', text: 'private' }, { type: 'text', text: 'Done' }] } }],
  ['turn/end', { turn: 1, reason: { kind: 'completed' } }],
].map(([type, data], seq) => ({ type: 'event', event: { type, data, time: seq, seq, surfaceOp: 'append' } })) as SessionHistoryRecord[]

function fixture(coldError?: Error) {
  const routes = new Map<string, ConnectionFetchRoute>()
  const ws = { id: 'workspace', title: 'Workspace', path: '/test', sessionIds: [thread] }
  const prompt = vi.fn(async () => ({ accepted: true }))
  const initializeDefault = vi.fn(async (_directory: () => Promise<string>) => ws)
  const ctx = {
    workspaceController: { initializeDefault: () => Promise.reject(coldError) },
    connection: { fetch: { register(route: ConnectionFetchRoute) { routes.set(route.path, route); return () => {} } } },
    workspaceRegistry: { list: () => coldError ? [] : [ws], initializeDefault,
      get: (name: string) => name === ws.id ? ws : undefined, archivedSessionIds: [] },
    effect: (fn: () => unknown) => fn(), on: () => {},
    sessionController: { prompt, page: async () => ({ records: journal, hasMore: false }),
      list: async () => ({ items: [] }), modelCatalog: async () => ({ default: { model: 'test', provider: 'local' }, groups: [{ id: 'local', models: [{ id: 'test' }] }] }),
      projections: async () => ({ values: {} }),
    },
  }
  installNodChat(ctx as unknown as Context, async () => SessionId(thread))
  const request = (path: string, body?: unknown) => routes.get(path.split('?')[0]!)!.fetch(new Request('http://localhost' + path,
    body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }))
  return { request, prompt, initializeDefault }
}

describe('NOD conversation over Harness', () => {
  it('projects human text and accepted model output without reasoning, injected context or duplicate inbox rows', () => {
    const history = transcript(journal, thread)
    expect(history.messages.map(m => [m.id, m.text])).toEqual([['message-1', 'Write a note'], ['decision-1', 'Write notes.txt?'], ['msg-2', 'Done']])
    expect(history.messages[1]?.approval?.state).toBe('done')
    expect(history.messages[2]?.streamId).toBe(thread + ':turn:1:step:1')
    expect(history.turns).toMatchObject([{ status: 'succeeded' }])
    expect(history.commands).toMatchObject([{ command: 'write_file', state: 'finished', output: 'Wrote file' }])
  })
  it('preserves queued requests and native failure reasons', () => {
    expect(transcript(journal.slice(0, 1), thread).turns[0]?.status).toBe('queued')
    const last = journal.at(-1)!
    const history = transcript([...journal.slice(0, -1), { ...last, event: { ...last.event,
      data: { turn: 1, reason: { kind: 'error', error: { message: 'Provider disconnected' } } } } }], thread)
    expect(history.turns[0]).toMatchObject({ status: 'failed', error: 'Provider disconnected' })
  })
  it('reads the actual primary, admits attachments-only prompts, and delegates idempotence to the native inbox', async () => {
    const { request, prompt } = fixture()
    expect(await (await request('/api/state')).json()).toMatchObject({ threadId: thread, configuration: { model: 'test', llmReady: true } })
    const body = { threadId: thread, clientMessageId: 'msg-5', attachmentIds: ['receipt-1'] }
    const result = await request('/api/messages', body)
    expect(await result.json()).toMatchObject({ threadId: thread, messageId: 'msg-5' })
    expect(prompt).toHaveBeenCalledWith({ sessionId: thread, requestId: 'msg-5', mode: 'queue', content: [{ type: 'file', receiptId: 'receipt-1' }] }, expect.any(AbortSignal))
  })
  it.skipIf(process.platform !== 'linux')('uses the native first-use registry on a headless Linux install and propagates other storage failures', async () => {
    const native = Object.assign(new Error('spawn xdg-user-dir ENOENT'), { code: 'ENOENT', path: 'xdg-user-dir' })
    const missing = Object.assign(new Error(native.message, { cause: native }), { code: 'ENOENT' })
    const cold = fixture(missing)
    expect((await cold.request('/api/state')).status).toBe(200)
    expect(await cold.initializeDefault.mock.calls[0]![0]()).toMatch(/Documents\/deepseek-harness\/default-workspace$/u)
    const broken = fixture(new Error('Failed to load workspace registry'))
    expect((await broken.request('/api/state')).status).toBe(500)
    expect(broken.initializeDefault).not.toHaveBeenCalled()
  })
  it('refuses cross-workspace sessions and stale approval replies before an inbox submission', async () => {
    const { request, prompt } = fixture()
    expect((await request('/api/state?workspace=another')).status).toBe(404)
    expect((await request('/api/messages', { threadId: 'foreign', clientMessageId: 'p', text: 'Hi' })).status).toBe(404)
    expect((await request('/api/messages', { threadId: thread, clientMessageId: 'p', approvalAnswer: { approved: true, approvalId: 'old' }, replyToMessageId: 'old' })).status).toBe(409)
    expect(prompt).not.toHaveBeenCalled()
  })
})
