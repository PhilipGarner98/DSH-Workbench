import { randomUUID } from '@deepseek-ai/dsh-util-crypto'
import { lazy, Suspense, useEffect, useLayoutEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Chat } from './web/pages/chat'
import { ChatSkeleton } from './web/components/startup'
import { Sidebar } from './web/components/sidebar'
import { DesktopToolbar } from './web/components/desktop-toolbar'
import { SidebarToggle } from './web/components/sidebar-toggle'
import { ArrowLeft } from './web/components/icons'
import { Button, Loading, Notice } from './web/components/ui'
import { useAppState } from './web/hooks/use-app-state'
import { useChatUnread } from './web/hooks/use-chat-unread'
import { usePageData } from './web/hooks/use-page-data'
import { useSession } from './web/hooks/use-session'
import { initializeTheme } from './web/lib/theme'
import { initializeFocusVisibility } from './web/lib/focus'
import { navigate, subscribeNavigation } from './web/lib/navigation'
import { readUiPreference, writeUiPreference } from './web/lib/ui-preferences'
import { selectWorkspace, setResolvedWorkspace, workspaceSelection } from './routes'
import type { AccountTheme, AccountUser } from './shared/account'
import './styles.css'

const Scheduled = lazy(() => import('./web/pages/tasks').then(module => ({ default: module.Scheduled })))
const Apps = lazy(() => import('./harness-tools').then(module => ({ default: module.HarnessApps })))
const Usage = lazy(() => import('./harness-tools').then(module => ({ default: module.HarnessUsage })))
interface Workspace { id: string; title: string; path: string }
interface WorkspaceList { workspaces: Workspace[]; defaultWorkspaceId: string }
const nativeModels = '/?harness=1&models=1'
const nativeCaption = 'dshDesktopBoot' in window

function Settings({ workspaces, selected, theme, onTheme }: {
  workspaces: Workspace[]
  selected: string
  theme: AccountTheme
  onTheme(theme: AccountTheme): Promise<void>
}) {
  const [error, setError] = useState('')
  return <section className="page workbench-settings">
    <div className="page-title-row"><h1 className="page-title">Settings</h1></div>
    <div className="workbench-setting">
      <label htmlFor="active-workspace">Workspace</label>
      <select id="active-workspace" value={selected} onChange={event => selectWorkspace(event.target.value)}>
        {workspaces.map(w => <option key={w.id} value={w.id}>{w.title || w.path}</option>)}
      </select>
      <small>{workspaces.find(w => w.id === selected)?.path}</small>
    </div>
    <div className="workbench-setting">
      <label htmlFor="appearance">Appearance</label>
      <select id="appearance" value={theme} onChange={async (event) => {
        try { await onTheme(event.target.value as AccountTheme); setError('') }
        catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
      }}>
        <option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option>
      </select>
      {error && <Notice>{error}</Notice>}
    </div>
    <div className="workbench-setting">
      <h2>DeepSeek Harness</h2>
      <div className="workbench-actions">
        <Button asChild variant="outline"><a href={nativeModels}>Models and providers</a></Button>
        <Button asChild variant="outline"><a href="/?harness=1">Open Harness client</a></Button>
      </div>
    </div>
  </section>
}

