// The search test asks for one stable release and an official source. Never
// navigate to a model-provided URL or send the answer to the reference API.
const tagsUrl = 'https://api.github.com/repos/python/cpython/tags?per_page=100'

function citedRelease(answer: string, citations: string[]) {
    const linkPattern = /https?:\/\/[^\s<>"'`\])}]+/gi
    const links = answer.match(linkPattern) ?? []
    const text = answer.replace(linkPattern, '')
    // Reject guesses when the model says it cannot browse.
    if (/\b(?:cannot|can['’]t|couldn['’]t|unable to|no access to|don['’]t have|do not have)\b.{0,45}\b(?:brows\w*|search\w*|web|internet|live access)\b/i.test(text)) return
    const versions = new Set(Array.from(text.matchAll(/\bv?(3\.\d+\.\d+)\b(?!\.\d)/gi), match => match[1]))
    if (versions.size !== 1) return
    const [version] = versions
    const release = '/downloads/release/python-' + version.replaceAll('.', '')
    const ftp = '/ftp/python/' + version
    // Local agents may return a direct source archive instead of the release page.
    // Match both versions without following the download link.
    const pythonPaths = [release, '/downloads', '/downloads/source', ftp,
        ftp + '/Python-' + version + '.tgz', ftp + '/Python-' + version + '.tar.xz']
    for (const link of [...links, ...citations]) {
        const value = link.replace(/[.,;:!]+$/, '')
        if (!URL.canParse(value)) continue
        const url = new URL(value)
        if (url.protocol !== 'https:' || url.port || url.username || url.password) continue
        const path = url.pathname.replace(/\/$/, '')
        if (['www.python.org', 'python.org'].includes(url.hostname) && pythonPaths.includes(path)) {
            return {source: url.hostname, version}
        }
        // GitHub search tools often cite the tag listing or the tagged source tree.
        if (url.hostname === 'github.com' && [
            '/python/cpython/tags', '/python/cpython/releases', '/python/cpython/releases/latest',
            '/python/cpython/releases/tag/v' + version, '/python/cpython/tree/v' + version,
        ].includes(path)) {
            return {source: url.hostname, version}
        }
        if (url.hostname === 'api.github.com' && [
            '/repos/python/cpython/tags', '/repos/python/cpython/git/ref/tags/v' + version,
        ].includes(path)) {
            return {source: url.hostname, version}
        }
    }
}

async function latestStableRelease(signal: AbortSignal) {
    try {
        const response = await fetch(tagsUrl, {
            credentials: 'omit', redirect: 'error', cache: 'no-store', referrerPolicy: 'no-referrer',
            signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
        })
        if (response.ok) {
            const tags: { name: string }[] = await response.json()
            const releases = tags.map(tag => tag.name).filter(name => typeof name === 'string' && /^v3\.\d+\.\d+$/.test(name))
            const latest = releases.sort((a, b) => b.localeCompare(a, 'en', {numeric: true}))[0]
            if (latest) return latest.slice(1)
        }
    } catch {
        signal.throwIfAborted()
    }
    throw new Error('Could not check the latest CPython release on GitHub.')
}

export async function verifyPythonCitation(answer: string, signal: AbortSignal, citations: string[] = []) {
    signal.throwIfAborted()
    const cited = citedRelease(answer, citations)
    if (!cited) throw new Error('Expected one Python version and a matching python.org or CPython GitHub link.')
    const current = await latestStableRelease(signal)
    if (current !== cited.version) throw new Error('The cited version does not match the latest stable CPython release.')
    return cited
}
