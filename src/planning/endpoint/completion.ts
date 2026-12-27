// Shared response handling for Chat Completions and Responses.
export type Protocol = 'responses' | 'chat/completions'
export type SearchProof = { protocol: Protocol; source: string; version?: string }

type Part = {
    type?: string
    text?: string
    annotations?: { type?: string; url?: string; url_citation?: { url?: string } }[]
}
type References = {
    citations?: (string | { url?: string })[]
    sources?: (string | { url?: string })[]
}
export type Completion = References & {
    error?: unknown
    status?: string
    output?: {
        type?: string
        status?: string
        action?: { type?: string; sources?: { url?: string }[] }
        content?: Part[]
    }[]
    choices?: {
        finish_reason?: string
        message?: References & { content?: string | Part[]; refusal?: string; annotations?: Part['annotations'] }
    }[]
}

export function answerText(data: Completion, protocol: Protocol) {
    if (data.error || (data.status && data.status !== 'completed')) return ''
    if (protocol === 'chat/completions') {
        const choice = data.choices?.[0]
        if (choice?.finish_reason && choice.finish_reason !== 'stop') return ''
        const message = choice?.message
        if (message?.refusal) return ''
        const content = message?.content
        const text = Array.isArray(content) ? content.filter(part => part.type === 'text').map(part => part.text).join('\n')
            : typeof content === 'string' ? content : ''
        // Some local models include private reasoning before their final answer.
        return text.trim().replace(/^<think>[\s\S]*?(?:<\/think>|$)/i, '').trim()
    }
    if (data.output?.some(item => item.type === 'message' && item.status && item.status !== 'completed')) return ''
    return data.output?.filter(item => item.type === 'message')
        .flatMap(item => item.content ?? []).filter(part => part.type === 'output_text')
        .map(part => part.text).join('\n').trim() ?? ''
}

// Some agents supply a separate list of links without tool execution records.
// Treat these like inline links and independently check the cited release.
export function citationLinks(data: Completion) {
    const message = data.choices?.[0]?.message
    return [data.citations, data.sources, message?.citations, message?.sources]
        .flatMap(list => Array.isArray(list) ? list : [])
        .map(item => typeof item === 'string' ? item : item?.url)
        .filter((url): url is string => typeof url === 'string')
}

// Do not treat a URL written by the model or an unexecuted tool request as proof.
export function searchEvidence(data: Completion, protocol: Protocol): SearchProof {
    const failed = new Error('No completed web search with a cited source.')
    if (!answerText(data, protocol)) throw failed
    const urls: (string | undefined)[] = []
    if (protocol === 'responses') {
        const searches = data.output?.filter(item => item.type === 'web_search_call' &&
            item.status === 'completed' && item.action?.type === 'search')
        if (!searches?.length) throw failed
        for (const search of searches) {
            for (const source of search.action?.sources ?? []) urls.push(source.url)
        }
        for (const item of data.output ?? []) {
            if (item.type !== 'message') continue
            for (const part of item.content ?? []) {
                if (part.type !== 'output_text') continue
                for (const note of part.annotations ?? []) if (note.type === 'url_citation') urls.push(note.url)
            }
        }
    } else {
        for (const note of data.choices?.[0]?.message?.annotations ?? []) {
            if (note.type === 'url_citation') urls.push(note.url_citation?.url ?? note.url)
        }
    }
    for (const value of urls) {
        if (!value || !URL.canParse(value)) continue
        const url = new URL(value)
        if (['https:', 'http:'].includes(url.protocol) && !url.username && !url.password) {
            return {protocol, source: url.hostname}
        }
    }
    throw failed
}
