import assert from 'node:assert/strict'
import test from 'node:test'
import {askEndpoint, endpointClient, normalizeBase, requestAccess} from '../../../src/planning/endpoint/client.ts'
import {searchEvidence} from '../../../src/planning/endpoint/completion.ts'
import {verifyPythonCitation} from '../../../src/planning/endpoint/pythonCitation.ts'
import {samplePrompt} from '../../../src/planning/tasks.ts'

const baseUrl = 'http://127.0.0.1:1234/v1'
const signal = new AbortController().signal

function mockChrome(t) {
    const grant = t.mock.fn(async () => true)
    globalThis.chrome = {
        permissions: {request: grant, contains: grant},
    }
    t.after(() => {
        delete globalThis.chrome
    })
    return grant
}

test('only valid endpoint URLs request Chrome access, scoped to the normalized host', async t => {
    const grant = mockChrome(t)
    for (const invalid of [
        '', 'ftp://example.org/v1', 'https://user:secret@example.org', baseUrl + '/chat/completions?key=secret',
        'https://*.example.org', 'https://%2a.example.org', baseUrl + '/responses',
    ]) await assert.rejects(requestAccess(invalid))
    assert.equal(grant.mock.callCount(), 0)

    assert.equal(normalizeBase(baseUrl + '/chat/completions/'), baseUrl)
    await requestAccess('https://München.example:8443/custom/v1/')
    assert.deepEqual(grant.mock.calls[0].arguments, [{origins: ['https://xn--mnchen-3ya.example/*']}])
})

test('model discovery requires usable IDs and ignores malformed or duplicate entries', async t => {
    mockChrome(t)
    const replies = [{data: [null, {id: 1}, {id: ' '}]},
        {data: [null, {id: ' b '}, {id: 'a'}, {id: 'b'}]}]
    t.mock.method(globalThis, 'fetch', async () => Response.json(replies.shift()))
    const client = endpointClient(baseUrl, '', signal)
    await assert.rejects(client.models(), /No models found/)
    assert.deepEqual(await client.models(), ['a', 'b'])
})

test('search evidence requires completed search metadata and a valid source', () => {
    const search = {type: 'web_search_call', status: 'completed', action: {type: 'search'}}
    const part = {type: 'output_text', text: 'A headline', annotations: [{type: 'url_citation', url: 'https://science.nasa.gov/'}]}
    const result = (call, text) => ({output: [call, {type: 'message', content: [text]}]})
    const proof = data => searchEvidence(data, 'responses')
    assert.equal(proof(result(search, part)).source, 'science.nasa.gov')
    for (const bad of [
        result({...search, status: 'failed'}, part),
        result({...search, action: {type: 'open_page'}}, part),
        result(search, {...part, annotations: []}),
        result(search, {...part, annotations: [{type: 'url_citation', url: 'javascript:example'}]}),
        {...result(search, part), status: 'incomplete'},
    ]) assert.throws(() => proof(bad), /No completed web search/)
})

test('a rejected API key is never echoed or retried against another route', async t => {
    mockChrome(t)
    const fetch = t.mock.method(globalThis, 'fetch', async () => new Response('synthetic-secret', {status: 401}))
    const client = endpointClient(baseUrl, 'synthetic-secret', signal)
    await assert.rejects(client.test('my-model'), /Authentication failed/)
    assert.equal(fetch.mock.callCount(), 1)
    const [url, options] = fetch.mock.calls[0].arguments
    assert.equal(url, baseUrl + '/chat/completions')
    assert.equal(options.redirect, 'error')
    assert.equal(options.credentials, 'omit')
    assert.ok(!options.body.includes('synthetic-secret'))
})

test('model setup requires distinct sample tasks and rejects refused, truncated or echoed replies', async t => {
    mockChrome(t)
    const plan = '1. Research solar eclipses\n2. Draw a diagram'
    const replies = [
        {message: {content: '- Research solar eclipses\n1. Research solar eclipses.'}},
        {message: {content: plan, refusal: 'Request refused'}},
        {message: {content: plan}, finish_reason: 'length'},
        {message: {content: samplePrompt}},
        {message: {content: plan}},
    ]
    t.mock.method(globalThis, 'fetch', async () => Response.json({choices: [replies.shift()]}))
    const client = endpointClient(baseUrl, '', signal)
    while (replies.length > 1) await assert.rejects(client.test('local'), /distinct tasks/)
    assert.deepEqual(await client.test('local'), {protocol: 'chat/completions', stepCount: 2})
})

test('planning never sends a saved key to a different endpoint', async t => {
    mockChrome(t)
    const fetch = t.mock.method(globalThis, 'fetch', async () => {
    })
    chrome.storage = {
        local: {get: async () => ({aiProvider: 'openai', endpoint: {baseUrl, requiresKey: true}})},
        session: {get: async () => ({endpointKey: {baseUrl: baseUrl + '/other', key: 'synthetic-secret'}})},
    }
    await assert.rejects(askEndpoint('test', signal), /key missing/)
    assert.equal(fetch.mock.callCount(), 0)
})

test('missing, conflicting and misleading plain citations cannot trigger a lookup', async t => {
    const release = 'https://www.python.org/downloads/release/python-31410/'
    const fetch = t.mock.method(globalThis, 'fetch', async () => {
    })
    for (const answer of [
        'Python 3.14.10', '3.14.10 and 3.13.21 ' + release,
        'I cannot browse the web, but my guess is 3.14.10 ' + release,
        'Python 3.14.10rc1 ' + release, '3.14.9 ' + release,
        '3.14.10 https://python.org.example/downloads/',
        '3.14.10 https://other.test@python.org/downloads/',
        '3.14.10 https://github.com/someone/cpython/tags',
    ]) await assert.rejects(verifyPythonCitation(answer, signal), /Expected one/)
    assert.equal(fetch.mock.callCount(), 0)
})
