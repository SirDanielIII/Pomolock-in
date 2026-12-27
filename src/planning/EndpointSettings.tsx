import {useEffect, useRef, useState} from 'react'
import {CircleCheck, ListChecks, Search} from 'lucide-react'
import {
  endpointClient, normalizeBase, requestAccess,
  type Endpoint, type PlanningProof,
} from './endpoint'
import {canUseKey, readEndpointKey, saveKey, type Credential, type KeyStatus} from './credentials'
import RememberKey from './RememberKey'

type Props = {saved?: Endpoint; storage?: KeyStatus; close?: () => void; useNano: () => Promise<void>}

export default function EndpointSettings({saved, storage, close, useNano}: Props) {
  const hasKey = canUseKey(storage)
  const [url, setUrl] = useState(saved?.baseUrl ?? 'http://localhost:11434/v1')
  const [model, setModel] = useState(saved?.model ?? '')
  const [key, setKey] = useState('')
  const [reuse, setReuse] = useState(hasKey)
  const [remember, setRemember] = useState<boolean>()
  const rememberEndpoint = remember ?? storage === 'local'
  const [models, setModels] = useState<string[]>([])
  const [busy, setBusy] = useState<'models' | 'test' | 'search' | 'saving'>()
  const [error, setError] = useState('')
  const [proof, setProof] = useState<PlanningProof>()
  const [searchStatus, setSearchStatus] = useState<{passed: boolean; message: string}>()
  const request = useRef<AbortController | null>(null)
  const verified = useRef<Credential | null>(null)
  const unchanged = saved?.requiresKey && url === saved.baseUrl && model === saved.model && reuse && hasKey && !key
  useEffect(() => () => { request.current?.abort() }, [])

  function cancel() {
    request.current?.abort()
    setBusy(undefined)
    setError('')
    setSearchStatus(undefined)
  }

  function invalidate() {
    cancel()
    verified.current = null
    setProof(undefined)
  }

  async function run(action: 'models' | 'test' | 'search') {
    if (action === 'search') cancel()
    else invalidate()
    const controller = new AbortController()
    const {signal} = controller
    request.current = controller
    setBusy(action)
    try {
      if (action === 'search') {
        const credential = verified.current
        if (!proof || !credential) return
        const client = endpointClient(credential.baseUrl, credential.key, signal)
        const result = await client.testSearch(proof.protocol, model.trim())
        if (!signal.aborted) setSearchStatus({passed:true, message:result.version
          ? 'Search test passed · Python ' + result.version
          : 'Search verified · ' + result.source})
        return
      }
      const baseUrl = normalizeBase(url)
      let secret = key.trim()
      if (secret && !/^[!-~]+$/.test(secret)) throw new Error('Check the API key for spaces or line breaks.')
      await requestAccess(baseUrl)
      signal.throwIfAborted()
      if (reuse && !secret && hasKey && saved?.baseUrl === baseUrl) {
        secret = await readEndpointKey(baseUrl)
      }
      const client = endpointClient(baseUrl, secret, signal)
      if (action === 'models') {
        const ids = await client.models()
        if (!signal.aborted) setModels(ids)
      } else {
        const result = await client.test(model.trim())
        if (signal.aborted) return
        verified.current = {baseUrl, key:secret}
        setProof(result)
      }
    } catch (err) {
      if (signal.aborted) return
      const message = err instanceof Error && err.name === 'Error' ? err.message :
        'Could not reach this API. Check the server, base URL and supported operations.'
      if (action === 'search') setSearchStatus({passed:false, message:'Search unverified · ' + message})
      else setError(message)
    } finally {
      if (!signal.aborted) setBusy(undefined)
    }
  }

  async function confirm() {
    const credential = verified.current
    if (busy && busy !== 'search') return
    request.current?.abort()
    setBusy('saving')
    try {
      let endpoint: Endpoint
      if (unchanged) {
        // Changing storage for a previously verified key doesn't require another network request.
        endpoint = saved
        if (rememberEndpoint !== (storage === 'local')) {
          const secret = await readEndpointKey(endpoint.baseUrl)
          await saveKey('endpointKey', {baseUrl:endpoint.baseUrl, key:secret}, rememberEndpoint)
        }
      } else if (proof && credential) {
        endpoint = {baseUrl:credential.baseUrl, model:model.trim(),
          protocol:proof.protocol, requiresKey:Boolean(credential.key)}
        await saveKey('endpointKey', credential.key ? credential : undefined, rememberEndpoint)
      } else return
      await chrome.storage.local.set({aiProvider:'openai', endpoint})
      close?.()
    } catch {
      setError('Could not save the endpoint. Please try again.')
    } finally {
      setBusy(undefined)
    }
  }

  return <form className="ai-settings endpoint" autoComplete="off" onSubmit={event => {
    event.preventDefault()
    void confirm()
  }}>
    <label>Base URL
      <input type="url" value={url} placeholder="http://localhost:11434/v1" required
        disabled={busy === 'saving'} spellCheck={false} onChange={e => {
          invalidate()
          setUrl(e.target.value)
          setKey('')
          setReuse(false)
          setRemember(false)
          setModels([])
        }}/>
    </label>
    <label>API key (optional)
      <input type="password" value={key} autoComplete="off" maxLength={1024} disabled={busy === 'saving'}
        placeholder={hasKey && reuse ? 'Key saved · Paste to replace' : 'Paste a key if required'}
        onChange={e => {
          invalidate()
          setKey(e.target.value)
          if (!e.target.value.trim()) setRemember(false)
          setReuse(false)
          setModels([])
        }}/>
    </label>
    <RememberKey checked={rememberEndpoint} onChange={setRemember} disabled={busy === 'saving' || (!key.trim() && !(hasKey && reuse))}/>
    {storage === 'unavailable' && <p role="status">The saved key is unavailable for this endpoint. Enter it again or remove it.</p>}
    {storage && (storage === 'unavailable' || url === saved?.baseUrl) && <button type="button" className="remove-key" disabled={!!busy} onClick={async () => {
      invalidate()
      setKey('')
      setReuse(false)
      setRemember(false)
      try {
        await saveKey('endpointKey', undefined)
      } catch {
        setError('Could not remove the key. Try again.')
      }
    }}>Remove endpoint key</button>}
    <div className="model-row">
      <label>Model
        <input type="text" list="model-options" value={model} required placeholder="Model ID"
          disabled={busy === 'saving'} onChange={e => {invalidate(); setModel(e.target.value)}}/>
      </label>
      <datalist id="model-options">{models.map(id => <option key={id} value={id}/>)}</datalist>
      <button type="button" className="secondary" disabled={!url.trim() || !!busy} onClick={() => run('models')}>
        {busy === 'models' ? 'Loading…' : 'Load models'}
      </button>
    </div>
    {!!models.length && !proof && <p role="status">{models.length} models available. Select one or type its ID.</p>}
    {!proof && <p>Use HTTPS or localhost. Loading models and running tests send your key to this server. Planning also sends your goal or list and focus time. Charges may apply.</p>}
    {busy === 'test' && <p role="status">Checking connection and breaking down a sample goal…</p>}
    {proof && <>
      <p className="verified" role="status"><CircleCheck size={16}/> Connected · {proof.stepCount} sample tasks</p>
      <div className="search-test">
        <span role="status" className={searchStatus?.passed ? 'passed' : undefined}>
          {busy === 'search' ? 'Checking the latest Python release…'
            : searchStatus?.message ?? <>Optional<br/>May check GitHub</>}
        </span>
        <button type="button" className="secondary" disabled={busy === 'saving'}
          onClick={() => busy === 'search' ? cancel() : run('search')}>
          <Search size={14}/>{busy === 'search' ? 'Cancel search' : 'Test web search'}
        </button>
      </div>
    </>}
    {error && <p role="alert">{error}</p>}
    <div className="ai-actions">
      {busy === 'test' || busy === 'models'
        ? <button type="button" className="secondary" onClick={cancel}>Cancel {busy === 'test' ? 'test' : 'loading'}</button>
        : <button type="button" className="secondary" disabled={!!busy || !url.trim() || !model.trim()}
            onClick={() => run('test')}><ListChecks size={16}/> Run AI test</button>}
      <button className="primary" disabled={(!proof && !unchanged) || (!!busy && busy !== 'search')}>Save preference</button>
    </div>
    {!close && <button type="button" onClick={useNano}>Use Gemini Nano</button>}
  </form>
}
