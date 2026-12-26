import {useEffect, useRef, useState} from 'react'
import {CircleCheck, ListChecks, Search} from 'lucide-react'
import {
  endpointClient, normalizeBase, requestAccess,
  type Credential, type Endpoint, type PlanningProof,
} from './endpoint'

type Props = {saved?: Endpoint; hasKey: boolean; close?: () => void; useNano: () => Promise<void>}

export default function EndpointSettings({saved, hasKey, close, useNano}: Props) {
  const [url, setUrl] = useState(saved?.baseUrl ?? 'http://localhost:11434/v1')
  const [model, setModel] = useState(saved?.model ?? '')
  const [key, setKey] = useState('')
  const [reuse, setReuse] = useState(hasKey)
  const [models, setModels] = useState<string[]>([])
  const [busy, setBusy] = useState<'models' | 'test' | 'search' | 'saving'>()
  const [error, setError] = useState('')
  const [proof, setProof] = useState<PlanningProof>()
  const [searchStatus, setSearchStatus] = useState<{passed: boolean; message: string}>()
  const request = useRef<AbortController | null>(null)
  const verified = useRef<Credential | null>(null)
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
        const {endpointKey} = await chrome.storage.session.get<{endpointKey?:Credential}>('endpointKey')
        if (endpointKey?.baseUrl !== baseUrl) throw new Error('Enter the key again for this session.')
        secret = endpointKey.key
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
    if (!proof || !credential || (busy && busy !== 'search')) return
    request.current?.abort()
    setBusy('saving')
    try {
      const endpoint: Endpoint = {baseUrl:credential.baseUrl, model:model.trim(),
        protocol:proof.protocol, requiresKey:Boolean(credential.key)}
      if (credential.key) await chrome.storage.session.set({endpointKey:credential})
      else await chrome.storage.session.remove('endpointKey')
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
          setModels([])
        }}/>
    </label>
    <label>API key (optional)
      <input type="password" value={key} autoComplete="off" maxLength={1024} disabled={busy === 'saving'}
        placeholder={hasKey && reuse ? 'Session key saved · Paste to replace' : 'For this Chrome session only'}
        onChange={e => {invalidate(); setKey(e.target.value); setReuse(false); setModels([])}}/>
    </label>
    {hasKey && <button type="button" className="remove-key" disabled={!!busy} onClick={async () => {
      invalidate()
      setKey('')
      setReuse(false)
      try {
        await chrome.storage.session.remove('endpointKey')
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
    {!proof && <p>Use HTTPS or localhost. Web search is optional. Planning sends your goal or list and focus time to this server. Charges may apply.</p>}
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
      <button className="primary" disabled={!proof || busy === 'saving'}>Save preference</button>
    </div>
    {!close && <button type="button" onClick={useNano}>Use Gemini Nano</button>}
  </form>
}
