import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import {askEndpoint, endpointClient, normalizeBase, normalizeEndpointKey, requestAccess} from '../../src/planning/endpoint.ts'
import {searchEvidence} from '../../src/planning/completion.ts'
import {verifyPythonCitation} from '../../src/planning/pythonCitation.ts'

const baseUrl = 'http://127.0.0.1:1234/v1'
const manifest = JSON.parse(readFileSync(new URL('../../public/manifest.json', import.meta.url)))
const signal = new AbortController().signal

function mockChrome(t) {
  const grant = t.mock.fn(async () => true)
  globalThis.chrome = {
    permissions:{request:grant, contains:grant},
  }
  t.after(() => {delete globalThis.chrome})
  return grant
}

test('accepts HTTP and HTTPS paths and rejects credentials, queries and unsupported protocols', () => {
  assert.equal(normalizeBase(' http://localhost:8080/custom/v1/ '), 'http://localhost:8080/custom/v1')
  assert.equal(normalizeBase('https://api.openai.com/v1/'), 'https://api.openai.com/v1')
  for (const invalid of ['', 'file:///v1', 'https://key@example.org/', 'https://example.org/?token=x',
    'ftp://example.org/v1', 'https://example.org/v1/responses', 'http://localhost:1234/models']) {
    assert.throws(() => normalizeBase(invalid))
  }
})

test('a chat completions URL resolves to the same base for discovery and planning', () => {
  for (const base of [baseUrl, 'http://192.168.1.10:8080/api/v1', 'https://example.org', 'https://example.org:8443/team/v1']) {
    assert.equal(normalizeBase(base + '/chat/completions'), base)
    assert.equal(normalizeBase(base + '/chat/completions/'), base)
  }
  assert.equal(normalizeBase('https://chat/completions'), 'https://chat/completions')
  assert.throws(() => normalizeBase(baseUrl + '/chat/completions?key=secret'))
})

test('copied bearer credentials are normalized without printing the key in errors', () => {
  for (const value of ['  sk-test  ', 'Bearer sk-test', 'Authorization: Bearer  sk-test', 'sk-\u200bte st\n']) {
    assert.equal(normalizeEndpointKey(value), 'sk-test')
  }
  assert.equal(normalizeEndpointKey('   '), '')
  assert.throws(() => normalizeEndpointKey('Bearer '), /plain text/)
  assert.throws(() => normalizeEndpointKey('sk-test\u0000'), {message:'Paste the API key as plain text, without formatting.'})
})

test('model discovery requires usable IDs and ignores malformed or duplicate entries', async t => {
  mockChrome(t)
  const replies = [null, {}, {data:[]}, {data:[null, {id:1}, {id:' '}]},
    {data:[null, {id:' b '}, {id:'a'}, {id:'b'}]}]
  t.mock.method(globalThis, 'fetch', async () => Response.json(replies.shift()))
  const client = endpointClient(baseUrl, '', signal)
  while (replies.length > 1) await assert.rejects(client.models(), /No models found/)
  assert.deepEqual(await client.models(), ['a', 'b'])
})

test('HTTP and HTTPS host access are optional and both schemes are allowed by the connection policy', () => {
  assert.deepEqual(manifest.host_permissions, ['https://generativelanguage.googleapis.com/*'])
  assert.deepEqual(manifest.optional_host_permissions, ['https://*/*','http://*/*'])
  const policy = manifest.content_security_policy.extension_pages
  const connect = policy.split(';').map(s => s.trim()).find(s => s.startsWith('connect-src '))
  assert.deepEqual(new Set(connect.split(/\s+/).slice(1)), new Set(["'self'", 'https:', 'http:']))
})

test('Chrome is asked only for the normalized scheme and hostname entered by the user', async t => {
  const grant = mockChrome(t)
  for (const invalid of ['https://*.example.org', 'https://%2a.example.org', 'https://*/*',
    'http://*.example.org', 'ftp://localhost.example.org', 'https://user:secret@example.org']) {
    await assert.rejects(requestAccess(invalid))
  }
  assert.equal(grant.mock.callCount(), 0)
  for (const [url, pattern] of [
    [baseUrl, 'http://127.0.0.1/*'],
    ['http://192.168.1.10:1234/v1', 'http://192.168.1.10/*'],
    ['https://Other.Example.org:8443/custom/v1/', 'https://other.example.org/*'],
    ['https://münchen.example/v1', 'https://xn--mnchen-3ya.example/*'],
    ['https://192.168.0.42:1234/api', 'https://192.168.0.42/*'],
  ]) {
    await requestAccess(url)
    assert.deepEqual(grant.mock.calls.at(-1).arguments, [{origins:[pattern]}])
  }
})

