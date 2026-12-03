import { useEffect, useRef, useState } from 'react'
import type { AccountTheme, AccountPreferences } from './shared/account'
import type { AppState } from './shared/contracts'
import { selectWorkspace } from './routes'
import { BrowserNotificationSettings } from './web/components/browser-notifications'
import { GeneralPreferences } from './web/components/settings-preferences'
import { ArrowLeft } from './web/components/icons'
import { Button, Loading, Notice, Switch } from './web/components/ui'
import { usePageData } from './web/hooks/use-page-data'
import { errorMessage } from './web/lib/api'
import { guardNavigation } from './web/lib/navigation'
import { savePreferences } from './web/lib/preferences'
import { settingsSections } from './web/lib/settings-sections'
import { ContextSettings, ModelSettings, RuntimeFields } from './settings-runtime'
import { VoiceSettings } from './settings-voice'

interface Props {
  path: string
  ownerId: string
  theme: AccountTheme
  workspaces: { id: string; title: string; path: string }[]
  selected: string
  state: AppState | null
  onTheme(theme: AccountTheme): Promise<void>
  refresh(): Promise<unknown>
  navigate(path: string): void
  onBack(): void
}

function QuietHours() {
  const page = usePageData<AccountPreferences>('/api/preferences')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const saved = page.data
  async function change(values: Partial<AccountPreferences>) {
    setBusy(true)
    setError('')
    try { await savePreferences(values) }
    catch (cause) { setError(errorMessage(cause)) }
    finally { setBusy(false) }
  }
  if (!saved) return page.error ? <Notice>{page.error}</Notice> : <Loading />
  return <section className="account-region">
    <div className="account-preference-row"><span>Quiet hours</span>
      <Switch aria-label="Quiet hours" checked={saved.quietHoursEnabled} disabled={busy}
        onCheckedChange={quietHoursEnabled => void change({ quietHoursEnabled })} />
    </div>
    <p className="field-hint">Silence reply notifications during these hours in {saved.timeZone || 'your device’s time zone'}.</p>
    {saved.quietHoursEnabled && <>
      <label className="account-preference-row">Start time
        <input type="time" value={saved.quietStart} disabled={busy}
          onChange={(event) => { if (event.target.value) void change({ quietStart: event.target.value }) }} />
      </label>
      <label className="account-preference-row">End time
        <input type="time" value={saved.quietEnd} disabled={busy}
          onChange={(event) => { if (event.target.value) void change({ quietEnd: event.target.value }) }} />
      </label>
      {saved.quietStart === saved.quietEnd && <p className="field-hint">Choose different start and end times to silence notifications.</p>}
    </>}
    {error && <Notice>{error}</Notice>}
  </section>
}

function Instructions() {
  const page = usePageData<AccountPreferences>('/api/preferences')
  const [draft, setDraft] = useState<{ rules: string; revision?: number } | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const data = page.data
  const dirty = draft !== null && draft.rules !== data?.rules
  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    const stop = guardNavigation(() => window.confirm('Discard your unsaved instructions?'))
    return () => { window.removeEventListener('beforeunload', warn); stop() }
  }, [dirty])
  async function save() {
    if (!draft) return
    setSaving(true)
    setError('')
    try {
      await savePreferences(draft)
      setDraft(null)
      setSaved(true)
    } catch (cause) {
      setError(errorMessage(cause))
      await page.refresh()
    } finally { setSaving(false) }
  }
  if (!data) return page.error ? <Notice>{page.error}</Notice> : <Loading />
  const conflict = dirty && data.revision !== draft?.revision
  return <section className="account-region">
    <h3><label htmlFor="steve-instructions">Instructions for Steve</label></h3>
    <p className="field-hint" id="steve-instructions-hint">These instructions are included when Steve answers in the main workspace chat.</p>
    <textarea id="steve-instructions" className="steve-instructions" aria-describedby="steve-instructions-hint" rows={6} maxLength={8000}
      disabled={saving} value={draft?.rules ?? data.rules ?? ''} placeholder="How should Steve work with you?"
      onChange={(event) => { setSaved(false); setDraft({ rules: event.target.value, revision: draft?.revision ?? data.revision }) }} />
    <div className="account-settings-actions">
      <Button size="sm" variant="outline" disabled={!dirty || saving || conflict} onClick={() => void save()}>{saving ? 'Saving…' : 'Save instructions'}</Button>
      {dirty && <Button size="sm" variant="ghost" onClick={() => { setDraft(null); setError('') }}>Discard edits</Button>}
      {saved && <span role="status">Saved</span>}
    </div>
    {conflict && draft && <Notice>Preferences changed on another device. Review your text, then
      {' '}<Button size="sm" variant="ghost" onClick={() => { setDraft({ rules: draft.rules, revision: data.revision }); setError('') }}>
        Keep editing my version
      </Button> or discard your edits.</Notice>}
    {error && <Notice>{error}</Notice>}
  </section>
}

