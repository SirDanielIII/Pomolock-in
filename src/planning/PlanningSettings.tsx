import {useState} from 'react'
import {ExternalLink, KeyRound} from 'lucide-react'
import type {Provider} from './suggestGoals'
import {usePlanning} from './usePlanning'
import EndpointSettings from './EndpointSettings'

export default function PlanningSettings({close}: {close?: () => void}) {
  const preferences = usePlanning()
  const [choice, setChoice] = useState<Provider>()
  const [draft, setDraft] = useState('')
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  if (!preferences) return <p role="status">Loading settings…</p>
  const {provider, hasKey} = preferences
  const selected = choice ?? provider
  const key = draft.trim()
  const cloud = selected === 'api'

  async function save(next: Provider, remove = false) {
    if (next === 'api' && key && !/^[!-~]+$/.test(key)) {
      setError('Paste the key without spaces or line breaks.')
      return
    }
    setPending(true)
    try {
      if (remove) await chrome.storage.session.remove(['geminiKey', 'geminiRetryAt'])
      if (next === 'api' && key) await chrome.storage.session.set({geminiKey:key, geminiRetryAt:0})
      await chrome.storage.local.set({aiProvider:next})
      setDraft('')
      close?.()
    } catch {
      setError('Could not save your planning settings. Please try again.')
    } finally {
      setPending(false)
    }
  }

  return <div className="ai-settings">
    {close ? <div className="providers" role="radiogroup" aria-label="AI provider">
      {(['api','nano','openai'] as const).map(value => <label key={value}>
        <input type="radio" name="provider" checked={selected === value}
          onChange={() => { setChoice(value); setError(''); setDraft('') }}/>
        {value === 'api' ? 'Gemini API' : value === 'nano' ? 'Gemini Nano' : 'OpenAI-compatible'}
      </label>)}
    </div> : <strong><KeyRound size={16}/>{selected === 'openai' ? 'Reconnect your model' : 'Plan with your own Gemini key'}</strong>}
    {selected === 'openai' ? <EndpointSettings saved={preferences.endpoint} hasKey={!!preferences.hasEndpointKey}
      close={close} useNano={() => save('nano')}/> :
    <form className="ai-settings" autoComplete="off" onSubmit={e => {
      e.preventDefault()
      void save(selected)
    }}>
    {cloud && <>
      <p>For each suggestion, we send your focus duration and selected goal or list to Google’s Gemini 3.5 Flash-Lite. API charges may apply.</p>
      <label>Gemini API key
        <input type="password" autoComplete="off" spellCheck={false} maxLength={512}
          placeholder={hasKey ? 'Key saved · Paste to replace' : 'Paste your key'}
          value={draft} onChange={event => {setDraft(event.target.value); setError('')}}/>
      </label>
      <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">
        Get a key from Google AI Studio <ExternalLink size={13}/>
      </a>
      <p>Chrome keeps the key in memory until you restart Chrome or reload the extension.</p>
    </>}
    {(!cloud || !close) && <p>Gemini Nano runs locally and may need a download. Offline templates work if Nano is unavailable.</p>}
    {error && <p role="alert">{error}</p>}
    <div className="ai-actions">
      <button className="primary" disabled={pending || (cloud && !hasKey && !key)}>
        {cloud && (!hasKey || key) ? 'Save key' : 'Save preference'}
      </button>
      {!close && <button className="secondary" type="button" disabled={pending}
        onClick={() => save('nano')}>Use Gemini Nano</button>}
      {close && hasKey && <button type="button" disabled={pending} className="remove-key"
        onClick={() => save('nano', true)}>Remove key</button>}
    </div>
    </form>}
  </div>
}
