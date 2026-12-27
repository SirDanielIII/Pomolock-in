import {useState} from 'react'
import {CircleCheck, LoaderCircle, Search, X} from 'lucide-react'
import {
    endpointClient, normalizeBase, normalizeEndpointKey, requestAccess,
    type Endpoint, type PlanningProof,
} from '../endpoint/client'
import {canUseKey, readEndpointKey, saveKey, type Credential, type KeyStatus} from '../credentials'
import ApiKeyInput, {RememberKey} from './ApiKeyInput'
import {usePlanningRequest} from '../usePlanning'

type Props = { saved?: Endpoint; storage?: KeyStatus; savedKeyLength?: number; revision?: number; close: () => void; useNano: () => void }
type VerifiedModel = PlanningProof & { credential: Credential; model: string }

function connectionTarget(input: string) {
    try {
        const baseUrl = normalizeBase(input)
        const {origin, protocol, hostname} = new URL(baseUrl)
        const insecure = protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(hostname)
        return {baseUrl, origin, insecure}
    } catch {
        // Show URL errors on submit, not on each keystroke.
        return undefined
    }
}

export default function EndpointSettings({saved, storage, savedKeyLength, revision, close, useNano}: Props) {
    const hasKey = canUseKey(storage)
    const [url, setUrl] = useState(saved?.baseUrl ?? 'http://localhost:11434/v1')
    const [model, setModel] = useState('')
    const [key, setKey] = useState('')
    const [reuse, setReuse] = useState(hasKey)
    const [remember, setRemember] = useState<boolean>()
    const [keyOrigin, setKeyOrigin] = useState<string>()
    const [allowTransfer, setAllowTransfer] = useState(false)
    const [allowHttp, setAllowHttp] = useState(false)
    const target = connectionTarget(url)
    const sameBase = !!saved && target?.baseUrl === saved.baseUrl
    const useSavedKey = sameBase && hasKey && reuse
    const rememberEndpoint = remember ?? (sameBase && storage === 'local')
    const changedOrigin = !!key.trim() && !!target && keyOrigin !== target.origin
    const needsConsent = (changedOrigin && !allowTransfer) || (target?.insecure && !allowHttp)
    const [models, setModels] = useState<string[]>()
    const [busy, setBusy] = useState<'models' | 'test' | 'search' | 'saving'>()
    const [error, setError] = useState('')
    const [proof, setProof] = useState<VerifiedModel>()
    const [searchStatus, setSearchStatus] = useState<{ passed: boolean; message: string }>()
    const request = usePlanningRequest()
    const storageChange = !models && saved?.requiresKey && useSavedKey &&
        rememberEndpoint !== (storage === 'local')

    function cancel() {
        request.cancel()
        setBusy(undefined)
        setError('')
        setSearchStatus(undefined)
    }

    function choose(id: string) {
        setProof(undefined)
        setModel(id)
        if (id) void run('test', id)
        else cancel()
    }

    async function run(action: 'models' | 'test' | 'search', id = model) {
        const signal = request.start()
        setError('')
        setSearchStatus(undefined)
        setBusy(action)
        try {
            if (action === 'search') {
                if (!proof) return
                const {credential} = proof
                const client = endpointClient(credential.baseUrl, credential.key, signal)
                const result = await client.testSearch(proof.protocol, proof.model)
                if (!signal.aborted) setSearchStatus({
                    passed: true, message: result.version
                        ? 'Search test passed · Python ' + result.version
                        : 'Search verified · ' + result.source
                })
                return
            }
            if (needsConsent) return
            const baseUrl = normalizeBase(url)
            const token = normalizeEndpointKey(key)
            if (action === 'models') {
                setUrl(baseUrl)
                await requestAccess(baseUrl)
            }
            signal.throwIfAborted()
            // Only reuse a credential for the exact base URL the user verified.
            const secret = useSavedKey && !token ? await readEndpointKey(baseUrl) : token
            signal.throwIfAborted()
            const client = endpointClient(baseUrl, secret, signal)
            if (action === 'models') {
                const ids = await client.models()
                if (signal.aborted) return
                setModels(ids)
                if (ids.length === 1) choose(ids[0])
            } else {
                const result = await client.test(id)
                if (signal.aborted) return
                setProof({...result, credential: {baseUrl, key: secret}, model: id})
            }
        } catch (err) {
            if (signal.aborted) return
            const message = err instanceof DOMException && err.name === 'TimeoutError'
                ? 'The server took too long to respond. Try again.' : err instanceof Error && err.name === 'Error' ? err.message :
                    'Could not reach this API. Check the server, base URL and supported operations.'
            if (action === 'search') setSearchStatus({passed: false, message: 'Search unverified · ' + message})
            else setError(action === 'test' ? 'Model check failed. ' + message : message)
        } finally {
            if (!signal.aborted) setBusy(undefined)
        }
    }

    async function confirm() {
        if (busy && busy !== 'search') return
        request.cancel()
        setBusy('saving')
        try {
            if (storageChange) {
                // Changing storage for a previously verified key doesn't require another network request.
                const secret = await readEndpointKey(saved.baseUrl)
                await saveKey('endpointKey', {baseUrl: saved.baseUrl, key: secret}, rememberEndpoint)
            } else if (proof) {
                const {credential} = proof
                const endpoint: Endpoint = {
                    baseUrl: credential.baseUrl, model: proof.model,
                    protocol: proof.protocol, requiresKey: Boolean(credential.key)
                }
                await saveKey('endpointKey', credential.key ? credential : undefined, rememberEndpoint)
                await chrome.storage.local.set({aiProvider: 'openai', endpoint})
            } else return
            close()
        } catch {
            setError('Could not save the endpoint. Please try again.')
        } finally {
            setBusy(undefined)
        }
    }

    const fallback = error && <button type="button" className="secondary" disabled={!!busy}
                                      onClick={useNano}>Use Gemini Nano</button>

    if (!models) return <form className="ai-settings endpoint" autoComplete="off" onSubmit={event => {
        event.preventDefault()
        if (!busy) void run('models')
    }}>
        <label>Base URL
            <input type="url" value={url} placeholder="http://localhost:11434/v1" required
                   title="The /chat/completions suffix is optional."
                   disabled={busy === 'saving'} spellCheck={false} onChange={e => {
                cancel()
                setUrl(e.target.value)
                setAllowHttp(false)
                setAllowTransfer(false)
            }}/>
        </label>
        <ApiKeyInput key={sameBase && hasKey ? revision : undefined}
                     label="API Key (Optional)" value={key} maxLength={1024} disabled={busy === 'saving'}
                     readSavedKey={async () => useSavedKey ? readEndpointKey(saved.baseUrl) : undefined}
                     savedKeyLength={useSavedKey ? savedKeyLength : undefined} placeholder="Paste a key if required"
                     onChange={value => {
                         cancel()
                         setKey(value)
                         setKeyOrigin(target?.origin)
                         setAllowTransfer(false)
                         if (!value.trim()) setRemember(false)
                         setReuse(false)
                     }}/>
        {changedOrigin && <div className="remember-key">
            <label><input type="checkbox" checked={allowTransfer} disabled={!!busy}
                          onChange={event => setAllowTransfer(event.target.checked)}/>
                Send this key to {target.origin}
            </label>
        </div>}
        {target?.insecure && <div className="remember-key">
            <label><input type="checkbox" checked={allowHttp} disabled={!!busy}
                          onChange={event => setAllowHttp(event.target.checked)}/>
                Use unencrypted HTTP for {target.origin}
            </label>
            <p className="key-warning">Anyone who can see the traffic could read your key and goals. Use HTTPS when possible.</p>
        </div>}
        {(key.trim() || useSavedKey) &&
            <RememberKey checked={rememberEndpoint} onChange={setRemember} disabled={busy === 'saving'}/>}
        {storage === 'unavailable' && <p role="status">The saved key is unavailable for this endpoint. Enter it again or remove it.</p>}
        {storage && (storage === 'unavailable' || sameBase) && <button type="button" className="remove-key" disabled={!!busy} onClick={async () => {
            cancel()
            setKey('')
            setReuse(false)
            setRemember(false)
            try {
                await saveKey('endpointKey', undefined)
            } catch {
                setError('Could not remove the key. Try again.')
            }
        }}>Remove endpoint key</button>}
        <ul className="ai-notes">
            <li>Loading models sends this server your key.</li>
            <li>If there’s one model, we test it right away.</li>
            <li>Your provider may charge for requests.</li>
        </ul>
        {busy === 'models' && <p className="ai-check" role="status"><LoaderCircle className="ai-spinner" size={16} aria-hidden/>Loading models…</p>}
        {error && <p className="ai-error" role="alert"><X size={16} aria-hidden/>{error}</p>}
        <div className="ai-actions">
            {busy === 'models'
                ? <button key="cancel" type="button" className="secondary" onClick={cancel}>Cancel loading</button>
                : <button className="primary" disabled={!url.trim() || !!busy || needsConsent}>Load models</button>}
            {storageChange && <button type="button" className="secondary" disabled={!!busy} onClick={confirm}>Save preference</button>}
            {fallback}
        </div>
    </form>

    return <form className="ai-settings endpoint" autoComplete="off" onSubmit={event => {
        event.preventDefault()
        if (proof) void confirm()
    }}>
        <div className="endpoint-server">
            <p>{url}</p>
            <button type="button" disabled={busy === 'saving'} onClick={() => {
                choose('')
                setModels(undefined)
            }}>Edit connection
            </button>
        </div>
        <label>Model
            <select value={model} required disabled={busy === 'saving'} onChange={e => choose(e.target.value)}>
                <option value="">Choose a model</option>
                {models.map(id => <option key={id} value={id}>{id}</option>)}
            </select>
        </label>
        <ul className="ai-notes">
            {!proof && !busy && <li>We’ll test your choice with a sample goal.</li>}
            <li>When you plan, this server gets your goal or list and your focus time.</li>
        </ul>
        {busy === 'test' && <p className="ai-check" role="status"><LoaderCircle className="ai-spinner" size={16} aria-hidden/>Trying a sample goal…</p>}
        {proof && <>
            <p className="ai-check verified" role="status"><CircleCheck size={16}/> Connected · {proof.stepCount} sample tasks</p>
            <div className="search-test">
        <span role="status" className={searchStatus?.passed ? 'passed' : undefined}>
          {busy === 'search' ? <span className="ai-check"><LoaderCircle className="ai-spinner" size={14} aria-hidden/>Checking for latest Python release…</span>
              : searchStatus?.message ?? <>Optional<br/>May check GitHub</>}
        </span>
                <button type="button" className="secondary" disabled={busy === 'saving'}
                        onClick={() => busy === 'search' ? cancel() : run('search')}>
                    <Search size={14}/>{busy === 'search' ? 'Cancel search' : 'Test web search'}
                </button>
            </div>
        </>}
        {error && <p className="ai-error" role="alert"><X size={16} aria-hidden/>{error}</p>}
        <div className="ai-actions">
            {busy === 'test' && <button type="button" className="secondary" onClick={() => choose('')}>Cancel test</button>}
            {error && !proof && <button type="button" className="secondary" onClick={() => run('test')}>Try again</button>}
            <button className="primary" disabled={!proof || (!!busy && busy !== 'search')}>Save preference</button>
            {fallback}
        </div>
    </form>
}
