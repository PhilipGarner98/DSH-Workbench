import { useId, useState } from 'react'
import { Blocks, ChevronRight, MessageCircle } from './web/components/icons'
import { IntegrationCard } from './web/components/integration-card'
import { PageTitle } from './web/components/page-title'
import { Tabs } from './web/components/tabs'
import { Button, Loading, Notice, SearchField } from './web/components/ui'
import { usePageData } from './web/hooks/use-page-data'

type Localized = string | Record<string, string>
interface Plugin {
  name: string
  title: Localized
  description?: Localized
  version?: string
  enabled: boolean
  available: boolean
  declared: boolean
  error?: string
}

function display(text: Localized | undefined): string {
  if (!text || typeof text === 'string') return text ?? ''
  return text[navigator.language] ?? text[navigator.language.split('-')[0] ?? 'en'] ?? text.en ?? ''
}

function pluginPath(name = '') {
  return '/?' + new URLSearchParams({ harness: '1', plugins: name }).toString()
}

export function HarnessApps() {
  const { data: plugins, error, loading, refresh } = usePageData<Plugin[]>('/api/workbench/plugins')
  const id = useId()
  const [view, setView] = useState<'all' | 'enabled'>('all')
  const [query, setQuery] = useState('')
  const terms = query.toLocaleLowerCase().trim().split(/\s+/u)
  const matches = (plugins ?? []).filter((plugin) => {
    const text = [plugin.name, display(plugin.title), display(plugin.description)].join(' ').toLocaleLowerCase()
    return (view === 'all' || plugin.enabled) && terms.every(term => text.includes(term))
  })
  return (
    <div className="content-page secondary-page apps-page">
      <header className="page-heading secondary-heading">
        <PageTitle path="/apps" />
        <Button variant="outline" size="sm" asChild><a href={pluginPath()}>Manage plugins</a></Button>
      </header>
      {error && <Notice>{error} <button type="button" onClick={() => void refresh()}>Retry</button></Notice>}
      {!plugins && loading && <Loading label="Loading plugins…" />}
      {plugins && <>
        <Tabs id={id} panelId={id + '-panel'} className="apps-views" label="Harness plugins" value={view}
          items={[{ value: 'all', label: 'All', count: plugins.length },
            { value: 'enabled', label: 'Enabled', count: plugins.filter(p => p.enabled).length }]}
          onValueChange={setView} />
        <div className="app-catalog-search">
          <SearchField type="search" aria-label="Search plugins" placeholder="Search plugins" value={query}
            onChange={event => setQuery(event.target.value)} onClear={() => setQuery('')} />
        </div>
        <div role="tabpanel" className="apps-results" id={id + '-panel'} aria-labelledby={id + '-' + view}>
          <div className="app-grid">
            {matches.map((plugin, index) => {
              const status = plugin.error ? 'Needs attention' : plugin.enabled ? 'Enabled'
                : plugin.available ? 'Installed' : plugin.declared ? 'Missing package' : 'Available'
              return <IntegrationCard key={plugin.name} id={id + '-plugin-' + index}
                name={display(plugin.title)} logo={<Blocks aria-hidden="true" size={24} />}
                description={display(plugin.description)}
                detail={[status, plugin.version].filter(Boolean).join(' · ')}
                actions={<Button variant="ghost" size="icon" asChild>
                  <a href={pluginPath(plugin.name)} aria-label={'Manage ' + display(plugin.title)}><ChevronRight size={16} /></a>
                </Button>} />
            })}
          </div>
          {!matches.length && <div className="apps-empty"><h2>{query ? 'No matching plugins' : 'No plugins'}</h2></div>}
        </div>
      </>}
    </div>
  )
}

interface Usage {
  uncachedInputTokens: number
  cacheReadTokens: number
  cacheWriteTokens: number
  outputTokens: number
}
interface SessionUsage {
  id: string
  title: string
  updatedAt: number
  usage: Usage | null
  cached: boolean
}
function UsageRow({ session }: { session: SessionUsage }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const usage = session.usage
  const input = usage ? usage.uncachedInputTokens + usage.cacheReadTokens + usage.cacheWriteTokens : 0
  const format = (n: number) => n.toLocaleString()
  return <li>
    <button type="button" className="vault-use usage-row" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
      <span className="vault-glyph" aria-hidden="true"><MessageCircle size={14} /></span>
      <span className="vault-use-text"><b>{session.title}</b><span>{new Date(session.updatedAt).toLocaleString()}</span></span>
      {usage && <span className="usage-row-cost">{format(input + usage.outputTokens)}<small>tokens</small></span>}
      <ChevronRight className="usage-chevron" size={16} aria-hidden="true" />
    </button>
    {open && <div id={id} className="usage-log">
      {usage ? <>
        <div className="usage-month">
          {Object.entries({
            'Uncached input': format(usage.uncachedInputTokens), 'Cache reads': format(usage.cacheReadTokens),
            'Cache writes': format(usage.cacheWriteTokens), 'Output': format(usage.outputTokens),
            ...(input > 0 ? { 'Input served from cache': (usage.cacheReadTokens / input).toLocaleString(undefined, { style: 'percent', maximumFractionDigits: 1 }) } : {}),
          }).map(([label, value]) => <div className="usage-chart-summary" key={label}><span>{label}</span><strong>{value}</strong></div>)}
        </div>
        {session.cached && <small>Last saved measurement</small>}
      </> : <p>No token measurement is available for this conversation.</p>}
    </div>}
  </li>
}

export function HarnessUsage() {
  const { data, error, loading, refreshing, refresh } = usePageData<SessionUsage[]>('/api/workbench/usage')
  return <div className="content-page secondary-page">
    <header className="page-heading secondary-heading">
      <PageTitle path="/usage" />
      <Button variant="outline" size="sm" disabled={loading || refreshing} onClick={() => void refresh()}>Refresh</Button>
    </header>
    {error && <Notice>{error}</Notice>}
    {!data && loading && <Loading label="Loading usage…" />}
    {data && (data.length ? <div className="usage">
      <section className="vault-days" aria-label="Conversation usage">
        <div className="vault-day"><h4>Tokens per conversation on this host</h4>
          <ul>{data.map(session => <UsageRow key={session.id} session={session} />)}</ul>
        </div>
      </section>
    </div> : <p className="statement-summary">Usage appears after you start a conversation.</p>)}
  </div>
}
