import {useState} from 'react'
import {ExternalLink, KeyRound} from 'lucide-react'
import {providerNames, type Provider} from './suggestGoals'
import {usePlanning} from './usePlanning'
import EndpointSettings from './EndpointSettings'
import {canUseKey, readKey, saveKey} from './credentials'
import RememberKey from './RememberKey'

export default function PlanningSettings({close}: {close?: () => void}) {
  const preferences = usePlanning()
  const [choice, setChoice] = useState<Provider>()
  const [draft, setDraft] = useState('')
  const [remember, setRemember] = useState<boolean>()
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  if (!preferences) return <p role="status">Loading settings…</p>
  const {provider, geminiStorage} = preferences
  const hasKey = canUseKey(geminiStorage)
  const remembered = geminiStorage === 'local'
  const rememberGemini = remember ?? remembered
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
      if (remove) await saveKey('geminiKey', undefined)
      if (next === 'api' && (key || rememberGemini !== remembered)) {
        const secret = key || (await readKey('geminiKey'))?.value
        if (!secret) throw new Error('Missing Gemini key')
        await saveKey('geminiKey', secret, rememberGemini)
        if (key) await chrome.storage.session.remove('geminiRetryAt')
      }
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
          disabled={pending} onChange={() => { setChoice(value); setError(''); setDraft(''); setRemember(undefined) }}/>
        {providerNames[value]}
      </label>)}
    </div> : <strong><KeyRound size={16}/>{selected === 'openai' ? 'Reconnect your model' : 'Plan with your own Gemini key'}</strong>}
    {selected === 'openai' ? <EndpointSettings saved={preferences.endpoint} storage={preferences.endpointStorage}
      close={close} useNano={() => save('nano')}/> :
    <form className="ai-settings" autoComplete="off" onSubmit={e => {
      e.preventDefault()
      void save(selected)
    }}>
    {cloud && <>
      <p>When you ask Gemini for suggestions, Google receives your focus time and either your selected goal or your full list. API charges may apply.</p>
      {geminiStorage === 'unavailable' && <p role="status">Couldn’t unlock your saved key. Enter it again or remove it in Settings.</p>}
      <label>Gemini API key
        <input type="password" autoComplete="off" spellCheck={false} maxLength={512}
          placeholder={hasKey ? 'Key saved · Paste to replace' : 'Paste your key'}
          value={draft} onChange={event => {setDraft(event.target.value); setError('')}}/>
      </label>
      <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">
        Get a key from Google AI Studio <ExternalLink size={13}/>
      </a>
      <RememberKey checked={rememberGemini} onChange={setRemember} disabled={pending}/>
    </>}
    {(!cloud || !close) && <p>Gemini Nano runs locally and may need a download. Offline templates work if Nano is unavailable.</p>}
    {error && <p role="alert">{error}</p>}
    <div className="ai-actions">
      <button className="primary" disabled={pending || (cloud && !hasKey && !key)}>
        {cloud && (!hasKey || key) ? 'Save key' : 'Save preference'}
      </button>
      {!close && <button className="secondary" type="button" disabled={pending}
        onClick={() => save('nano')}>Use Gemini Nano</button>}
      {close && cloud && geminiStorage && <button type="button" disabled={pending} className="remove-key"
        onClick={() => save(provider === 'api' ? 'nano' : provider, true)}>Remove key</button>}
    </div>
    </form>}
    {close && <details className="nano-management">
      <summary>Manage Gemini Nano</summary>
      <p>Chrome keeps Gemini Nano when you switch providers. To remove it, turn off <b>On-device AI</b> in Chrome’s AI settings.</p>
      <p>This removes Chrome’s on-device generative AI models and prevents new downloads while off. Other Chrome features may stop working.</p>
      <button type="button" className="secondary" onClick={() => chrome.tabs.create({url:'chrome://settings/ai'})}>
        Open Chrome AI settings <ExternalLink size={14}/>
      </button>
    </details>}
  </div>
}
