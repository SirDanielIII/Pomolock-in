import {parseTasks, planningPrompt, samplePrompt, validateSample} from './tasks.ts'
import {askNano, nanoAvailability, type NanoState} from './nano.ts'
import {askEndpoint} from './endpoint/client.ts'
import {readKey} from './credentials.ts'

export const providerNames = {api: 'Gemini API', nano: 'Gemini Nano', openai: 'OpenAI-Compatible'} as const
export type Provider = keyof typeof providerNames
export type Plan = {
    steps: string[]
    source?: (typeof providerNames)[Provider]
    notice?: string
    offerNano?: Exclude<NanoState, 'unavailable'>
}

const failedRequest = {
    api: 'Could not reach the Gemini API.',
    openai: 'Endpoint unavailable. Check the model and key in Settings.',
    nano: 'Nano couldn’t make a plan. Try again or change providers.',
}
const emptyPlan = {
    api: 'Gemini API returned no usable suggestions.',
    openai: 'Your model returned no usable suggestions.',
    nano: 'Nano didn’t return any suggestions.',
}

// Follow Google's lightweight model family without spending a request on model discovery.
const endpoint = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-lite-latest:generateContent'

async function rememberRateLimit(response: Response, key: string) {
    const now = Date.now()
    const retry = response.headers.get('Retry-After')
    let until = retry && /^\d+$/.test(retry) ? now + Number(retry) * 1000 : Date.parse(retry ?? '')
    if (!Number.isFinite(until) || until <= now) {
        // Google may supply a protobuf Duration in the error body instead of an HTTP header.
        const data = await response.json().catch(() => null)
        const details = data?.error?.details
        const info = Array.isArray(details) && details.find(item => item?.['@type'] === 'type.googleapis.com/google.rpc.RetryInfo')
        const seconds = Number(/^(\d+(?:\.\d+)?)s$/.exec(info?.retryDelay)?.[1])
        until = now + (Number.isFinite(seconds) && seconds > 0 ? Math.ceil(seconds * 1000) : 60_000)
    }
    const {geminiKey, geminiRetryAt} = await geminiCredentials()
    if (geminiKey === key && (geminiRetryAt ?? 0) < until) {
        await chrome.storage.session.set({geminiRetryAt: until})
    }
}

async function geminiCredentials() {
    const [saved, {geminiRetryAt}] = await Promise.all([
        readKey('geminiKey'),
        chrome.storage.session.get<{ geminiRetryAt?: number }>('geminiRetryAt'),
    ])
    return {geminiKey: saved?.value, geminiRetryAt}
}

// Keep credentials out of URLs, prompts, redirects, logs and error messages.
async function askCloud(prompt: string, key: string, signal: AbortSignal) {
    const response = await fetch(endpoint, {
        method: 'POST',
        headers: {'Content-Type': 'application/json', 'x-goog-api-key': key},
        credentials: 'omit',
        redirect: 'error',
        referrerPolicy: 'no-referrer',
        signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]),
        body: JSON.stringify({
            contents: [{parts: [{text: prompt}]}],
            generationConfig: {maxOutputTokens: 384},
        }),
    })
    if (!response.ok) {
        if ([400, 401, 403].includes(response.status)) return {notice: 'Google rejected the request. Check that your key is valid and has access to the Gemini API.'}
        if (response.status === 429) {
            await rememberRateLimit(response, key)
            return {notice: 'Gemini API usage limit reached.'}
        }
        return {notice: 'Gemini API unavailable.'}
    }
    const data = await response.json()
    const candidate = data.candidates?.[0]
    if (candidate?.finishReason && candidate.finishReason !== 'STOP') {
        return {notice: 'Gemini API returned an incomplete plan.'}
    }
    const parts: { text?: string; thought?: boolean }[] = candidate?.content?.parts ?? []
    // Gemini can split a sentence between parts. Only its own newlines mark tasks.
    return {answer: parts.filter(part => !part.thought).map(part => part.text).join('')}
}

export async function checkGeminiKey(key: string, signal: AbortSignal) {
    const result = await askCloud(samplePrompt, key, signal).catch(() => ({notice: failedRequest.api}))
    if (!('answer' in result)) return result.notice
    try {
        validateSample(result.answer ?? '')
        return ''
    } catch {
        return 'Gemini API did not return a usable sample plan.'
    }
}

export async function suggestGoals(
    input: string | string[],
    minutes: number,
    signal: AbortSignal,
    progress: (status: string) => void,
    provider: Provider,
    allowDownload = false,
): Promise<Plan> {
    signal.throwIfAborted()
    const prompt = planningPrompt(input, minutes)
    let answer = ''
    let notice: string | undefined
    try {
        if (provider === 'openai') {
            progress('Planning with your selected model…')
            answer = await askEndpoint(prompt, signal)
        } else if (provider === 'api') {
            const {geminiKey, geminiRetryAt} = await geminiCredentials()
            signal.throwIfAborted()
            if (geminiRetryAt && geminiRetryAt > Date.now()) {
                notice = 'Gemini API usage limit reached.'
            } else if (geminiKey) {
                progress('Planning with the Gemini API…')
                const result = await askCloud(prompt, geminiKey, signal)
                answer = result.answer ?? ''
                notice = result.notice
            } else {
                notice = 'Add your Gemini API key in Settings.'
            }
        } else if (provider === 'nano') {
            const state = await nanoAvailability()
            signal.throwIfAborted()
            if (state === 'unavailable') return {steps: [], notice: 'Nano isn’t available in this browser.'}
            if (state !== 'available' && !allowDownload) return {steps: [], offerNano: state}
            answer = await askNano(prompt, signal, progress, state, allowDownload)
        }
    } catch {
        notice = failedRequest[provider]
    }
    signal.throwIfAborted()
    const steps = parseTasks(answer, Array.isArray(input))
    if (steps.length) return {steps, source: providerNames[provider]}
    notice ??= emptyPlan[provider]

    // A failed remote request can offer Nano. Only an explicit choice starts it.
    if (provider !== 'nano') {
        const state = await nanoAvailability()
        signal.throwIfAborted()
        if (state !== 'unavailable') return {steps, notice, offerNano: state}
    }
    return {steps, notice}
}
