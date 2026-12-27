import {parseTasks, planningPrompt, samplePrompt, validateSample} from './tasks.ts'
import {askNano, nanoAvailability, type NanoState} from './nano.ts'
import {askEndpoint} from './endpoint.ts'
import {readKey} from './credentials.ts'

export const providerNames = {api: 'Gemini API', nano: 'Gemini Nano', openai: 'OpenAI-compatible'} as const
export type Provider = keyof typeof providerNames
export type Plan = {
  steps: string[]
  source?: (typeof providerNames)[Provider]
  notice?: string
  offerNano?: Exclude<NanoState, 'unavailable'>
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
    await chrome.storage.session.set({ geminiRetryAt: until })
  }
}

async function geminiCredentials() {
  const [saved, {geminiRetryAt}] = await Promise.all([
    readKey('geminiKey'),
    chrome.storage.session.get<{geminiRetryAt?:number}>('geminiRetryAt'),
  ])
  return {geminiKey:saved?.value, geminiRetryAt}
}

// Keep credentials out of URLs, prompts, redirects, logs and error messages.
async function askCloud(prompt: string, key: string, signal: AbortSignal) {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]),
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { maxOutputTokens: 384 },
    }),
  })
  if (!response.ok) {
    if ([400, 401, 403].includes(response.status)) return { notice: 'Google rejected the request. Check that your key is valid and has access to the Gemini API.' }
    if (response.status === 429) {
      await rememberRateLimit(response, key)
      return { notice: 'Gemini API usage limit reached.' }
    }
    return { notice: 'Gemini API unavailable.' }
  }
  const data = await response.json()
  const candidate = data.candidates?.[0]
  if (candidate?.finishReason && candidate.finishReason !== 'STOP') {
    return { notice: 'Gemini API returned an incomplete plan.' }
  }
  const parts: { text?: string; thought?: boolean }[] = candidate?.content?.parts ?? []
  return { answer: parts.filter(part => !part.thought).map(part => part.text).join('\n') }
}

export async function checkGeminiKey(key: string, signal: AbortSignal) {
  const result = await askCloud(samplePrompt, key, signal).catch(() => ({notice:'Could not reach the Gemini API.'}))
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
  const parse = (answer:string) => parseTasks(answer, Array.isArray(input))

  let notice: string | undefined
  if (provider === 'openai') {
    progress('Planning with your selected model…')
    try {
      const steps = parse(await askEndpoint(prompt, signal))
      signal.throwIfAborted()
      if (steps.length) return {steps, source:'OpenAI-compatible'}
      notice = 'Your model returned no usable suggestions.'
    } catch {
      signal.throwIfAborted()
      notice = 'Endpoint unavailable. Check the model and key in Settings.'
    }
  }
  if (provider === 'api') {
    try {
      const {geminiKey, geminiRetryAt} = await geminiCredentials()
      signal.throwIfAborted()
      if (geminiRetryAt && geminiRetryAt > Date.now()) {
        notice = 'Gemini API usage limit reached.'
      } else if (geminiKey) {
        progress('Planning with the Gemini API…')
        const result = await askCloud(prompt, geminiKey, signal)
        signal.throwIfAborted()
        const steps = parse(result.answer ?? '')
        if (steps.length) return { steps, source: 'Gemini API' }
        notice = result.notice ?? 'Gemini API returned no usable suggestions.'
      } else {
        notice = 'Add your Gemini API key in Settings.'
      }
    } catch {
      signal.throwIfAborted()
      notice = 'Could not reach the Gemini API.'
    }
  }
  const state = await nanoAvailability()
  signal.throwIfAborted()
  if (state !== 'unavailable') {
    if (provider !== 'nano' || (state !== 'available' && !allowDownload)) {
      return {steps:[], notice, offerNano:state}
    }
    try {
      const steps = parse(await askNano(prompt, signal, progress, state, allowDownload))
      signal.throwIfAborted()
      if (steps.length) return {steps, source:'Gemini Nano'}
      notice = 'Nano didn’t return any suggestions.'
    } catch {
      signal.throwIfAborted()
      notice = 'Nano couldn’t make a plan. Try again or change providers.'
    }
  }
  return {steps:[], notice:notice ?? 'Nano isn’t available in this browser.'}
}
