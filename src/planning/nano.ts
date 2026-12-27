export type NanoState = 'unavailable' | 'downloadable' | 'downloading' | 'available'

type LanguageModelAPI = {
    availability(): Promise<NanoState>
    create(options: {
        signal?: AbortSignal
        monitor(monitor: EventTarget): void
    }): Promise<{
        prompt(text: string, options: { signal?: AbortSignal }): Promise<string>
        destroy(): void
    }>
}

function languageModel() {
    return (globalThis as { LanguageModel?: LanguageModelAPI }).LanguageModel
}

// Availability is safe to query. Only create() can initiate a model download.
export async function nanoAvailability(): Promise<NanoState> {
    try {
        return await languageModel()?.availability() ?? 'unavailable'
    } catch {
        return 'unavailable'
    }
}

export async function askNano(prompt: string, signal: AbortSignal, progress: (status: string) => void,
                              state: NanoState, allowDownload = false) {
    const model = languageModel()
    if (!model || state === 'unavailable' || (state !== 'available' && !allowDownload)) {
        throw new Error('Gemini Nano is not ready.')
    }
    signal.throwIfAborted()
    progress(state === 'available' ? 'Planning with Gemini Nano…' : 'Preparing the Gemini Nano download…')
    const session = await model.create({
        signal,
        monitor(monitor) {
            monitor.addEventListener('downloadprogress', event => {
                const percentage = Math.round((event as ProgressEvent).loaded * 100)
                progress(`Downloading Gemini Nano · ${percentage}%`)
            }, {signal})
        },
    })
    try {
        signal.throwIfAborted()
        if (state !== 'available') progress('Planning with Gemini Nano…')
        const answer = (await session.prompt(prompt, {signal})).trim()
        if (!answer) throw new Error('The model returned no answer.')
        return answer
    } finally {
        session.destroy()
    }
}
