// The search test asks for one stable release and an official source. Never
// navigate to a model-provided URL or send the answer to the reference API.
const tagsUrl = 'https://api.github.com/repos/python/cpython/tags?per_page=100'

function citedRelease(answer: string) {
  const links = answer.match(/https?:\/\/[^\s<>"'`\])}]+/gi) ?? []
  const text = answer.replace(/https?:\/\/\S+/gi, '')
  // A model may explicitly disclaim browsing before offering a best guess.
  if (/\b(?:cannot|can['’]t|couldn['’]t|unable to|no access to|don['’]t have|do not have)\b.{0,45}\b(?:brows\w*|search\w*|web|internet|live access)\b/i.test(text)) return
  const versions = new Set(Array.from(text.matchAll(/\bv?(3\.\d+\.\d+)\b(?!\.\d)/gi), match => match[1]))
  if (versions.size !== 1) return
  const [version] = versions
  const release = '/downloads/release/python-' + version.replaceAll('.', '')
  for (const link of links) {
    const value = link.replace(/[.,;:!]+$/, '')
    if (!URL.canParse(value)) continue
    const url = new URL(value)
    if (url.protocol !== 'https:' || url.port || url.username || url.password ||
        !['www.python.org', 'python.org'].includes(url.hostname)) continue
    const path = url.pathname.replace(/\/$/, '')
    if (path === release || path === '/downloads' || path === '/downloads/source') {
      return {source:url.hostname, version}
    }
  }
}

async function latestStableRelease(signal: AbortSignal) {
  try {
    const response = await fetch(tagsUrl, {
      credentials:'omit', redirect:'error', cache:'no-store', referrerPolicy:'no-referrer',
      signal:AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
    })
    if (response.ok) {
      const tags: {name:string}[] = await response.json()
      const releases = tags.map(tag => tag.name).filter(name => typeof name === 'string' && /^v3\.\d+\.\d+$/.test(name))
      const latest = releases.sort((a, b) => b.localeCompare(a, 'en', {numeric:true}))[0]
      if (latest) return latest.slice(1)
    }
  } catch {
    signal.throwIfAborted()
  }
  throw new Error('Could not check the latest CPython release on GitHub.')
}

export async function verifyPythonCitation(answer: string, signal: AbortSignal) {
  signal.throwIfAborted()
  const cited = citedRelease(answer)
  if (!cited) throw new Error('Expected one Python version and a matching python.org download link.')
  const current = await latestStableRelease(signal)
  if (current !== cited.version) throw new Error('The cited version does not match the latest stable CPython release.')
  return cited
}
