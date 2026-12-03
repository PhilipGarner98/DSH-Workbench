import { useEffect, useRef, useState } from 'react'
import type { AppState } from './shared/contracts'
import { Button, Notice, Switch } from './web/components/ui'

type Playback = { enabled: boolean; voice: string; rate: number }
const changed = 'steve:playback'
const speeds = [0.8, 1, 1.2, 1.5]
function key(owner: string) { return 'steve.playback.' + owner }
function read(owner: string): Playback {
  try {
    const saved = JSON.parse(localStorage.getItem(key(owner)) ?? '{}') as Partial<Playback>
    return { enabled: saved.enabled === true, voice: typeof saved.voice === 'string' ? saved.voice : '',
      rate: speeds.includes(saved.rate ?? 0) ? Number(saved.rate) : 1 }
  } catch { return { enabled: false, voice: '', rate: 1 } }
}
function voices() { return window.speechSynthesis?.getVoices().filter(voice => voice.localService) ?? [] }
function speak(text: string, preferences: Playback) {
  const local = voices()
  const voice = local.find(item => item.voiceURI === preferences.voice) ?? local.find(item => item.default) ?? local[0]
  if (!voice || !text || typeof SpeechSynthesisUtterance !== 'function') return
  const utterance = new SpeechSynthesisUtterance(text)
  utterance.voice = voice
  utterance.lang = voice.lang
  utterance.rate = preferences.rate
  window.speechSynthesis.cancel()
  window.speechSynthesis.speak(utterance)
}

/** Speak new committed replies in the focused chat, never previously stored history. */
export function useSpokenReplies(owner: string, state: AppState | null) {
  const latest = useRef<{ thread: string; id: string; at: number } | null>(null)
  useEffect(() => {
    return () => { window.speechSynthesis?.cancel(); latest.current = null }
  }, [owner, state?.threadId])
  useEffect(() => {
    if (!state) return
    const reply = state.messages.at(-1)
    const previous = latest.current
    const at = reply ? Date.parse(reply.createdAt) : 0
    latest.current = { thread: state.threadId, id: reply?.id ?? '', at }
    if (!reply || reply.role !== 'assistant' || !reply.text.trim() || reply.approval ||
      previous?.thread !== state.threadId || reply.id === previous.id || at < previous.at ||
      location.pathname !== '/' || document.visibilityState !== 'visible' || !document.hasFocus()) return
    const preferences = read(owner)
    if (preferences.enabled) speak(reply.displayText ?? reply.text, preferences)
  }, [owner, state?.messages, state?.threadId])
}

export function PlaybackSettings({ owner }: { owner: string }) {
  const [preferences, setPreferences] = useState(() => read(owner))
  const [available, setAvailable] = useState(voices)
  const [error, setError] = useState('')
  useEffect(() => {
    const sync = () => setPreferences(read(owner))
    const update = () => setAvailable(voices())
    const engine = window.speechSynthesis
    engine?.addEventListener('voiceschanged', update)
    window.addEventListener('storage', sync)
    window.addEventListener(changed, sync)
    return () => {
      engine?.removeEventListener('voiceschanged', update)
      window.removeEventListener('storage', sync)
      window.removeEventListener(changed, sync)
      engine?.cancel()
    }
  }, [owner])
  function change(patch: Partial<Playback>) {
    try {
      localStorage.setItem(key(owner), JSON.stringify({ ...preferences, ...patch }))
      window.dispatchEvent(new Event(changed))
      if (patch.enabled === false) window.speechSynthesis?.cancel()
      setError('')
    } catch { setError('This device could not save the playback preference.') }
  }
  return <section className="account-region">
    <h3>Spoken replies</h3>
    <div className="account-preference-row"><span>Read new replies aloud</span>
      <Switch aria-label="Read new replies aloud" checked={preferences.enabled && !!available.length}
        disabled={!available.length} onCheckedChange={enabled => change({ enabled })} />
    </div>
    <p className="field-hint">{available.length
      ? 'Read new replies while this chat is in the foreground, using a voice installed on this device.'
      : 'To hear replies here, this device and its app must offer an installed speech voice.'}</p>
    {!!available.length && <>
      <label className="account-preference-row">Playback voice
        <select value={available.some(voice => voice.voiceURI === preferences.voice) ? preferences.voice : ''}
          onChange={event => change({ voice: event.target.value })}>
          <option value="">Device default</option>
          {available.map(voice => <option key={voice.voiceURI} value={voice.voiceURI}>{voice.name} ({voice.lang})</option>)}
        </select>
      </label>
      <label className="account-preference-row">Playback speed
        <select value={preferences.rate} onChange={event => change({ rate: Number(event.target.value) })}>
          {speeds.map(speed => <option key={speed} value={speed}>{speed}×</option>)}
        </select>
      </label>
      <div className="account-settings-actions">
        <Button size="sm" variant="outline" onClick={() => speak('Hi, I’m Steve. This is how my replies will sound.', preferences)}>Preview voice</Button>
        <Button size="sm" variant="ghost" onClick={() => window.speechSynthesis.cancel()}>Stop playback</Button>
      </div>
    </>}
    {error && <Notice>{error}</Notice>}
  </section>
}
