import {useEffect, useState} from 'react'
import {Check, ExternalLink, KeyRound, LoaderCircle, X} from 'lucide-react'
import {useTabState} from '../../shared/useTabState'
import {checkGeminiKey, providerNames, type Provider} from '../suggestGoals'
import {usePlanning, type PlanningPreferences} from '../usePlanning'
import EndpointSettings from './EndpointSettings'
import NanoSettings from './NanoSettings'
import {canUseKey, readKey, saveKey} from '../credentials'
import ApiKeyInput, {RememberKey} from './ApiKeyInput'
import './planning.css'

export default function PlanningSettings({close}: { close?: () => void }) {
    const preferences = usePlanning()
    return preferences ? <ProviderSettings preferences={preferences} close={close}/> : <p role="status">Loading settings…</p>
}

// Inline setup reuses the planner's storage subscription and decrypted key metadata.
export function ProviderSettings({preferences, close}: { preferences: PlanningPreferences; close?: () => void }) {
    const [choice, setChoice] = useTabState<Provider | undefined>(close ? 'providerChoice' : 'inlineProviderChoice', undefined)
    const [draft, setDraft] = useState<string>()
    const [remember, setRemember] = useState<boolean>()
    const [error, setError] = useState('')
    const [pending, setPending] = useState(false)
    const [check, setCheck] = useState<{ error?: string; pending?: boolean }>()
    const [retry, setRetry] = useState(0)
    const [pasted, setPasted] = useState(false)
    const key = draft?.trim() ?? ''
    const invalid = !!key && !/^[!-~]+$/.test(key)

    useEffect(() => {
        if (!key || invalid) return
        const controller = new AbortController()
        const timeout = setTimeout(async () => {
            setCheck({pending: true})
            const message = await checkGeminiKey(key, controller.signal)
            if (!controller.signal.aborted) setCheck({error: message})
        }, pasted || retry ? 0 : 1_500)
        return () => {
            clearTimeout(timeout)
            controller.abort()
        }
    }, [key, invalid, pasted, retry])

    const {provider = 'api', geminiStorage} = preferences
    const hasKey = canUseKey(geminiStorage)
    const remembered = geminiStorage === 'local'
    const rememberGemini = remember ?? remembered
    const selected = choice ?? provider
    const canSave = key ? !invalid && !!check && !check.pending && !check.error : hasKey && draft === undefined

    function select(value: Provider) {
        setChoice(value)
        setError('')
        setDraft(undefined)
        setCheck(undefined)
        setRemember(undefined)
    }

    async function save(next: Provider, remove = false) {
        if (pending || (!remove && next === 'api' && !canSave)) return
        const saveError = 'Could not save your planning settings. Please try again.'
        setPending(true)
        try {
            if (remove) {
                await saveKey('geminiKey', undefined)
            } else {
                if (next === 'api' && (key || rememberGemini !== remembered)) {
                    const secret = key || (await readKey('geminiKey'))?.value
                    if (!secret) {
                        setError(saveError)
                        return
                    }
                    await saveKey('geminiKey', secret, rememberGemini)
                    if (key) await chrome.storage.session.remove('geminiRetryAt')
                }
                await chrome.storage.local.set({aiProvider: next})
            }
            setDraft(undefined)
            close?.()
        } catch {
            setError(saveError)
        } finally {
            setPending(false)
        }
    }

    return <div className="ai-settings">
        {close ? <div className="providers" role="radiogroup" aria-label="AI provider">
            {(['api', 'nano', 'openai'] as const).map(value => <label key={value}>
                <input type="radio" name="provider" checked={selected === value}
                       disabled={pending} onChange={() => select(value)}/>
                {providerNames[value]}
            </label>)}
        </div> : selected === 'nano' ? <button onClick={() => select(provider)}>Back to {providerNames[provider]}</button>
            : selected === 'api' && <strong><KeyRound size={16}/>Plan with Your Own Gemini Key</strong>}
        {selected === 'openai' && (close
            ? <EndpointSettings saved={preferences.endpoint} storage={preferences.endpointStorage}
                                savedKeyLength={preferences.endpointKeyLength} revision={preferences.revision} close={close} useNano={() => select('nano')}/>
            : <>
                <p role="status">Select <b>Change provider</b> to reconnect your model in Settings.</p>
                <button className="secondary" onClick={() => select('nano')}>Use Gemini Nano</button>
            </>)}
        {selected === 'nano' && <NanoSettings active={provider === 'nano'} pending={pending}
                                              save={() => save('nano')}/>}
        {selected === 'api' && <form className="ai-settings" autoComplete="off" onSubmit={e => {
            e.preventDefault()
            void save('api')
        }}>
            <ul className="ai-notes">
                <li>We’ll test your key with a sample goal.</li>
                <li>When you plan, Google gets your goal or list and your focus time.</li>
                <li>Google may charge for requests.</li>
            </ul>
            {geminiStorage === 'unavailable' && <p role="status">Couldn’t unlock your saved key. Enter it again or remove it in Settings.</p>}
            <ApiKeyInput key={preferences.revision}
                         label="Gemini API Key" value={draft ?? ''} maxLength={512} disabled={pending}
                         readSavedKey={async () => (await readKey('geminiKey'))?.value}
                         savedKeyLength={draft === undefined ? preferences.geminiKeyLength : undefined} placeholder="Paste your key"
                         onChange={(value, fromPaste) => {
                             if (value.trim() !== key) {
                                 setCheck(undefined)
                                 setPasted(fromPaste)
                                 setRetry(0)
                             }
                             setDraft(value)
                             setError('')
                         }}/>
            {invalid ? <p role="alert">Paste the key without spaces or line breaks.</p> :
                key && check && (check.error ? <p className="ai-error" role="alert"><X size={16} aria-hidden/>{check.error}</p> :
                    <p className="ai-check" role="status">{check.pending
                        ? <><LoaderCircle className="ai-spinner" size={16} aria-hidden/>Checking Gemini API…</>
                        : <><Check className="ai-success" size={16} aria-hidden/>Gemini API passed the planning check.</>}</p>)}
            <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">
                Get a key from Google AI Studio <ExternalLink size={13}/>
            </a>
            <RememberKey checked={rememberGemini} onChange={setRemember} disabled={pending}/>
            <div className="ai-actions">
                <button className="primary" disabled={pending || !canSave}>
                    {!hasKey || key ? 'Save key' : 'Save preference'}
                </button>
                {check?.error && <button className="secondary" type="button" onClick={() => {
                    setCheck(undefined)
                    setRetry(value => value + 1)
                }}>Try again</button>}
                {(!close || check?.error) && <button className="secondary" type="button" disabled={pending}
                                                     onClick={() => select('nano')}>Use Gemini Nano</button>}
                {close && geminiStorage && <button type="button" disabled={pending} className="remove-key"
                                                   onClick={() => save(provider, true)}>Remove key</button>}
            </div>
        </form>}
        {error && <p role="alert">{error}</p>}
    </div>
}
