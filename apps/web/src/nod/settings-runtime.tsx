import { useState } from 'react'
import type { AppState } from './shared/contracts'
import { usePageData } from './web/hooks/use-page-data'
import { api, errorMessage } from './web/lib/api'
import { Button, Loading, Notice, Switch } from './web/components/ui'

interface Model {
  id: string
  name: string
  description?: string
  reasoning?: { efforts: { id: string; name: string }[]; defaultEffort?: string }
}
type Selection = { provider: string; model: string; reasoningEffort?: string }
interface Catalog {
  default: Selection
  groups: { id: string; name: string; models: Model[] }[]
  failures: { id: string; name: string; message: string }[]
}

export function ModelSettings({ state, refresh }: { state: AppState | null; refresh(): Promise<unknown> }) {
  const page = usePageData<Catalog>('/api/models/catalog')
  const [draft, setDraft] = useState<Selection | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const groups = page.data?.groups.filter(group => group.models.length) ?? []
  const current = state?.configuration ?? page.data?.default
  const choice = draft ?? current
  const group = groups.find(item => item.id === choice?.provider) ?? groups[0]
  const model = group?.models.find(item => item.id === choice?.model) ?? group?.models[0]
  const effort = model?.reasoning?.efforts.find(item => item.id === choice?.reasoningEffort)?.id ?? model?.reasoning?.defaultEffort ?? ''
  function change(selection: Selection) {
    setDraft(selection)
    setSaved(false)
    setError('')
  }
  async function save() {
    if (!group || !model || !state) return
    setSaving(true)
    setError('')
    try {
      await api('/api/models/selection', { method: 'POST', body: JSON.stringify({
        connectionId: group.id, modelId: model.id, threadId: state.threadId, ...(effort ? { effort } : {}),
      }) })
      await refresh()
      setDraft(null)
      setSaved(true)
    } catch (cause) { setError(errorMessage(cause)) }
    finally { setSaving(false) }
  }
  return <>
    <section className="account-region">
      <h3>Chat model</h3>
      <p className="field-hint">Choose the model for this workspace’s main chat.</p>
      {page.loading && !page.data && <Loading />}
      {page.error && <Notice>{page.error} <Button size="sm" onClick={() => void page.refresh()}>Try again</Button></Notice>}
      {group && model && <>
        <label className="account-preference-row">Provider
          <select value={group.id} disabled={saving} onChange={(event) => {
            const next = groups.find(item => item.id === event.target.value)
            if (next) change({ provider: next.id, model: next.models[0].id })
          }}>{groups.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
        </label>
        <label className="account-preference-row">Model
          <select value={model.id} disabled={saving} onChange={event => change({ provider: group.id, model: event.target.value })}>
            {group.models.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        {model.description && <p className="field-hint">{model.description}</p>}
        {!!model.reasoning?.efforts.length && <label className="account-preference-row">Reasoning effort
          <select value={effort} disabled={saving}
            onChange={event => change({ provider: group.id, model: model.id, reasoningEffort: event.target.value })}>
            {!model.reasoning.defaultEffort && <option value="">Provider default</option>}
            {model.reasoning.efforts.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>}
        <div className="account-settings-actions">
          <Button variant="outline" size="sm" disabled={saving || !state || (!draft && state.configuration.llmReady)} onClick={() => void save()}>
            {saving ? 'Saving…' : 'Use this model'}
          </Button>
          {saved && <span role="status">Saved</span>}
        </div>
      </>}
      {page.data && !groups.length && <p className="field-hint">Connect a provider to see its available models.</p>}
      {page.data?.failures.map(item => <Notice key={item.id}>{item.name}: {item.message}</Notice>)}
      {error && <Notice>{error}</Notice>}
    </section>
    <section className="account-region">
      <h3>Provider connections</h3><p className="field-hint">Manage connections, credentials and host defaults in DeepSeek Harness.</p>
      <div className="account-settings-actions"><Button asChild size="sm" variant="outline"><a href="/?harness=1&models=1">Manage providers</a></Button></div>
    </section>
  </>
}

interface NativeField { id: string; group: 'privacy' | 'runtime'; value: boolean | number; revision: number }
interface NativeSettings {
  fields: NativeField[]
  compaction: { auto: boolean; thresholdRatio?: number; headroomTokens?: number; retainRatio?: number; retainTokens?: number } | null
}
const labels: Record<string, { label: string; description: string; min?: number }> = {
  sessionLogUploads: { label: 'Session log uploads', description: 'Allow the Harness session-log plugin to upload session logs to DeepSeek.' },
  productAnalytics: { label: 'Product analytics', description: 'Allow the Harness analytics plugin to send product usage events.' },
  parallelTools: { label: 'Parallel tool calls', description: 'Maximum tool calls Harness can execute in parallel.', min: 1 },
  maxActiveSubagents: { label: 'Concurrent subagents', description: 'Maximum number of active subagents allowed by the host.', min: 1 },
  maxDepth: { label: 'Subagent depth', description: 'Maximum nested levels of delegated work.', min: 0 },
}

function FieldControl({ field, save }: { field: NativeField; save(value: boolean | number): Promise<void> }) {
  const [draft, setDraft] = useState(String(field.value))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const def = labels[field.id]
  if (!def) return null
  const min = def.min ?? 0
  async function change(value: boolean | number) {
    setSaving(true)
    setError('')
    try { await save(value) }
    catch (cause) { setError(errorMessage(cause)) }
    finally { setSaving(false) }
  }
  return <section className="account-region">
    <div className="account-preference-row"><label htmlFor={'setting-' + field.id}>{def.label}</label>
      {typeof field.value === 'boolean'
        ? <Switch id={'setting-' + field.id} aria-label={def.label} checked={field.value} disabled={saving} onCheckedChange={value => void change(value)} />
        : <form className="steve-inline-controls" onSubmit={(event) => {
          event.preventDefault()
          if (draft && Number.isSafeInteger(Number(draft)) && Number(draft) >= min) void change(Number(draft))
        }}><input id={'setting-' + field.id} type="number" step={1} min={min} max={Number.MAX_SAFE_INTEGER}
            value={draft} required disabled={saving} onChange={event => setDraft(event.target.value)} />
          <Button type="submit" size="sm" variant="outline" disabled={saving || draft === String(field.value)}>Save</Button>
        </form>}
    </div>
    <p className="field-hint">{def.description}</p>
    {error && <Notice>{error}</Notice>}
  </section>
}

export function RuntimeFields({ group }: { group: 'privacy' | 'runtime' }) {
  const page = usePageData<NativeSettings>('/api/workbench/settings')
  if (!page.data) return page.error ? <Notice>{page.error} <Button size="sm" onClick={() => void page.refresh()}>Try again</Button></Notice> : <Loading />
  const fields = page.data.fields.filter(field => field.group === group && labels[field.id])
  if (!fields.length) return <p className="field-hint">This host has no active {group === 'runtime' ? 'execution-limit' : 'data-sharing'} settings.</p>
  return <>{fields.map(field => <FieldControl key={field.id + ':' + field.value + ':' + field.revision} field={field}
    save={async (value) => {
      try {
        const updated = await api<NativeSettings>('/api/workbench/settings', {
          method: 'POST', body: JSON.stringify({ id: field.id, value, revision: field.revision }),
        })
        page.update(() => updated)
      } catch (cause) { void page.refresh(); throw cause }
    }} />)}</>
}

export function ContextSettings({ onUsage }: { onUsage(): void }) {
  const page = usePageData<NativeSettings>('/api/workbench/settings')
  const policy = page.data?.compaction
  return <section className="account-region"><h3>Conversation context</h3>
    {page.error && <Notice>{page.error}</Notice>}
    {policy && <>
      <div className="account-preference-row"><span>Automatic context compaction</span><strong>{policy.auto ? 'On' : 'Off'}</strong></div>
      {policy.thresholdRatio !== undefined && <div className="account-preference-row"><span>Compaction threshold</span><strong>{Math.round(policy.thresholdRatio * 100)}%</strong></div>}
      {policy.headroomTokens !== undefined && <div className="account-preference-row"><span>Reserved context</span><strong>{policy.headroomTokens.toLocaleString()} tokens</strong></div>}
      {policy.retainTokens !== undefined && <div className="account-preference-row"><span>Recent context retained</span><strong>{policy.retainTokens.toLocaleString()} tokens</strong></div>}
      {policy.retainRatio !== undefined && <div className="account-preference-row"><span>Retention ratio</span><strong>{Math.round(policy.retainRatio * 100)}%</strong></div>}
    </>}
    <p className="field-hint">Usage shows measured input, output and cached tokens for each session.</p>
    <div className="account-settings-actions"><Button size="sm" variant="outline" onClick={onUsage}>View usage</Button></div>
  </section>
}