test('search evidence requires completed search metadata and a valid source', () => {
  const search = {type:'web_search_call', status:'completed', action:{type:'search'}}
  const part = {type:'output_text', text:'A headline', annotations:[{type:'url_citation', url:'https://science.nasa.gov/'}]}
  const result = (call, text) => ({output:[call, {type:'message', content:[text]}]})
  const proof = data => searchEvidence(data, 'responses')
  assert.equal(proof(result(search, part)).source, 'science.nasa.gov')
  for (const bad of [
    result({...search, status:'failed'}, part),
    result({...search, action:{type:'open_page'}}, part),
    result({...search, type:'function_call'}, part),
    result(search, {...part, annotations:[]}),
    result(search, {...part, annotations:[{type:'url_citation',url:'javascript:example'}]}),
    result(search, {...part, text:''}),
    {...result(search, part), status:'incomplete'},
  ]) assert.throws(() => proof(bad), /No completed web search/)
})

test('a rejected API key is never echoed or retried against another route', async t => {
  mockChrome(t)
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response('synthetic-secret', {status:401}))
  const client = endpointClient(baseUrl, 'synthetic-secret', signal)
  await assert.rejects(client.test('my-model'), /Authentication failed/)
  assert.equal(fetch.mock.callCount(), 1)
  const [url, options] = fetch.mock.calls[0].arguments
  assert.equal(url, baseUrl + '/chat/completions')
  assert.equal(options.redirect, 'error')
  assert.equal(options.credentials, 'omit')
  assert.ok(!options.body.includes('synthetic-secret'))
})

test('the AI test accepts distinct sample tasks and rejects duplicate, unrelated, incomplete and echoed text', async t => {
  mockChrome(t)
  const plan = '1. Research solar eclipses\n2. Draw a diagram'
  const replies = [
    {content:'- Research solar eclipses\n1. Research solar eclipses.'},
    {content:'Collect ingredients\nBake a pie'},
    {content:'Here is a plan:\nResearch solar eclipses'},
    {content:plan, refusal:'Request refused'},
    {content:plan, finish_reason:'length'},
    {echo:true},
    {content:plan},
  ]
  const fetch = t.mock.method(globalThis, 'fetch', async (_url, options) => {
    const {content, finish_reason = 'stop', refusal, echo} = replies.shift()
    const prompt = JSON.parse(options.body).messages[0].content
    assert.match(prompt, /Break this goal into exactly two distinct tasks: Prepare a short class presentation about solar eclipses/)
    assert.match(prompt, /no introduction or tools/i)
    return Response.json({choices:[{finish_reason, message:{content:echo ? prompt : content, refusal}}]})
  })
  const client = endpointClient(baseUrl, '', signal)
  while (replies.length > 1) await assert.rejects(client.test('local'), /distinct tasks/)
  assert.deepEqual(await client.test('local'), {protocol:'chat/completions', stepCount:2})
  assert.equal(fetch.mock.callCount(), 7)
})

test('local search agents can return CPython tags inline or in a separate citation list', async t => {
  mockChrome(t)
  const tag = 'https://github.com/python/cpython/releases/tag/v3.14.10'
  const replies = [
    {choices:[{message:{content:'<think>Compare with 3.14.9</think>\n[Python 3.14.10](' + tag + ')'}}]},
    {choices:[{message:{content:'3.14.10 [1]', sources:[{url:'https://github.com/python/cpython/tags'}]}}]},
    {choices:[{message:{content:[{type:'text', text:'Python 3.14.10'}]}}], citations:[tag]},
  ]
  const fetch = t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url === baseUrl + '/chat/completions') {
      assert.match(JSON.parse(options.body).messages[0].content, /GitHub/)
      return Response.json(replies.shift())
    }
    assert.equal(url, 'https://api.github.com/repos/python/cpython/tags?per_page=100')
    assert.equal(options.headers, undefined)
    return Response.json(tags)
  })
  const client = endpointClient(baseUrl, 'synthetic', signal)
  while (replies.length) {
    const proof = await client.testSearch('chat/completions', 'local')
    assert.deepEqual(proof, {protocol:'chat/completions', source:'github.com', version:'3.14.10'})
  }
  assert.equal(fetch.mock.callCount(), 6)
})

test('a search agent can reject search options and use its own tool on a plain prompt', async t => {
  mockChrome(t)
  const requests = []
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    const body = JSON.parse(options.body)
    requests.push(body)
    if (body.web_search_options) return new Response(null, {status:422})
    return Response.json({choices:[{message:{content:'Python release', annotations:[
      {type:'url_citation', url_citation:{url:'https://www.python.org/downloads/'}},
    ]}}]})
  })
  const proof = await endpointClient(baseUrl, '', signal).testSearch('chat/completions', 'local')
  assert.equal(proof.source, 'www.python.org')
  assert.equal(requests.length, 2)
  assert.deepEqual(requests[1].messages, requests[0].messages)
})

