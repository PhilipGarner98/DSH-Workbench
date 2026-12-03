/** Owner-authenticated NOD REST facade over the standard session controller and workspace registry. */
import { createHash } from 'node:crypto'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-session-controller'
import type {} from '@deepseek-ai/dsh-api-workspace-controller'
import type { PromptContentPart, SessionAddress, SessionRequestId, SessionSummary } from '@deepseek-ai/dsh-api-session-controller/types'
import type { ConnectionFetchMethod } from '@deepseek-ai/dsh-client-connection'
import { SessionId } from '@deepseek-ai/dsh-session/types'
import type { Workspace, WorkspaceId } from '@deepseek-ai/dsh-workspace'
import { createNodEvents } from './events.ts'
import { object, string, transcript } from './transcript.ts'

class HttpError extends Error {
  constructor(readonly status: number, message: string) { super(message) }
}
function required(value: unknown, label: string, limit = 512) {
  if (typeof value !== 'string' || !value.trim() || value.length > limit) throw new HttpError(400, 'Invalid ' + label + '.')
  return value
}
function requestId(value: unknown) {
  const id = required(value, 'message id', 128)
  if (!/^[\w.:-]+$/u.test(id)) throw new HttpError(400, 'Invalid message id.')
  return id as SessionRequestId
}

