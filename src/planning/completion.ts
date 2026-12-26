// Shared response handling for Chat Completions and Responses.
export type Protocol = 'responses' | 'chat/completions'
export type SearchProof = {protocol: Protocol; source: string; version?: string}

type Part = {
  type?: string
  text?: string
  annotations?: {type?:string; url?:string; url_citation?:{url?:string}}[]
}
export type Completion = {
  error?: unknown
  status?: string
  output?: {
    type?: string
    status?: string
    action?: {type?:string; sources?:{url?:string}[]}
    content?: Part[]
  }[]
  choices?: {
    finish_reason?: string
    message?: {content?:string; refusal?:string; annotations?:Part['annotations']}
  }[]
}

export function answerText(data: Completion, protocol: Protocol) {
  if (data.error || (data.status && data.status !== 'completed')) return ''
  if (protocol === 'chat/completions') {
    const choice = data.choices?.[0]
    if (choice?.finish_reason && choice.finish_reason !== 'stop') return ''
    const message = choice?.message
    return !message?.refusal && typeof message?.content === 'string' ? message.content.trim() : ''
  }
  if (data.output?.some(item => item.type === 'message' && item.status && item.status !== 'completed')) return ''
  return data.output?.filter(item => item.type === 'message')
    .flatMap(item => item.content ?? []).filter(part => part.type === 'output_text')
    .map(part => part.text).join('\n').trim() ?? ''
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
      if (note.type === 'url_citation') urls.push(note.url_citation?.url)
    }
  }
  for (const value of urls) {
    if (!value || !URL.canParse(value)) continue
    const url = new URL(value)
    if (['https:', 'http:'].includes(url.protocol) && !url.username && !url.password) {
      return {protocol, source:url.hostname}
    }
  }
  throw failed
}