test('planning never sends a saved key to a different endpoint', async t => {
  mockChrome(t)
  const fetch = t.mock.method(globalThis, 'fetch', async () => {})
  chrome.storage = {
    local:{get:async () => ({aiProvider:'openai', endpoint:{baseUrl, requiresKey:true}})},
    session:{get:async () => ({endpointKey:{baseUrl:baseUrl + '/other', key:'synthetic-secret'}})},
  }
  await assert.rejects(askEndpoint('test', signal), /key missing/)
  assert.equal(fetch.mock.callCount(), 0)
})

const release = 'https://www.python.org/downloads/release/python-31410/'
const tags = [{name:'v3.14.9'}, {name:'v3.15.0rc1'}, {name:'v3.14.10'}, {name:'v3.13.21'}]

test('plain links, Markdown and numbered citations are checked against stable CPython tags', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json(tags))
  for (const answer of [
    '3.14.10 ' + release,
    '[Python 3.14.10](' + release + '?utm_source=search)',
    '**Python 3.14.10** [1]\n[1] https://www.python.org/downloads/.',
    'Python v3.14.10\nSource <' + release + '>',
    'Checking tags, ignoring pre-releases.3.14.10\nhttps://www.python.org/ftp/python/3.14.10/Python-3.14.10.tgz',
    '3.14.10 https://www.python.org/ftp/python/3.14.10/Python-3.14.10.tar.xz',
  ]) {
    const proof = await verifyPythonCitation(answer, signal)
    assert.deepEqual(proof, {source:'www.python.org', version:'3.14.10'})
  }
  await assert.rejects(verifyPythonCitation('3.14.9 https://python.org/downloads/', signal), /latest stable/)
  for (const call of fetch.mock.calls) {
    const [url, init] = call.arguments
    assert.equal(url, 'https://api.github.com/repos/python/cpython/tags?per_page=100')
    assert.equal(init.headers, undefined)
    assert.equal(init.body, undefined)
    assert.equal(init.referrerPolicy, 'no-referrer')
    assert.equal(init.credentials, 'omit')
    assert.equal(init.redirect, 'error')
  }
})

test('missing, conflicting and misleading plain citations cannot trigger a lookup', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json(tags))
  for (const answer of [
    release, 'Python 3.14.10', '3.14.10 and 3.13.21 ' + release,
    'I cannot browse the web, but my guess is 3.14.10 ' + release,
    'Python 3.14.10rc1 ' + release, '3.14.9 ' + release,
    '3.14.10 https://python.org.example/downloads/',
    '3.14.10 https://python.org@other.test/downloads/',
    '3.14.10 https://other.test@python.org/downloads/',
    '3.14.10 http://127.0.0.1/downloads/',
    '3.14.10 https://other.test/?redirect=' + release,
    '3.14.10 https://www.python.org/fake/',
    '3.14.10 https://www.python.org/ftp/python/3.14.10/Python-3.14.9.tgz',
    '3.14.10 https://github.com/python/cpython/releases/tag/v3.14.9',
    '3.14.10 https://github.com/someone/cpython/tags',
    '3.14.10 https://github.com.evil.test/python/cpython/tags',
  ]) await assert.rejects(verifyPythonCitation(answer, signal), /Expected one/)
  assert.equal(fetch.mock.callCount(), 0)
})

test('a Responses agent can supply a plain citation when it rejects explicit tools', async t => {
  mockChrome(t)
  const fetch = t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (url === 'https://api.github.com/repos/python/cpython/tags?per_page=100') return Response.json(tags)
    if (JSON.parse(init.body).tools) return new Response(null, {status:400})
    return Response.json({output:[{type:'message', content:[{type:'output_text', text:'Python 3.14.10 ' + release}]}]})
  })
  const result = await endpointClient(baseUrl, 'synthetic', signal).testSearch('responses', 'local')
  assert.deepEqual(result, {protocol:'responses',source:'www.python.org',version:'3.14.10'})
  assert.equal(fetch.mock.callCount(), 3)
})

test('the plain citation check respects cancellation, lookup failures and incomplete responses', async t => {
  mockChrome(t)
  const text = 'Python 3.14.10 ' + release
  const responses = [new Response(null,{status:429}), Response.json([]), Response.json({})]
  const fetch = t.mock.method(globalThis, 'fetch', async () => responses.shift())
  for (let i = 0; i < 3; i++) await assert.rejects(verifyPythonCitation(text,signal), /Could not check/)
  await assert.rejects(verifyPythonCitation(text, AbortSignal.abort()), {name:'AbortError'})
  responses.push(
    Response.json({choices:[{finish_reason:'length', message:{content:text}}]}),
    Response.json({output:[{type:'web_search_call',status:'failed'},
      {type:'message',content:[{type:'output_text',text}]}]}),
  )
  const client = endpointClient(baseUrl,'',signal)
  for (const mode of ['chat/completions', 'responses']) {
    await assert.rejects(client.testSearch(mode, 'local'), /no completed search answer/)
  }
  assert.equal(fetch.mock.callCount(), 5)
})
