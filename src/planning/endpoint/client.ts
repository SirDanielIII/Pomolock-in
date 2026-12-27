import {samplePrompt, validateSample} from '../tasks.ts'
import {verifyPythonCitation} from './pythonCitation.ts'
import {answerText, citationLinks, searchEvidence, type Completion, type Protocol, type SearchProof} from './completion.ts'
import {readEndpointKey} from '../credentials.ts'

export type Endpoint = {
    baseUrl: string
    model: string
    protocol: Protocol
    requiresKey: boolean
}
export type PlanningProof = { protocol: Protocol; stepCount: number }

export function normalizeBase(input: string) {
    let url: URL
    try {
        url = new URL(input.trim())
    } catch {
        throw new Error('Enter a complete base URL, including the protocol.')
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') {
        throw new Error('Enter an HTTP or HTTPS URL.')
    }
    if (url.username || url.password || /[?#]/.test(input) || url.hostname.includes('*')) {
        throw new Error('Remove credentials, wildcards, query strings and fragments from the URL.')
    }
    const path = url.pathname.replace(/\/+$/, '').replace(/\/chat\/completions$/i, '').replace(/\/+$/, '')
    if (/\/(responses|chat\/completions|models)$/i.test(path)) {
        throw new Error('Enter the base path, for example /v1, without the operation name.')
    }
    return url.origin + path
}

// Accept a raw token or a copied Authorization header without doubling "Bearer".
export function normalizeEndpointKey(input: string) {
    const value = input.replace(/[\u200B-\u200D\u2060\uFEFF]/g, '').trim()
    if (!value) return ''
    const token = value.replace(/^(?:authorization:\s*)?bearer(?:\s+|$)/i, '').replace(/\s/g, '')
    if (!/^[!-~]+$/.test(token)) {
        throw new Error('Paste the API key as plain text, without formatting.')
    }
    return token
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
    const headers: Record<string, string> = {Accept: 'application/json'}
    if (key) headers.Authorization = 'Bearer ' + key

    async function request(path: string, body?: object, timeout = 45_000) {
        if (!await chrome.permissions.contains(permissionFor(base))) {
            throw new Error('Host permission is missing. Load models again to grant access.')
        }
        const response = await fetch(base + '/' + path, {
            method: body ? 'POST' : 'GET',
            headers: body ? {...headers, 'Content-Type': 'application/json'} : headers,
            credentials: 'omit', redirect: 'error', cache: 'no-store', referrerPolicy: 'no-referrer',
            signal: AbortSignal.any([signal, AbortSignal.timeout(timeout)]),
            body: body ? JSON.stringify(body) : undefined,
        })
        if (!response.ok) throw new RequestError(response.status)
        return response.json()
    }

    async function models() {
        const result: { data?: { id?: string }[] } = await request('models')
        const ids = new Set<string>()
        if (Array.isArray(result?.data)) {
            for (const item of result.data) {
                if (typeof item?.id === 'string' && item.id.trim()) ids.add(item.id.trim())
            }
        }
        if (!ids.size) throw new Error('No models found. Check the URL and make sure your server has a model available.')
        return [...ids].sort()
    }

    function complete(protocol: Protocol, model: string, prompt: string, search = false, timeout?: number): Promise<Completion> {
        return protocol === 'responses'
            ? request(protocol, {model, input: prompt, store: false, ...(search && {tools: [{type: 'web_search'}]})}, timeout)
            : request(protocol, {model, messages: [{role: 'user', content: prompt}], stream: false, ...(search && {web_search_options: {}})}, timeout)
    }

    async function test(model: string): Promise<PlanningProof> {
        let protocol: Protocol = 'chat/completions'
        let result: Completion
        try {
            result = await complete(protocol, model, samplePrompt)
        } catch (error) {
            if (!(error instanceof RequestError) || ![400, 404, 405, 422, 501].includes(error.status)) throw error
            signal.throwIfAborted()
            protocol = 'responses'
            result = await complete(protocol, model, samplePrompt)
        }
        const answer = answerText(result, protocol)
        return {protocol, stepCount: validateSample(answer)}
    }

    async function testSearch(protocol: Protocol, model: string): Promise<SearchProof> {
        const prompt = 'Search the web for the latest stable Python 3 release using python.org/downloads or GitHub python/cpython tags. One source is enough. Ignore pre-releases. Return only two lines: the full version (3.x.y), then the raw HTTPS source URL.'
        // A tool call and a second model turn can take longer than a normal plan.
        const searchTimeout = 120_000
        let result: Completion
        try {
            result = await complete(protocol, model, prompt, true, searchTimeout)
        } catch (error) {
            // Some agents run their own tools and reject explicit search options.
            if (!(error instanceof RequestError) || ![400, 422].includes(error.status)) throw error
            signal.throwIfAborted()
            result = await complete(protocol, model, prompt, false, searchTimeout)
        }
        try {
            return searchEvidence(result, protocol)
        } catch {
            const answer = answerText(result, protocol)
            if (!answer || (protocol === 'responses' && result.output?.some(item =>
                item.type === 'web_search_call' && item.status !== 'completed'))) {
                throw new Error('The server returned no completed search answer.')
            }
            return {protocol, ...await verifyPythonCitation(answer, signal, citationLinks(result))}
        }
    }

    return {models, test, testSearch, complete}
}

export async function askEndpoint(prompt: string, signal: AbortSignal) {
    const {aiProvider, endpoint} = await chrome.storage.local.get<{ aiProvider?: string; endpoint?: Endpoint }>(['aiProvider', 'endpoint'])
    if (aiProvider !== 'openai' || !endpoint) throw new Error('Select a verified endpoint.')
    const {baseUrl, model, protocol, requiresKey} = endpoint
    const key = requiresKey ? await readEndpointKey(baseUrl) : ''
    const client = endpointClient(baseUrl, key, signal)
    return answerText(await client.complete(protocol, model, prompt), protocol)
}
