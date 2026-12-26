import {parseTasks, planningPrompt} from './tasks.ts'
import {verifyPythonCitation} from './pythonCitation.ts'
import {answerText, searchEvidence, type Completion, type Protocol, type SearchProof} from './completion.ts'

export type Endpoint = {
  baseUrl: string
  model: string
  protocol: Protocol
  requiresKey: boolean
}
export type Credential = {baseUrl: string; key: string}
export type PlanningProof = {protocol: Protocol; stepCount: number}

export function normalizeBase(input: string) {
  let url: URL
  try {
    url = new URL(input.trim())
  } catch {
    throw new Error('Enter a complete base URL, including the protocol.')
  }
  const loopback = ['localhost', '127.0.0.1'].includes(url.hostname)
  if (url.protocol !== 'https:' && !(loopback && url.protocol === 'http:')) {
    throw new Error('Use HTTPS for remote servers. HTTP is available on localhost.')
  }
  if (url.username || url.password || /[?#]/.test(input) || url.hostname.includes('*')) {
    throw new Error('Remove credentials, wildcards, query strings and fragments from the URL.')
  }
  const base = url.href.replace(/\/+$/, '')
  if (/\/(responses|chat\/completions|models)$/i.test(base)) {
    throw new Error('Enter the base path, for example /v1, without the operation name.')
  }
  return base
}

function permissionFor(normalizedBase: string) {
  // Chrome grants host access across ports. Requests and keys stay bound to the full base URL.
  const {protocol, hostname} = new URL(normalizedBase)
  return {origins: [protocol + '//' + hostname + '/*']}
}

// Called directly from a user gesture, before reading any saved credentials.
export async function requestAccess(baseUrl: string) {
  if (!await chrome.permissions.request(permissionFor(normalizeBase(baseUrl)))) {
    throw new Error('Chrome needs permission to contact this host.')
  }
}

class RequestError extends Error {
  status: number
  constructor(status: number) {
    super(status === 401 || status === 403 ? 'Authentication failed. Check the endpoint key.'
      : status === 429 ? 'Endpoint rate limit reached. Try again later.'
      : 'Endpoint returned HTTP ' + status + '. Check the URL and supported operations.')
    this.status = status
  }
}

export function endpointClient(baseUrl: string, key: string, signal: AbortSignal) {
  const base = normalizeBase(baseUrl)
  const headers: Record<string, string> = {Accept:'application/json'}
  if (key) headers.Authorization = 'Bearer ' + key
  async function request(path:string, body?:object) {
    if (!await chrome.permissions.contains(permissionFor(base))) {
      throw new Error('Host permission is missing. Run the AI test to grant access.')
    }
    const response = await fetch(base + '/' + path, {
      method:body ? 'POST' : 'GET',
      headers:body ? {...headers, 'Content-Type':'application/json'} : headers,
      credentials:'omit', redirect:'error', cache:'no-store', referrerPolicy:'no-referrer',
      signal:AbortSignal.any([signal, AbortSignal.timeout(45_000)]),
      body:body ? JSON.stringify(body) : undefined,
    })
    if (!response.ok) throw new RequestError(response.status)
    return response.json()
  }

  async function models() {
    const data: {data?:{id:string}[]} = await request('models')
    const ids = data.data?.map(item => item.id).filter(id => typeof id === 'string' && id.trim())
    if (!ids?.length) throw new Error('No models found. You can enter a model ID manually.')
    return [...new Set(ids)].sort()
  }

  function complete(protocol: Protocol, model:string, prompt:string, search = false): Promise<Completion> {
    return protocol === 'responses'
      ? request(protocol, {model, input:prompt, store:false, ...(search && {tools:[{type:'web_search'}]})})
      : request(protocol, {model, messages:[{role:'user', content:prompt}], stream:false, ...(search && {web_search_options:{}})})
  }

  async function test(model:string): Promise<PlanningProof> {
    const sample = 'Prepare a short class presentation about solar eclipses'
    const prompt = planningPrompt(sample, 20)
    let protocol: Protocol = 'chat/completions'
    let result: Completion
    try {
      result = await complete(protocol, model, prompt)
    } catch (error) {
      if (!(error instanceof RequestError) || ![400,404,405,422,501].includes(error.status)) throw error
      signal.throwIfAborted()
      protocol = 'responses'
      result = await complete(protocol, model, prompt)
    }
    const answer = answerText(result, protocol)
    // A successful HTTP response can still be an echo, refusal or unrelated text.
    const steps = parseTasks(answer)
      .map(step => step.toLowerCase().replace(/\s+/g, ' ').replace(/[.!]+$/, ''))
      .filter(step => /\p{L}.*\s+.*\p{L}/u.test(step) && !/https?:\/\//.test(step) &&
        !step.endsWith(':') && !step.includes(sample.toLowerCase()) &&
        !/^(?:here (?:is|are)|sure\b|i (?:cannot|can['’]t|am unable)|sorry\b)/.test(step))
    const distinct = new Set(steps)
    if (answer.includes(prompt) || distinct.size < 2 || !steps.some(step =>
      /\b(solar|eclipses?|moon|sun|slides?|presentation|diagrams?|rehearse|outline|script|delivery)\b/i.test(step))) {
      throw new Error('Connected, but the model did not return two distinct tasks for the sample presentation.')
    }
    return {protocol, stepCount:distinct.size}
  }

  async function testSearch(protocol: Protocol, model:string): Promise<SearchProof> {
    const prompt = 'Search the web for the latest stable Python release. Reply with only its full version number and the official HTTPS release page URL on python.org. Exclude pre-releases and older versions.'
    let result: Completion
    try {
      result = await complete(protocol, model, prompt, true)
    } catch (error) {
      // Some agents run their own tools and reject explicit search options.
      if (!(error instanceof RequestError) || ![400,422].includes(error.status)) throw error
      signal.throwIfAborted()
      result = await complete(protocol, model, prompt)
    }
    try {
      return searchEvidence(result, protocol)
    } catch {
      const answer = answerText(result, protocol)
      if (!answer || (protocol === 'responses' && result.output?.some(item =>
        item.type === 'web_search_call' && item.status !== 'completed'))) {
        throw new Error('The server returned no completed search answer.')
      }
      return {protocol, ...await verifyPythonCitation(answer, signal)}
    }
  }
  return {models, test, testSearch, complete}
}

export async function askEndpoint(prompt:string, signal:AbortSignal) {
  const {aiProvider, endpoint} = await chrome.storage.local.get<{aiProvider?:string; endpoint?:Endpoint}>(['aiProvider','endpoint'])
  if (aiProvider !== 'openai' || !endpoint) throw new Error('Select a verified endpoint.')
  const {baseUrl, model, protocol, requiresKey} = endpoint
  let key = ''
  if (requiresKey) {
    const {endpointKey} = await chrome.storage.session.get<{endpointKey?:Credential}>('endpointKey')
    if (!endpointKey?.key || endpointKey.baseUrl !== baseUrl) throw new Error('Endpoint key missing.')
    key = endpointKey.key
  }
  const client = endpointClient(baseUrl, key, signal)
  return answerText(await client.complete(protocol, model, prompt), protocol)
}
