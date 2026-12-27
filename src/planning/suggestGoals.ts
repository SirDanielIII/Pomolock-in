import {parseTasks, planningPrompt} from './tasks.ts'
import {askEndpoint} from './endpoint.ts'
import {readKey} from './credentials.ts'

export const providerNames = {api: 'Gemini API', nano: 'Gemini Nano', openai: 'OpenAI-compatible'} as const
export type Provider = keyof typeof providerNames
export type Plan = {
  steps: string[]
  source: (typeof providerNames)[Provider] | 'Local template'
  notice?: string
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
    if ([400, 401, 403].includes(response.status)) return { notice: 'Google rejected the request. Check your API key in Settings.' }
    if (response.status === 429) {
      await rememberRateLimit(response, key)
      return { notice: 'Gemini API usage limit reached. Switching to local planning.' }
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

type LanguageModelAPI = {
  availability(): Promise<'unavailable' | 'downloadable' | 'downloading' | 'available'>
  create(options: {
    signal?: AbortSignal
    monitor(monitor: EventTarget): void
  }): Promise<{
    prompt(text: string, options: { signal?: AbortSignal }): Promise<string>
    destroy(): void
  }>
}

// The Prompt API is optional. Chrome handles the on-device Gemini Nano model.
async function askNano(prompt: string, signal: AbortSignal, progress: (status: string) => void) {
  const model = (globalThis as { LanguageModel?: LanguageModelAPI }).LanguageModel
  const state = await model?.availability()
  if (!model || state === 'unavailable') throw new Error('On-device AI is unavailable in this browser.')
  signal.throwIfAborted()
  if (state !== 'available') progress('Preparing the Gemini Nano download…')
  const session = await model.create({
    signal,
    monitor(monitor) {
      monitor.addEventListener('downloadprogress', event => {
        const percentage = Math.round((event as ProgressEvent).loaded * 100)
        progress(`Downloading Gemini Nano · ${percentage}%`)
      })
    },
  })
  try {
    progress('Planning with Gemini Nano…')
    const answer = (await session.prompt(prompt, { signal })).trim()
    if (!answer) throw new Error('The model returned no answer.')
    return answer
  } finally {
    session.destroy()
  }
}

// Give users without the Prompt API an editable starting point, clearly labeled as a template.
function template(input: string | string[]) {
  const topic = (typeof input === 'string' ? input : input[input.length - 1]).slice(0, 140)
  if (Array.isArray(input)) return [`Review “${topic}” and note any gaps`]
  let steps = ['Define what done looks like', 'Gather the materials', 'Complete the first pass', 'Check the result']
  if (/\b(study|learn|revise|exam|quiz)\b/i.test(topic)) {
    steps = ['List the key concepts', 'Write a practice question for each', 'Answer from memory', 'Review any mistakes']
  } else if (/\b(write|report|essay|presentation|slides)\b/i.test(topic)) {
    steps = ['Outline three main points', 'Find supporting examples', 'Draft each section', 'Edit for clarity']
  } else if (/\b(code|implement|fix|bug|build)\b/i.test(topic)) {
    steps = ['Describe the expected behavior', 'Write a test case', 'Make the smallest working change', 'Run the tests']
  }
  return steps.map(step => `${step} · ${topic}`)
}

export async function suggestGoals(
  input: string | string[],
  minutes: number,
  signal: AbortSignal,
  progress: (status: string) => void,
  provider: Provider,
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
        notice = 'Gemini API usage limit reached. Using local planning for now.'
      } else if (geminiKey) {
        progress('Planning with the Gemini API…')
        const result = await askCloud(prompt, geminiKey, signal)
        signal.throwIfAborted()
        const steps = parse(result.answer ?? '')
        if (steps.length) return { steps, source: 'Gemini API' }
        notice = result.notice ?? 'Gemini API returned no usable suggestions.'
      }
    } catch {
      signal.throwIfAborted()
      notice = 'Could not reach the Gemini API.'
    }
  }
  try {
    const steps = parse(await askNano(prompt, signal, progress))
    signal.throwIfAborted()
    if (steps.length) return { steps, source: 'Gemini Nano', notice }
  } catch {
    signal.throwIfAborted()
  }
  return { steps: template(input), source: 'Local template', notice: notice ?? 'Gemini Nano unavailable.' }
}