function WorkSurface({ user, workspaces, selected, theme, onTheme }: {
  user: AccountUser
  workspaces: Workspace[]
  selected: string
  theme: AccountTheme
  onTheme(theme: AccountTheme): Promise<void>
}) {
  const [path, setPath] = useState(location.pathname)
  const [collapsed, setCollapsed] = useState(() => readUiPreference('nod.sidebar') !== 'expanded')
  const [actions, setActions] = useState<HTMLDivElement | null>(null)
  const [titleActions, setTitleActions] = useState<HTMLDivElement | null>(null)
  const [requested, setRequested] = useState<{ id: string; text: string }>()
  const task = new URLSearchParams(location.search).get('threadId')
  const { state, streams, connected, refresh, error } = useAppState(user.id)
  const unread = useChatUnread(user.id, state)
  useLayoutEffect(() => subscribeNavigation(() => setPath(location.pathname)), [])
  useEffect(() => { writeUiPreference('nod.sidebar', collapsed ? 'collapsed' : 'expanded') }, [collapsed])
  useEffect(() => {
    const focus = () => navigate('/')
    window.addEventListener('nod:focus-message', focus)
    return () => window.removeEventListener('nod:focus-message', focus)
  }, [])
  const navigatePage = (destination: string) => {
    // Switching out of a task must also release its EventSource and in-memory draft.
    if (task || destination.startsWith('/settings/models')) location.assign(destination.startsWith('/settings/models') ? nativeModels : destination)
    else navigate(destination)
  }
  const ask = (text: string) => { setRequested({ id: randomUUID(), text }); navigate('/') }
  const waiting = state?.turns.some(turn => turn.status === 'waiting') || state?.tasks?.some(t => t.status === 'needs_you')
  const presence = connected && (waiting ? 'waiting' : state?.activity?.some(a => !a.background) ? 'working' : undefined)
  return <div className={`app-shell ${collapsed ? 'sidebar-collapsed' : ''}`}>
    {nativeCaption && <><div className="desktop-titlebar" aria-hidden="true" /><DesktopToolbar actionsRef={setTitleActions} /></>}
    <a className="skip-link" href="#workspace">Skip to content</a>
    <Sidebar path={path} collapsed={collapsed} unreadCount={unread.count} unreadPending={unread.pending}
      onToggle={() => setCollapsed(!collapsed)} onNavigate={navigatePage} actionsRef={setActions}
      presence={presence || undefined} account={{ onSettings: () => navigatePage('/settings') }} />
    <div className="workspace-frame">
      <SidebarToggle collapsed={collapsed} onToggle={() => setCollapsed(!collapsed)} />
      <div className="workspace-body">
        <main id="workspace" className="main-workspace" tabIndex={-1}>
          {task && path === '/' && <div className="workbench-task-heading">
            <Button asChild variant="ghost" size="sm"><a href="/tasks"><ArrowLeft /> Scheduled</a></Button>
            <span>{state?.tasks?.find(t => t.id === task)?.title ?? 'Task chat'}</span>
          </div>}
          <div className="chat-route" hidden={path !== '/'}>
            {state ? <Chat state={state} ownerId={user.id} streams={streams} connected={connected} refresh={refresh}
              readCursor={unread.cursor} readUnavailable={unread.unavailable} onReadLatest={unread.markRead}
              visible={path === '/'} requestedMessage={requested} onRequestHandled={() => setRequested(undefined)}
              toolbarActions={nativeCaption ? titleActions : window.matchMedia('(max-width:640px)').matches ? actions : null} />
              : error ? <div className="initial-loading"><Notice>{error}</Notice>
                <Button variant="outline" onClick={() => void refresh()}>Try again</Button></div> : <ChatSkeleton />}
          </div>
          <Suspense fallback={<Loading />}>
            {path === '/tasks' && <Scheduled onAsk={ask} activity={connected ? state?.activity : undefined}
              onOpenTask={id => location.assign('/?threadId=' + encodeURIComponent(id))} />}
            {path === '/apps' && <Apps />}
            {path === '/usage' && <Usage />}
            {!['/', '/tasks', '/apps', '/usage', '/settings'].includes(path) && <section className="empty-state">
              <h1>This page isn’t here.</h1><Button variant="outline" onClick={() => navigatePage('/')}>Back to chat</Button>
            </section>}
            {path === '/settings' && <Settings workspaces={workspaces} selected={selected} theme={theme} onTheme={onTheme} />}
          </Suspense>
          {state && (error || !connected) && <div className="connection-notice"><Notice kind={error ? 'error' : 'info'}>{error || 'Reconnecting…'}</Notice></div>}
        </main>
      </div>
    </div>
  </div>
}

function WorkspaceHost({ user, theme, onTheme }: {
  user: AccountUser
  theme: AccountTheme
  onTheme(theme: AccountTheme): Promise<void>
}) {
  const list = usePageData<WorkspaceList>('/api/workspaces')
  const selected = list.data?.workspaces.find(w => w.id === workspaceSelection())?.id ?? list.data?.defaultWorkspaceId
  useLayoutEffect(() => {
    if (!selected) return
    const url = new URL(location.href)
    if (url.searchParams.has('workspace') && url.searchParams.get('workspace') !== selected) {
      url.searchParams.set('workspace', selected)
      history.replaceState(history.state, '', url.href)
    }
    setResolvedWorkspace(selected)
  }, [selected])
  if (!list.data && !list.error) return <Loading label="Opening Nod…" />
  if (!list.data || !selected)
    return <main className="initial-loading"><Notice>{list.error || 'The Harness workspace could not be opened.'}</Notice>
      <Button variant="outline" onClick={() => void list.refresh()}>Try again</Button></main>
  return <WorkSurface user={user} selected={selected} workspaces={list.data.workspaces} theme={theme} onTheme={onTheme} />
}

function App() {
  const session = useSession()
  if (session.loading) return <Loading label="Opening Nod…" />
  const account = session.session
  if (!account?.user || !account.settings)
    return <main className="initial-loading"><Notice>{session.error || 'The Harness host could not be opened.'}</Notice>
      <Button variant="outline" onClick={() => void session.refresh()}>Try again</Button></main>
  return <WorkspaceHost key={session.epoch} user={account.user} theme={account.settings.theme}
    onTheme={theme => session.update({ theme })} />
}

initializeTheme()
if (nativeCaption) document.documentElement.dataset.desktop = 'true'
initializeFocusVisibility()
if (location.pathname === '/settings/models') location.replace(nativeModels)
else if (!['/','/index.html','/settings','/tasks','/apps','/usage'].includes(location.pathname)) location.replace('/')
else {
  if (location.pathname === '/index.html') history.replaceState(null, '', '/' + location.search + location.hash)
  const root = document.getElementById('root')
  if (!root) throw new Error('Nod: root element is missing')
  createRoot(root).render(<App />)
}
