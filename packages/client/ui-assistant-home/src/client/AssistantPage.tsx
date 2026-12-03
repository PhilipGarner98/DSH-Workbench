/** Workspace assistants, independent Session tasks and each assistant's delegated work. */
import { useState } from 'react'
import type { WorkspaceId, WorkspaceView } from '@deepseek-ai/dsh-api-workspace-controller/client'
import type { SessionTarget } from '@deepseek-ai/dsh-api-session-controller/client'
import { Button, IconSparkleRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { SessionStatus } from '@deepseek-ai/dsh-client-ui-session-status/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type {} from '@deepseek-ai/dsh-subagent/client'
import { SessionId } from '@deepseek-ai/dsh-session/types'
import { assistantId } from '../protocol.ts'
import type { AssistantKey } from './locales.ts'
import css from './AssistantPage.module.css'

export interface Actions {
  openPrimary(workspace: WorkspaceId, restore: boolean): Promise<void>
  newTask(workspace: WorkspaceId): Promise<void>
  openSession(target: SessionTarget): void
  loadDelegates(sessionId: SessionId): Promise<void>
}

type PageProps = PropsRuntime<'main'> & PropsLocale<'assistantHome'> & InjectFace<Actions>

function statusLabel(status: SessionStatus | undefined, running: boolean): AssistantKey {
  if (status?.pendingInteraction) return 'waiting'
  if (status?.running ?? running) return 'running'
  if (status?.completionFailed) return 'error'
  return status?.completionUnread ? 'unread' : 'idle'
}

/** Render the assistant's sidebar launcher in the native panel list.
 * @param props - sidebar-provided icon dimensions.
 * @returns the navigation icon.
 */
export function AssistantIcon({ size }: PropsRuntime<'sidebar.panellist'>) {
  return <IconSparkleRegular size={size} />
}

/** Render one assistant launch point for every registered Workspace.
 * @param props - panel hooks, navigation and localized labels.
 * @returns the assistant page.
 */
export function AssistantPage(props: PageProps) {
  const { t, useWorkspaces } = props
  const workspaces = useWorkspaces(state => state)
  return <main className={css.page}><div className={css.content}>
    <h1>{t('panel')}</h1>
    {workspaces.state === 'error' && <p role="alert">{t('failed')}</p>}
    {workspaces.items.length === 0 && workspaces.state !== 'error'
      && <p>{t(workspaces.state === 'loading' ? 'loading' : 'noWorkspaces')}</p>}
    {workspaces.items.map(workspace => <WorkspaceAssistant key={workspace.workspaceId} {...props} workspace={workspace} />)}
  </div></main>
}

function WorkspaceAssistant({
  workspace, useSessions, useSessionStatus, useWorkspaces, useWorkspaceAccess, useSessionAccess,
  t, openPrimary, newTask, openSession, loadDelegates,
}: PageProps & { workspace: WorkspaceView }) {
  const home = SessionId(assistantId(workspace.workspaceId))
  const list = useSessions(state => state)
  const statuses = useSessionStatus(state => state)
  const archived = useWorkspaces(state => state.archivedSessionIds)
  const isArchived = archived.includes(home)
  const canCreate = useWorkspaceAccess(workspace.workspaceId, 'session/create')
  const canRestore = useSessionAccess(home, 'workspace/unarchiveSession')
  const homeExists = workspace.sessionIds.includes(home)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const [expanded, setExpanded] = useState(false)
  const act = async (operation: () => Promise<void>) => {
    setBusy(true)
    setError(undefined)
    try { await operation() }
    catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)) }
    finally { setBusy(false) }
  }
  const tasks = workspace.sessionIds.flatMap((id) => {
    const row = list.byId[id]
    return id !== home && !archived.includes(id) && row && row.origin !== 'subagent' && !row.blank ? [row] : []
  })
  const projection = list.projectionsBySession[home]
  const delegates = projection?.values.subagentCatalog ?? []
  return <section className={css.workspace}>
    <header className={css.header}><div><h2>{workspace.title}</h2><p className={css.path}>{workspace.path}</p></div>
      <div className={css.actions}>
        {(isArchived ? canRestore : (homeExists || canCreate)) && <Button variant="primary" disabled={busy}
          onClick={() => { void act(() => openPrimary(workspace.workspaceId, isArchived)) }}>{t(isArchived ? 'restore' : 'primary')}</Button>}
        {canCreate && <Button variant="outline" disabled={busy}
          onClick={() => { void act(() => newTask(workspace.workspaceId)) }}>{t('newTask')}</Button>}
      </div>
    </header>
    {error && <p role="alert">{error}</p>}
    <h3>{t('taskSessions')}</h3>
    {tasks.length === 0 && <p>{t('noTasks')}</p>}
    {tasks.map(row => <button key={row.id} type="button" className={css.row} onClick={() => openSession(row.id)}>
      <span>{row.displayTitle}</span><small>{t(statusLabel(statuses.get(row.id), row.running))}</small>
    </button>)}
    {homeExists && !isArchived && <details onToggle={(event) => {
      const open = event.currentTarget.open
      setExpanded(open)
      if (open) void act(() => loadDelegates(home))
    }}>
      <summary>{t('delegated')}</summary>
      {expanded && (!projection || projection.state === 'loading') && <p>{t('loadingDelegates')}</p>}
      {expanded && projection && projection.state !== 'loading' && projection.state !== 'ready' && <p>{t('delegateError')}</p>}
      {expanded && projection?.state === 'ready' && delegates.length === 0 && <p>{t('noDelegates')}</p>}
      {expanded && delegates.map((entry) => {
        if (entry.mode === 'external') {
          return <div className={css.row} key={entry.id}><span>{entry.label || entry.id}</span><small>{t('external')}</small></div>
        }
        const address = { parentSessionId: home, childSessionId: entry.id, mode: entry.mode }
        const label = statusLabel(statuses.get(entry.id), list.byId[entry.id]?.running ?? false)
        return <button className={css.row} type="button" key={entry.id} onClick={() => openSession(address)}>
          <span>{entry.label || entry.id}</span><small>{t(label)}</small>
        </button>
      })}
    </details>}
  </section>
}