export function SteveSettings({ path, navigate, onBack, ownerId, workspaces, selected, state, refresh, theme, onTheme }: Props) {
  const section = settingsSections.find(item => item.path === path) ?? settingsSections[0]
  const heading = useRef<HTMLHeadingElement>(null)
  const scroll = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (scroll.current) scroll.current.scrollTop = 0
    heading.current?.focus({ preventScroll: true })
  }, [section.id])
  useEffect(() => {
    const handle = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('[role="dialog"], [role="listbox"]')) return
      event.preventDefault()
      onBack()
    }
    window.addEventListener('keydown', handle)
    return () => window.removeEventListener('keydown', handle)
  }, [onBack])
  return <section className="account-settings settings-page steve-settings" aria-label="Settings">
    <aside className="settings-sidebar"><header><h1>Settings</h1></header>
      <nav aria-label="Settings categories">{settingsSections.map(({ id, path: destination, label, icon: Icon }) =>
        <button type="button" className="settings-nav-item" aria-current={section.id === id ? 'location' : undefined}
          key={id} onClick={() => navigate(destination)}><Icon size={20} aria-hidden="true" /><span>{label}</span></button>)}</nav>
      <Button className="settings-back" variant="ghost" onClick={onBack} title="Back" shortcut="Esc"><ArrowLeft size={18} />Back</Button>
    </aside>
    <div className="settings-main"><div className="settings-scroll" ref={scroll}><div className="account-settings-body">
      <section className="settings-category"><h2 tabIndex={-1} ref={heading}>{section.label}</h2>
        {section.id === 'general' && <GeneralPreferences theme={theme} onTheme={onTheme} />}
        {section.id === 'notifications' && <><BrowserNotificationSettings ownerId={ownerId} /><QuietHours /></>}
        {section.id === 'models' && <ModelSettings state={state} refresh={refresh} />}
        {section.id === 'voice' && <VoiceSettings owner={ownerId} />}
        {section.id === 'memory' && <><Instructions /><ContextSettings onUsage={() => navigate('/usage')} /></>}
        {section.id === 'computer' && <>
          <section className="account-region">
            <h3>Workspace</h3>
            <label className="account-preference-row">Active workspace
              <select value={selected} onChange={event => selectWorkspace(event.target.value)}>{workspaces.map(item =>
                <option key={item.id} value={item.id}>{item.title || item.path}</option>)}</select>
            </label>
            <p className="field-hint steve-workspace-path">{workspaces.find(item => item.id === selected)?.path}</p>
            <p className="field-hint">Files and tools belong to the computer running DeepSeek Harness. With a remote connection, work runs on that host.</p>
          </section>
          <section className="account-region"><h3>Tool permissions</h3>
            <p className="field-hint">Choose the host’s default permission preset for new sessions. Approvals for a running task appear in its chat.</p>
            <div className="account-settings-actions"><Button asChild size="sm" variant="outline"><a href="/?harness=1&permissions=1">Manage permission presets</a></Button></div>
          </section>
          <RuntimeFields group="runtime" />
        </>}
        {section.id === 'privacy' && <>
          <RuntimeFields group="privacy" />
          <section className="account-region"><h3>Installed plugins</h3>
            <p className="field-hint">Review the plugins enabled on your Harness host and open their individual settings.</p>
            <div className="account-settings-actions"><Button size="sm" variant="outline" onClick={() => navigate('/apps')}>Manage plugins</Button></div>
          </section>
        </>}
      </section>
    </div></div></div>
  </section>
}
