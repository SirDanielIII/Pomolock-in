import test from 'node:test'
import assert from 'node:assert/strict'
import { suggestGoals } from '../../src/planning/suggestGoals.ts'

const suggest = (input, provider = 'nano') => suggestGoals(input, 25, new AbortController().signal, () => {}, provider)

function assertNoSuggestions(result) {
  assert.deepEqual(result.steps, [])
  assert.equal(result.source, undefined)
  assert.ok(result.notice)
}

test('on-device planning uses the focus duration, strips list markers and returns one next task', async t => {
  const prompts = []
  let destroyed = 0
  globalThis.LanguageModel = {
    availability: async () => 'available',
    create: async () => ({
      async prompt(text) {
        prompts.push(text)
        return '1. Draft\n\n- Proofread\n'
      },
      destroy: () => { destroyed++ },
    }),
  }
  t.after(() => { delete globalThis.LanguageModel })
  const result = await suggest('Write')
  assert.equal(result.source, 'Gemini Nano')
  assert.deepEqual(result.steps, ['Draft', 'Proofread'])
  assert.match(prompts[0], /25 minutes/)
  assert.deepEqual((await suggest(['Research', 'Outline'])).steps, ['Draft'])
  assert.match(prompts[1], /Research.*Outline/)
  assert.equal(destroyed, 2)
})

test('an unavailable or failed model returns no suggestions and releases its session', async t => {
  assertNoSuggestions(await suggest('Study'))
  let destroyed = false
  globalThis.LanguageModel = {
    availability: async () => 'available',
    create: async () => ({
      prompt: async () => { throw new Error('Context overflow') },
      destroy: () => { destroyed = true },
    }),
  }
  t.after(() => { delete globalThis.LanguageModel })
  assertNoSuggestions(await suggest(['Draft', 'Proofread']))
  assert.equal(destroyed, true)
})

test('a remote failure never creates a Nano session, even if already downloaded', async t => {
  cloud(t, async () => new Response(null, {status:503}))
  const create = t.mock.fn()
  t.after(() => { delete globalThis.LanguageModel })
  for (const state of ['available', 'downloadable', 'downloading']) {
    globalThis.LanguageModel = {availability:async () => state, create}
    for (const provider of ['openai', 'api']) {
      const plan = await suggest('Study', provider)
      assert.equal(plan.offerNano, state)
      assertNoSuggestions(plan)
    }
    if (state !== 'available') assert.equal((await suggest('Study')).offerNano, state)
  }
  assert.equal(create.mock.callCount(), 0)
})

test('canceling a model download never adds a fallback suggestion', async t => {
  const controller = new AbortController()
  const progress = []
  globalThis.LanguageModel = {
    availability: async () => 'downloadable',
    create: async ({ signal }) => {
      controller.abort()
      signal.throwIfAborted()
    },
  }
  t.after(() => { delete globalThis.LanguageModel })
  await assert.rejects(suggestGoals('Study', 40, controller.signal, text => progress.push(text), 'nano', true), { name: 'AbortError' })
  assert.match(progress[0], /download/)
})

function cloud(t, response, geminiKey = 'synthetic-key') {
  const data = { geminiKey }
  globalThis.chrome = { storage: { local:{get:async () => ({})}, session: {
    get: async () => ({ ...data }),
    set: async values => { Object.assign(data, values) },
  } } }
  t.after(() => { delete globalThis.chrome })
  return t.mock.method(globalThis, 'fetch', response)
}

test('cloud planning ignores internal thoughts and uses a single next step', async t => {
  const request = cloud(t, async () => Response.json({
    candidates: [{content: {parts: [{thought:true, text:'internal'}, {text:'1. Review\n2. Submit'}]}}],
  }))
  const result = await suggest(['Read', 'Write'], 'api')
  assert.equal(result.source, 'Gemini API')
  assert.deepEqual(result.steps, ['Review'])
  const [url, options] = request.mock.calls[0].arguments
  assert.equal(new URL(url).origin, 'https://generativelanguage.googleapis.com')
  assert.equal(options.redirect, 'error')
  assert.equal(options.credentials, 'omit')
  assert.match(options.body, /Read.*Write/)
})

test('a missing key produces no requests or suggestions', async t => {
  const request = cloud(t, async () => {}, '')
  const result = await suggest('Study', 'api')
  assert.equal(request.mock.callCount(), 0)
  assertNoSuggestions(result)
})

test('an unavailable Flash-Lite model stops planning without trying a higher tier', async t => {
  const request = cloud(t, async () => new Response(null, {status:404}))
  const result = await suggest('Study', 'api')
  assertNoSuggestions(result)
  assert.equal(request.mock.callCount(), 1)
  assert.equal(new URL(request.mock.calls[0].arguments[0]).pathname, '/v1beta/models/gemini-flash-lite-latest:generateContent')
})

test('rejected, incomplete, malformed and failed responses provide no suggestions or credentials', async t => {
  const responses = [
    () => new Response('synthetic-key', {status:403}),
    () => new Response(null, {status:503}),
    () => new Response('bad json'),
    () => Response.json({candidates:[]}),
    () => Response.json({candidates:[{finishReason:'MAX_TOKENS', content:{parts:[{text:'Truncated'}]}}]}),
    () => Response.json({candidates:[{finishReason:'SAFETY', content:{parts:[{text:'Blocked'}]}}]}),
    () => {throw new Error('synthetic-key')},
  ]
  cloud(t, async () => responses.shift()())
  while (responses.length) {
    const result = await suggest('Study', 'api')
    assertNoSuggestions(result)
    assert.doesNotMatch(JSON.stringify(result), /synthetic-key/)
  }
})

test('quota errors respect Retry-After and RetryInfo, with a one-minute default', async t => {
  let now = Date.UTC(2026, 11, 26)
  t.mock.method(Date, 'now', () => now)
  let response
  const request = cloud(t, async () => response)
  let expected = 0
  async function check(delay, retry, body) {
    response = new Response(body, { status: 429, headers: retry ? { 'Retry-After': retry } : {} })
    const result = await suggest('Study', 'api')
    assertNoSuggestions(result)
    assert.match(result.notice, /limit reached/)
    expected++
    assert.equal(request.mock.callCount(), expected)
    now += delay - 1
    assertNoSuggestions(await suggest(['Review'], 'api'))
    assert.equal(request.mock.callCount(), expected)
    now++
    assert.equal((await chrome.storage.session.get()).geminiRetryAt, now)
  }
  await check(15_000, '15')
  await check(90_000, new Date(now + 90_000).toUTCString())
  await check(120_500, null, JSON.stringify({error:{details:[
    {'@type':'type.googleapis.com/google.rpc.RetryInfo', retryDelay:'120.5s'},
  ]}}))
  await check(60_000)
  await check(60_000, 'invalid', 'bad json')
})

test('a late quota error does not apply to a replacement key', async t => {
  const request = cloud(t, async () => {
    await chrome.storage.session.set({ geminiKey: 'replacement' })
    return new Response(null, { status: 429 })
  })
  await suggest('Study', 'api')
  assert.equal((await chrome.storage.session.get()).geminiRetryAt, undefined)
  await suggest('Study', 'api')
  assert.equal(request.mock.callCount(), 2)
})

test('canceling a cloud request stops the fallback chain', async t => {
  const controller = new AbortController()
  cloud(t, async () => {
    controller.abort()
    throw controller.signal.reason
  })
  await assert.rejects(suggestGoals('Study', 40, controller.signal, () => {}, 'api'), {name:'AbortError'})
})
