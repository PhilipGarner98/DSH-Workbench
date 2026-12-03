/** NOD's event channel follows the same gap-free journal as the built-in desktop client. */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-session-controller'
import type { SessionAddress } from '@deepseek-ai/dsh-api-session-controller/types'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type {} from '@deepseek-ai/dsh-user-approval'
import { assistantId } from '../protocol.ts'
import { object, streamKey, string, turnKey, type NodMessage } from './transcript.ts'

export function createNodEvents(ctx: Context) {
  const life = new AbortController()
  const viewers = new Map<string, Set<() => void>>()
  const pending = new Map<string, { thread: string; home: string | undefined; message: NodMessage; decide: (outcome: 'allowed-once' | 'rejected' | 'cancelled') => void }>()
  const refresh = (id?: string) => {
    if (id) { for (const listener of viewers.get(id) ?? []) listener(); return }
    for (const listeners of viewers.values()) for (const listener of listeners) listener()
  }
  ctx.effect(() => () => { life.abort() })
  ctx.on('schedule/changed', () => refresh(), { global: true })
  const asked = new Map<string, Map<string, string>>()
  ctx.on('session/event', (session, event) => {
    if (event.type === 'session/title' || event.type === 'turn/start' || event.type === 'turn/end') refresh()
    // The audit id is generated when the Host writes approval/asked and is not on the answerer request.
    if (event.type === 'approval/asked') {
      const bySession = asked.get(session.id) ?? new Map()
      bySession.set(event.data.callId ?? event.data.toolName, event.data.id)
      asked.set(session.id, bySession)
    } else if (event.type === 'approval/decided') {
      const bySession = asked.get(session.id)
      for (const [key, id] of bySession ?? []) if (id === event.data.id) bySession?.delete(key)
      if (!bySession?.size) asked.delete(session.id)
    }
  }, { global: true })
  ctx.on('approval/request', (request, next) => {
    const thread = request.agent.session.id
    const id = asked.get(thread)?.get(request.callId ?? request.toolName)
    if (!id || pending.has(id)) return next()
    const parent = request.agent.session.header.parentSession
    const ws = ctx.workspaceRegistry.list().find(item => item.sessionIds.includes(thread) || parent && item.sessionIds.includes(parent))
    const home = ws ? assistantId(ws.id) : undefined
    const managed = thread === home || thread.startsWith('nod-task-') || parent === home && parent !== undefined || parent?.startsWith('nod-task-')
    if (!managed && !viewers.get(thread)?.size) return next()
    const signal = request.signal ? AbortSignal.any([request.signal, life.signal]) : life.signal
    if (signal.aborted) return Promise.resolve('cancelled' as const)
    return new Promise<'allowed-once' | 'rejected' | 'cancelled'>((resolve) => {
      const abort = () => decide('cancelled')
      const decide = (outcome: 'allowed-once' | 'rejected' | 'cancelled') => {
        signal.removeEventListener('abort', abort)
        pending.delete(id)
        resolve(outcome)
        refresh()
      }
      const reason = request.reason || request.toolName
      const message: NodMessage = { id, role: 'assistant', text: reason, turnId: null, attachments: [], createdAt: new Date().toISOString(),
        approval: { id, title: request.toolName, state: 'pending', app: 'DeepSeek Harness', slug: request.toolName, body: reason } }
      pending.set(id, { thread, home, decide, message })
      signal.addEventListener('abort', abort, { once: true })
      refresh()
    })
  }, { global: true, prepend: true })

  function connect(address: SessionAddress, thread: SessionId, request: Request) {
    const stop = new AbortController()
    const signal = AbortSignal.any([request.signal, life.signal, stop.signal])
    const encoder = new TextEncoder()
    let cancelled = false
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        const push = (value: object) => {
          if (signal.aborted) return
          // Slow readers reconnect to a fresh durable snapshot without accumulating an unbounded token queue.
          if ((controller.desiredSize ?? 0) < -512) { stop.abort(); return }
          controller.enqueue(encoder.encode('data: ' + JSON.stringify(value) + '\n\n'))
        }
        let timer: ReturnType<typeof setTimeout> | undefined
        const update = () => { timer ??= setTimeout(() => { timer = undefined; push({ type: 'refresh' }) }, 60) }
        const listeners = viewers.get(thread) ?? new Set()
        listeners.add(update)
        viewers.set(thread, listeners)
        push({ type: 'refresh' })
        const keepalive = setInterval(() => { if (!signal.aborted) controller.enqueue(encoder.encode(': heartbeat\n\n')) }, 20000)
        void (async () => {
          let current: { turnId: string; streamId: string } | undefined
          const delta = (text: string, done = false) => {
            if (current) push({ type: 'delta', threadId: thread, ...current, text, ...(done ? { done } : {}) })
          }
          try {
            for await (const event of ctx.sessionController.follow({ address, maxMessages: 1, assistantStream: true }, signal)) {
              if (signal.aborted) break
              if (event.type === 'snapshot') {
                const attempt = event.assistantStream?.activeAttempt
                if (attempt) {
                  current = { turnId: turnKey(thread, attempt.turn), streamId: streamKey(thread, attempt.turn, attempt.step) }
                  const text = attempt.stream.map(object).flatMap((record) => {
                    if (record.type === 'text-chunks' && Array.isArray(record.texts)) return record.texts.map(string)
                    const chunk = object(record.chunk)
                    return chunk.type === 'text-delta' ? [string(chunk.text)] : []
                  }).join('')
                  push({ type: 'stream-snapshot', threadId: thread, ...current, text })
                }
              } else if (event.type === 'assistant-stream') {
                const frame = event.frame
                if (frame.type === 'start') current = { turnId: turnKey(thread, frame.turn), streamId: streamKey(thread, frame.turn, frame.step) }
                if (frame.type === 'chunk') {
                  const part = object(frame.chunk)
                  if (part.type === 'text-delta') delta(string(part.text))
                }
                if (frame.type === 'end') {
                  if (frame.outcome.kind === 'abandoned') delta('', true)
                  current = undefined
                  update()
                }
              } else if (['user/message', 'agent/inbox/spliced', 'assistant/message', 'turn/start', 'turn/end', 'tool/call',
                'tool/result', 'approval/asked', 'approval/decided', 'model/selection'].includes(event.event.type)) update()
            }
          } catch {
            // Closing the connection lets EventSource reconnect and reread the durable history.
          } finally {
            clearInterval(keepalive)
            clearTimeout(timer)
            listeners.delete(update)
            if (listeners.size === 0) viewers.delete(thread)
            if (!cancelled) controller.close()
          }
        })()
      },
      cancel() { cancelled = true; stop.abort() },
    })
    return new Response(body, { headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', 'x-accel-buffering': 'no' } })
  }
  return { connect, refresh, pending }
}