export function installNodChat(ctx: Context, primary: (workspace: WorkspaceId) => Promise<SessionId>) {
  const events = createNodEvents(ctx)
  const creating = new Map<string, Promise<SessionId>>()
  const pendingIds = () => new Set(events.pending.keys())
  const pageSize = 80
  type Action = (request: Request, url: URL, body: Record<string, unknown>) => Promise<unknown>
  function mount(path: string, methods: ConnectionFetchMethod[], action: Action) {
    ctx.effect(() => ctx.connection.fetch.register({ path, methods, requestBody: 'buffered', async fetch(request) {
      try {
        let body: Record<string, unknown> = {}
        if (request.method === 'POST' && request.body) {
          if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) throw new HttpError(415, 'Expected JSON.')
          try { body = object(await request.json()) } catch { throw new HttpError(400, 'Invalid JSON.') }
        }
        const value = await action(request, new URL(request.url), body)
        return value instanceof Response ? value : Response.json(value, { headers: { 'cache-control': 'no-store' } })
      } catch (error) {
        const code = error instanceof HttpError ? error.status : string(object(error).code)
        const status = typeof code === 'number' ? code : code.includes('not-found') ? 404 : code.includes('unavailable') || code.includes('conflict') ? 409 : code.includes('invalid') || code.includes('bad-request') ? 400 : 500
        return Response.json({ error: error instanceof Error ? error.message : 'Harness request failed.' }, { status })
      }
    } }))
  }
  async function workspace(request: Request, url: URL) {
    const id = url.searchParams.get('workspace') ?? request.headers.get('x-nod-workspace')
    if (id) {
      const item = ctx.workspaceRegistry.get(id as WorkspaceId)
      if (!item) throw new HttpError(404, 'Workspace not found.')
      return item
    }
    const first = ctx.workspaceRegistry.list()[0]
    if (first) return first
    let result: Workspace | undefined
    try {
      const initial = await ctx.workspaceController.initializeDefault(request.signal)
      result = initial && ctx.workspaceRegistry.get(initial.workspace.workspaceId)
    } catch (error) {
      request.signal.throwIfAborted()
      const failure = object(error)
      const native = object(failure.cause)
      const missingXdg = failure.code === 'ENOENT' && (failure.path === 'xdg-user-dir' || native.path === 'xdg-user-dir')
      if (process.platform !== 'linux' || !(missingXdg || error instanceof Error && error.message === 'system Documents directory is unavailable')) throw error
      // Headless Linux may not install xdg-user-dir or enable Documents. Keep the native
      // first-use rules (including deleted registrations and concurrent initializers).
      result = await ctx.workspaceRegistry.initializeDefault(async () => join(homedir(), 'Documents', 'deepseek-harness', 'default-workspace'))
    }
    if (!result) throw new HttpError(409, 'Create a workspace in Harness to open NOD.')
    return result
  }
  async function target(ws: Workspace, id: unknown, signal: AbortSignal): Promise<{ id: SessionId; address: SessionAddress }> {
    const home = await primary(ws.id)
    const key = id ? SessionId(required(id, 'session')) : home
    if (ctx.workspaceRegistry.archivedSessionIds.includes(key)) throw new HttpError(404, 'Session is archived.')
    if (key === home || ws.sessionIds.includes(key)) return { id: key, address: { kind: 'session', sessionId: key } }
    const row = (await ctx.sessionController.list({}, signal)).items.find(item => item.sessionId === key)
    if (row?.origin === 'subagent' && row.parentSessionId && (row.parentSessionId === home || ws.sessionIds.includes(row.parentSessionId))) {
      return { id: key, address: { kind: 'subagent', parentSessionId: row.parentSessionId, childSessionId: key, mode: 'unknown' } }
    }
    throw new HttpError(404, 'Task is not part of this workspace.')
  }
  function liveTask(row: SessionSummary, history?: ReturnType<typeof transcript>) {
    const last = history?.turns.at(-1)
    const completed = last?.status === 'succeeded' || last?.status === 'failed' || last?.status === 'cancelled'
    const title = string(row.projections?.values.title) || history?.messages.find(m => m.role === 'user')?.text.slice(0, 100) || row.sessionId
    const denied = history?.messages.findLast(m => m.approval?.state === 'pending')
    const status = denied ? 'needs_you' : row.running || last?.status === 'running' ? 'working' : last?.status === 'failed' ? 'failed'
      : last?.status === 'cancelled' ? 'cancelled' : completed ? 'done' : 'queued'
    return { id: row.sessionId, title, status, doneWhen: '', now: history?.commands.findLast(c => c.state === 'running')?.command ?? '',
      result: history?.lastError || history?.messages.findLast(m => m.role === 'assistant' && !m.approval)?.text || '',
      question: denied?.text ?? null, waitingFor: [], nextCheck: null, createdAt: history?.opened || new Date(row.updatedAt).toISOString(),
      updatedAt: new Date(row.updatedAt).toISOString(), closedAt: completed ? last.finishedAt ?? null : null }
  }
  async function read(address: SessionAddress, id: SessionId, signal: AbortSignal, beforeSeq?: number, maxMessages = pageSize) {
    const page = await ctx.sessionController.page({ address, maxMessages, ...(beforeSeq === undefined ? {} : { beforeSeq }) }, signal)
    return { ...transcript(page.records, id, pendingIds()), more: page.hasMore, firstSeq: page.records[0]?.event.seq }
  }
  async function listTasks(ws: Workspace, signal: AbortSignal) {
    const home = await primary(ws.id)
    const rows = (await ctx.sessionController.list({}, signal)).items.filter(row => row.sessionId !== home && !row.blank
      && !ctx.workspaceRegistry.archivedSessionIds.includes(row.sessionId)
      && (ws.sessionIds.includes(row.sessionId) || row.origin === 'subagent' && row.parentSessionId && ws.sessionIds.includes(row.parentSessionId)))
    const tasks = []
    // Keep cold Session reads sequential and release each lease before opening the next one.
    for (const row of rows) {
      signal.throwIfAborted()
      const address: SessionAddress = row.origin === 'subagent' && row.parentSessionId
        ? { kind: 'subagent', parentSessionId: row.parentSessionId, childSessionId: row.sessionId, mode: 'unknown' }
        : { kind: 'session', sessionId: row.sessionId }
      tasks.push(liveTask(row, await read(address, row.sessionId, signal, undefined, 4)))
    }
    return tasks
  }
  const routeScope = async (request: Request, url: URL, id?: unknown) => {
    const ws = await workspace(request, url)
    return { ws, ...await target(ws, id ?? url.searchParams.get('threadId'), request.signal) }
  }
  mount('/api/workspaces', ['GET'], async (request, url) => {
    const ws = await workspace(request, url)
    return { workspaces: ctx.workspaceRegistry.list().map(({ id, path, title }) => ({ id, path, title })), defaultWorkspaceId: ws.id }
  })
  let catalogCache: { at: number; read: ReturnType<typeof ctx.sessionController.modelCatalog> } | undefined
  function catalog() {
    if (!catalogCache || Date.now() - catalogCache.at > 15000) {
      const read = ctx.sessionController.modelCatalog()
      catalogCache = { read, at: Date.now() }
      void read.catch(() => { if (catalogCache?.read === read) catalogCache = undefined })
    }
    return catalogCache.read
  }
  mount('/api/models/catalog', ['GET'], () => catalog())
  mount('/api/models/selection', ['POST'], async (request, url, body) => {
    const { id } = await routeScope(request, url, body.threadId)
    const response = await ctx.sessionController.selectModel({ sessionId: id, provider: required(body.connectionId, 'provider'),
      model: required(body.modelId, 'model'), ...(body.effort ? { reasoningEffort: required(body.effort, 'effort') } : {}) })
    catalogCache = undefined
    events.refresh(id)
    return response
  })
  mount('/api/state', ['GET'], async (request, url) => {
    const { ws, id, address } = await routeScope(request, url)
    const [page, models, projections, tasks] = await Promise.all([read(address, id, request.signal), catalog(),
      ctx.sessionController.projections({ sessionId: id }, request.signal), listTasks(ws, request.signal)])
    const selection = projections?.values.modelSelection?.next ?? models.default
    const running = page.turns.filter(t => t.status === 'running' || t.status === 'queued')
    const tool = page.commands.findLast(c => c.state === 'running')
    const activity = running.map(turn => ({ turnId: turn.id, taskId: null, title: tool?.command ?? null, step: tool?.command ?? null,
      site: null, since: turn.createdAt, doing: tool ? 'tool' : turn.status === 'queued' ? 'queued' : 'model',
      quietSince: page.lastAt, ...(tool ? { tool: tool.command } : {}) }))
    const delegatedApprovals = [...events.pending.values()].filter(item => item.home === id && item.thread !== id)
      .map(item => ({ ...item.message, work: { kind: 'task', id: item.thread, title: tasks.find(t => t.id === item.thread)?.title ?? item.thread } }))
    return { threadId: id, messages: [...page.messages, ...delegatedApprovals], turns: page.turns,
      tasks, activity, hasEarlierMessages: page.more,
      configuration: { provider: selection.provider, model: selection.model,
        llmReady: models.groups.some(group => group.id === selection.provider && group.models.some(model => model.id === selection.model)),
        modelReconnect: false, integrationsReady: false, conversationResetEnabled: false } }
  })
  mount('/api/events', ['GET'], async (request, url) => {
    const { address, id } = await routeScope(request, url)
    return events.connect(address, id, request)
  })
  async function send(id: SessionId, body: Record<string, unknown>, signal: AbortSignal) {
    const rid = requestId(body.clientMessageId)
    const text = string(body.text)
    const files: unknown = body.attachmentIds ?? []
    if (!Array.isArray(files) || files.length > 16) throw new HttpError(400, 'Invalid file receipts.')
    if (text.length > 1000000 || (!text.trim() && !files.length)) throw new HttpError(400, 'Enter a message or attach a file.')
    const content: PromptContentPart[] = text.trim() ? [{ type: 'text', text }] : []
    type Receipt = Extract<PromptContentPart, { type: 'file' }>['receiptId']
    for (const file of files) content.push({ type: 'file', receiptId: required(file, 'file receipt', 256) as Receipt })
    await ctx.sessionController.prompt({ sessionId: id, requestId: rid, mode: 'queue', content }, signal)
    return { threadId: id, turnId: id + ':queued:' + rid, messageId: rid, messageText: text }
  }
  async function findPage(address: SessionAddress, id: SessionId, signal: AbortSignal, messageId: string) {
    let before: number | undefined
    while (true) {
      signal.throwIfAborted()
      const page = await read(address, id, signal, before)
      if (!messageId || page.messages.some(message => message.id === messageId)) return page
      if (!page.more || page.firstSeq === undefined || page.firstSeq === before) throw new HttpError(404, 'Message not found.')
      before = page.firstSeq
    }
  }
  mount('/api/messages', ['GET', 'POST'], async (request, url, body) => {
    const { address, id } = await routeScope(request, url, body.threadId)
    if (request.method === 'GET') {
      const cursor = url.searchParams.get('beforeId') ?? ''
      let page = await findPage(address, id, request.signal, cursor)
      if (cursor) {
        const seq = page.positions.get(cursor)
        if (seq !== undefined) page = await read(address, id, request.signal, seq)
      }
      return { messages: page.messages.filter(m => m.id !== cursor), hasMore: page.more }
    }
    if (body.approvalAnswer !== undefined) {
      const answer = object(body.approvalAnswer)
      const approvalId = required(answer.approvalId, 'approval id')
      const pending = events.pending.get(approvalId)
      if (typeof answer.approved !== 'boolean' || body.replyToMessageId !== approvalId || (!pending || pending.thread !== id && pending.home !== id)) {
        throw new HttpError(409, 'This approval is no longer available.')
      }
      const messageId = requestId(body.clientMessageId)
      pending.decide(answer.approved ? 'allowed-once' : 'rejected')
      return { threadId: id, turnId: approvalId, messageId, messageText: string(body.text) }
    }
    if (body.replyToMessageId) {
      const replyId = required(body.replyToMessageId, 'reply id')
      const page = await findPage(address, id, request.signal, replyId)
      const message = page.messages.find(m => m.id === replyId)
      if (!message) throw new HttpError(404, 'The reply is unavailable in this conversation.')
      // Represent the quoted reference in the real model input; it must survive cache reuse and reconnect.
      return send(id, { ...body, text: '> ' + message.text.slice(0, 4000).replaceAll('\n', '\n> ') + '\n\n' + string(body.text) }, request.signal)
    }
    return send(id, body, request.signal)
  })
  mount('/api/messages/search', ['GET'], async (request, url) => {
    const { id, address } = await routeScope(request, url)
    const query = string(url.searchParams.get('q')).trim().slice(0, 512).toLowerCase()
    const matches = []
    let before: number | undefined
    while (query) {
      request.signal.throwIfAborted()
      const page = await read(address, id, request.signal, before)
      for (const message of page.messages.reverse()) {
        const offset = message.text.toLowerCase().indexOf(query)
        if (offset >= 0) matches.push({ ...message, snippet: message.text.slice(Math.max(0, offset - 50), offset + query.length + 70) })
        if (matches.length === 30) return matches
      }
      if (!page.more || page.firstSeq === undefined || page.firstSeq === before) break
      before = page.firstSeq
    }
    return matches
  })
  mount('/api/messages/around', ['GET'], async (request, url) => {
    const { id, address } = await routeScope(request, url)
    return (await findPage(address, id, request.signal, required(url.searchParams.get('id'), 'message'))).messages
  })
  mount('/api/thread/stop', ['POST'], async (request, url, body) => {
    const { id } = await routeScope(request, url, body.threadId)
    return ctx.sessionController.cancel({ sessionId: id })
  })
  mount('/api/tasks', ['GET', 'POST'], async (request, url, body) => {
    const ws = await workspace(request, url)
    if (request.method === 'GET') return listTasks(ws, request.signal)
    const prompt = required(body.prompt, 'task instructions', 1000000)
    const rid = requestId(body.clientMessageId)
    const title = required(body.title ?? prompt.slice(0, 100), 'task title', 160)
    const id = SessionId('nod-task-' + createHash('sha256').update(ws.id + '\0' + rid).digest('hex').slice(0, 32))
    let operation = creating.get(id)
    if (!operation) {
      operation = (async () => {
        if (!ws.sessionIds.includes(id)) {
          const created = await ctx.sessionController.create({ sessionId: id, workspaceId: ws.id })
          if (created.sessionId !== id) throw new HttpError(409, 'Could not reserve the task session.')
        }
        if (ctx.workspaceRegistry.archivedSessionIds.includes(id)) throw new HttpError(409, 'Task is archived.')
        await ctx.sessionController.rename({ sessionId: id, title })
        await send(id, { clientMessageId: rid, text: prompt }, request.signal)
        return id
      })().finally(() => creating.delete(id))
      creating.set(id, operation)
    }
    await operation
    events.refresh()
    const task = (await listTasks(ws, request.signal)).find(item => item.id === id)
    if (!task) throw new HttpError(409, 'Task session was created but is not yet available.')
    return { task }
  })
  async function taskScope(request: Request, url: URL) {
    const ws = await workspace(request, url)
    const key = required(url.searchParams.get('id'), 'task')
    if (key === await primary(ws.id)) throw new HttpError(400, 'The primary conversation is not a task.')
    return target(ws, key, request.signal)
  }
  mount('/api/task', ['GET'], async (request, url) => {
    const { address, id } = await taskScope(request, url)
    const [history, list] = await Promise.all([read(address, id, request.signal), ctx.sessionController.list({}, request.signal)])
    const row = list.items.find(item => item.sessionId === id)
    if (!row) throw new HttpError(404, 'Task not found.')
    return { task: liveTask(row, history), events: history.commands.map(c => ({ id: c.id, type: 'tool', summary: c.command,
      site: null, runId: null, parentRunId: null, createdAt: c.startedAt })) }
  })
  mount('/api/task/commands', ['GET'], async (request, url) => {
    const { address, id } = await taskScope(request, url)
    return { commands: (await read(address, id, request.signal)).commands }
  })
  mount('/api/task/rename', ['POST'], async (request, url, body) => {
    const { id } = await taskScope(request, url)
    const result = await ctx.sessionController.rename({ sessionId: id, title: required(body.title, 'task title', 160) })
    events.refresh()
    return result
  })
  mount('/api/task/stop', ['POST'], async (request, url) => {
    const { id } = await taskScope(request, url)
    return ctx.sessionController.cancel({ sessionId: id })
  })
}
