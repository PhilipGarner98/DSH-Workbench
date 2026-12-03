/** Translate the durable Harness journal into NOD's conversation and activity contracts. */
import type { ImageAttachmentRef, FileAttachmentRef } from '@deepseek-ai/dsh-attachment'
import { nodArtifact } from './attachments.ts'
import type { SessionHistoryRecord } from '@deepseek-ai/dsh-api-session-controller/types'

export function object(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

export function string(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function visibleText(content: unknown): string {
  return Array.isArray(content) ? content.map(object).filter(block => block.type === 'text').map(block => string(block.text)).join('') : ''
}

function artifacts(content: unknown) {
  if (!Array.isArray(content)) return []
  return content.flatMap((block) => {
    const { type, attachment } = object(block)
    if ((type !== 'image' && type !== 'file') || !string(object(attachment).attachmentId)) return []
    return [nodArtifact(attachment as ImageAttachmentRef | FileAttachmentRef)]
  })
}

type TurnStatus = 'running' | 'queued' | 'succeeded' | 'failed' | 'cancelled' | 'waiting'
export interface NodTurn {
  id: string
  status: TurnStatus
  source: 'user'
  createdAt: string
  finishedAt?: string
  error?: string
}
export interface NodApproval {
  id: string
  state: 'pending' | 'done' | 'declined' | 'expired'
  title: string
  app: string
  slug: string
  body?: string
}
export interface NodMessage {
  id: string
  role: 'user' | 'assistant'
  text: string
  attachments: ReturnType<typeof nodArtifact>[]
  createdAt: string
  turnId: string | null
  streamId?: string
  approval?: NodApproval
}
export interface NodCommand {
  id: string
  command: string
  state: 'running' | 'finished' | 'failed' | 'interrupted'
  exitCode: number | null
  output: string
  helper: boolean
  startedAt: string
  finishedAt: string | null
}
export const turnKey = (thread: string, turn: number) => thread + ':turn:' + String(turn)
export const streamKey = (thread: string, turn: number, step: number) => turnKey(thread, turn) + ':step:' + String(step)

/** Interpret only original public user inputs, committed assistant text, tool executions and native permission decisions. */
export function transcript(records: readonly SessionHistoryRecord[], thread: string, pending: ReadonlySet<string> = new Set()) {
  const turns = new Map<string, NodTurn>()
  const messages = new Map<string, NodMessage>()
  const commands = new Map<string, NodCommand>()
  const inbox = new Map<string, { id: string; content: string; createdAt: string }[]>()
  const positions = new Map<string, number>()
  let currentTurn: string | null = null
  let opened = ''
  let lastAt = ''
  let lastError = ''
  for (const { event } of records) {
    const data = object(event.data)
    const at = new Date(event.time).toISOString()
    if (!opened) opened = at
    lastAt = at
    if (typeof data.turn === 'number') currentTurn = turnKey(thread, data.turn)
    if (event.type === 'turn/start' && currentTurn) {
      turns.set(currentTurn, { id: currentTurn, status: 'running', source: 'user', createdAt: at })
    } else if (event.type === 'turn/end' && currentTurn) {
      const turn = turns.get(currentTurn) ?? { id: currentTurn, source: 'user' as const, createdAt: opened }
      const reason = object(data.reason)
      const status = reason.kind === 'error' ? 'failed' : reason.kind === 'aborted' || reason.kind === 'interrupted'
        ? 'cancelled' : reason.kind === 'blocked' ? 'waiting' : 'succeeded'
      const error = string(object(reason.error).message)
      lastError = error
      turns.set(currentTurn, { ...turn, status, finishedAt: at, ...(error ? { error } : {}) })
      for (const entry of commands.values()) {
        if (entry.state === 'running') { entry.state = 'interrupted'; entry.finishedAt = at }
      }
    } else if (event.type === 'agent/inbox/spliced') {
      const target = string(data.target)
      const queue = inbox.get(target) ?? []
      inbox.set(target, queue)
      const inserted = Array.isArray(data.inserted) ? data.inserted.map(object).map(item => ({
        id: string(object(item.source).rpcId), content: visibleText(item.content), createdAt: at,
      })) : []
      queue.splice(Number(data.start), Number(data.removedCount ?? 0), ...inserted)
    } else if (event.type === 'user/message' && event.surfaceOp === 'append') {
      const source = object(data.source)
      if (source.kind !== 'user') continue
      const id = string(source.rpcId) || string(data.id)
      if (!id) continue
      messages.set(id, { id, role: 'user', text: visibleText(data.content), turnId: currentTurn, createdAt: at, attachments: artifacts(data.content) })
      positions.set(id, event.seq)
    } else if (event.type === 'assistant/message' && event.surfaceOp === 'append') {
      const msg = object(data.message)
      const text = visibleText(msg.content)
      const attachments = artifacts(msg.content)
      if (!text && !attachments.length) continue
      const id = string(msg.id) || thread + ':message:' + String(event.seq)
      messages.set(id, { id, role: 'assistant', text, attachments, turnId: currentTurn, createdAt: at,
        streamId: streamKey(thread, Number(data.turn), Number(data.step)) })
      positions.set(id, event.seq)
    } else if (event.type === 'tool/call') {
      const id = string(data.callId)
      commands.set(id, { id, command: string(data.name), state: 'running', exitCode: null,
        output: '', helper: false, startedAt: at, finishedAt: null })
    } else if (event.type === 'tool/result') {
      const result = object(data.message)
      const command = commands.get(string(data.callId) || string(result.toolCallId))
      if (command) {
        command.state = result.isError ? 'failed' : 'finished'
        command.output = visibleText(result.content).slice(0, 32000)
        command.finishedAt = at
      }
    } else if (event.type === 'approval/asked') {
      const id = string(data.id)
      const name = string(data.toolName)
      const body = string(data.reason)
      messages.set(id, { id, role: 'assistant', text: body || name, attachments: [], turnId: currentTurn, createdAt: at,
        approval: { id, state: pending.has(id) ? 'pending' : 'expired', title: name, app: 'DeepSeek Harness', slug: name,
          ...(body ? { body } : {}) } })
      positions.set(id, event.seq)
    } else if (event.type === 'approval/decided') {
      const approval = messages.get(string(data.id))?.approval
      if (approval) approval.state = data.outcome === 'allowed-once' ? 'done' : data.outcome === 'rejected' ? 'declined' : 'expired'
    }
  }
  for (const queue of inbox.values()) {
    for (const input of queue) {
      if (!input.id || messages.has(input.id)) continue
      const id = thread + ':queued:' + input.id
      turns.set(id, { id, status: 'queued', source: 'user', createdAt: input.createdAt })
      messages.set(input.id, { id: input.id, role: 'user', text: input.content, attachments: [],
        turnId: id, createdAt: input.createdAt })
    }
  }
  return { messages: [...messages.values()], turns: [...turns.values()], commands: [...commands.values()],
    positions, opened, lastAt, lastError }
}
