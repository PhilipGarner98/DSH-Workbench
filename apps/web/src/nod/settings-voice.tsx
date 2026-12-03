import { useEffect, useState } from 'react'
import { PlaybackSettings } from './speech-playback'
import { Button, Loading, Notice } from './web/components/ui'
import { usePageData } from './web/hooks/use-page-data'
import { api, errorMessage } from './web/lib/api'

interface Recognizer {
  id: string
  name: string
  location: 'host-local' | 'cloud'
  languages: string[]
  phase: string
  completedBytes?: number
  totalBytes?: number
  setupEstimate?: { recommendedDiskBytes: number; expectedMemoryBytes: number; minimumMinutes: number; maximumMinutes: number }
}
interface Speech {
  installed: boolean
  transcription: boolean
  providerId: string | null
  preference: string
  language: string
  providers: Recognizer[]
  reason: string | null
}
const preparing = ['downloading', 'checking', 'loading', 'cancelling']
function languageName(code: string) {
  try { return new Intl.DisplayNames(['en'], { type: 'language' }).of(code) ?? code }
  catch { return code }
}
function size(bytes: number) {
  return bytes >= 1024 ** 3 ? (bytes / 1024 ** 3).toFixed(1) + ' GiB' : Math.ceil(bytes / 1024 ** 2) + ' MiB'
}
export function VoiceSettings({ owner }: { owner: string }) {
  const speech = usePageData<Speech>('/api/speech')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const data = speech.data
  const provider = data?.providers?.find(item => item.id === (data.preference === 'auto' ? data.providerId : data.preference))
  const activeSetup = data?.providers?.some(item => preparing.includes(item.phase))
  useEffect(() => {
    if (!activeSetup) return
    const timer = window.setInterval(() => void speech.refresh(), 1500)
    return () => window.clearInterval(timer)
  }, [activeSetup, speech.refresh])
  async function change(action: string, payload: { providerId: string; language?: string }) {
    setBusy(true)
    setError('')
    try {
      await api('/api/speech/' + action, { method: 'POST', body: JSON.stringify(payload) })
      await speech.refresh()
    } catch (cause) { setError(errorMessage(cause)) }
    finally { setBusy(false) }
  }
  const estimate = provider?.setupEstimate
  return <>
    <section className="account-region">
      <h3>Dictation</h3>
      <p className="field-hint">The microphone in the composer transcribes speech into an editable draft.</p>
      {!data && !speech.error && <Loading />}
      {speech.error && <Notice>{speech.error} <Button size="sm" onClick={() => void speech.refresh()}>Try again</Button></Notice>}
      {data && <>
        {!!data.providers?.length && <label className="account-preference-row">Speech recognizer
          <select value={data.preference} disabled={busy} onChange={event => void change('selection', { providerId: event.target.value })}>
            <option value="auto">Automatic</option>
            {data.providers.map(item => <option key={item.id} value={item.id}>{item.name} · {item.location === 'host-local' ? 'Host' : 'Cloud'}</option>)}
          </select>
        </label>}
        {provider && <>
          <div className="account-preference-row"><span>{provider.name}</span><strong>{provider.phase}</strong></div>
          <p className="field-hint">{provider.location === 'host-local'
            ? 'Audio is processed on the computer running DeepSeek Harness.'
            : 'Audio is sent to this recognizer’s cloud provider for transcription.'}</p>
          {!!provider.languages.length && <label className="account-preference-row">Dictation language
            <select value={data.language} disabled={busy}
              onChange={event => void change('selection', { providerId: data.preference, language: event.target.value })}>
              {[...new Set([data.language, ...provider.languages])].filter(Boolean).map(lang =>
                <option key={lang} value={lang}>{languageName(lang)}</option>)}
            </select>
          </label>}
          {provider.location === 'host-local' && ['unprepared', 'cancelled', 'failed'].includes(provider.phase) && <>
            {estimate && <p className="field-hint">Preparation needs about {size(estimate.recommendedDiskBytes)} of disk space and {size(estimate.expectedMemoryBytes)} of memory on the host. Estimated time: {estimate.minimumMinutes}–{estimate.maximumMinutes} minutes.</p>}
            <div className="account-settings-actions"><Button size="sm" variant="outline" disabled={busy}
              onClick={() => void change('prepare', { providerId: provider.id })}>Prepare local recognizer</Button></div>
          </>}
          {provider.location === 'host-local' && preparing.includes(provider.phase) && <>
            {!!provider.totalBytes && <progress aria-label="Recognizer download" value={provider.completedBytes ?? 0} max={provider.totalBytes} />}
            <div className="account-settings-actions"><Button size="sm" variant="outline" disabled={busy || provider.phase === 'cancelling'}
              onClick={() => void change('cancel-preparation', { providerId: provider.id })}>Cancel preparation</Button></div>
          </>}
        </>}
        {!data.transcription && <p className="field-hint">{data.reason || 'Enable a speech recognizer on the Harness host to use dictation.'}</p>}
        <div className="account-settings-actions"><Button asChild size="sm" variant="outline">
          <a href="/?harness=1&plugins=%40deepseek-ai%2Fdsh-experimental-voice-input-bundle">Manage voice plugin</a>
        </Button></div>
      </>}
      {error && <Notice>{error}</Notice>}
    </section>
    <PlaybackSettings owner={owner} />
  </>
}
