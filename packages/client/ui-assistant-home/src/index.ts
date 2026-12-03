/** Open a Workspace's persistent assistant through the standard Harness Session and Workspace owners. */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-session-controller'
import type {} from '@deepseek-ai/dsh-client-connection'
import type {} from '@deepseek-ai/dsh-session-persistence'
import { SessionId } from '@deepseek-ai/dsh-session/types'
import type { WorkspaceId } from '@deepseek-ai/dsh-workspace'
import { installNodDelegation } from './nod/delegation.ts'
import { installNodChat } from './nod/routes.ts'
import { installNodServices } from './nod/services.ts'
import { ASSISTANT_CHANNEL, assistantId } from './protocol.ts'

export const name = 'ui-assistant-home'
export const inject = ['connection', 'sessionController', 'sessionPersistence', 'sessions', 'workspaceRegistry', 'workspaceController']

/** Register the authenticated operation and serialize first use across all connected desktops.
 * @param ctx - Host services that own durable history, directory membership and Session activation.
 */
export function apply(ctx: Context): void {
  const opening = new Map<string, Promise<SessionId>>()
  ctx.effect(() => async () => { await Promise.allSettled(opening.values()) })

  async function resolve(workspaceId: WorkspaceId): Promise<SessionId> {
    const workspace = ctx.workspaceRegistry.get(workspaceId)
    if (!workspace) throw new Error('Workspace no longer exists.')
    const sessionId = SessionId(assistantId(workspaceId))
    if (ctx.workspaceRegistry.archivedSessionIds.includes(sessionId)) {
      throw new Error('Restore the archived assistant before opening it.')
    }
    if (workspace.sessionIds.includes(sessionId)) return sessionId
    // Recover a Session published before a failed Workspace attachment without forking its history.
    if (ctx.sessions.get(sessionId) || await ctx.sessionPersistence.stat(sessionId)) {
      await workspace.attachSession(sessionId)
      return sessionId
    }
    const created = await ctx.sessionController.create({ workspaceId, sessionId })
    if (created.sessionId !== sessionId) throw new Error('Could not claim the assistant session for this workspace.')
    await ctx.sessionController.rename({ sessionId, title: 'Assistant' })
    return sessionId
  }

  function open(workspace: WorkspaceId): Promise<SessionId> {
    let pending = opening.get(workspace)
    if (!pending) {
      pending = resolve(workspace).finally(() => { opening.delete(workspace) })
      opening.set(workspace, pending)
    }
    return pending
  }

  installNodDelegation(ctx)
  installNodChat(ctx, open)
  installNodServices(ctx)

  ctx.connection.rpc.handle(ASSISTANT_CHANNEL, async (method, payload, signal, peer) => {
    if (peer.principal.kind !== 'owner' || method !== 'open') {
      return { ok: false, error: { code: 'assistant/forbidden', message: 'Assistant home requires owner access.', details: {} } }
    }
    if (typeof payload !== 'string' || payload.length === 0 || payload.length > 256) {
      return { ok: false, error: { code: 'assistant/workspace', message: 'Choose a workspace.', details: {} } }
    }
    try {
      signal.throwIfAborted()
      return { ok: true, value: await open(payload as WorkspaceId) }
    } catch (error) {
      if (signal.aborted) throw error
      return { ok: false, error: { code: 'assistant/open', message: error instanceof Error ? error.message : String(error), details: {} } }
    }
  })
}
