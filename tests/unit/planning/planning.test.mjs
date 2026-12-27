import test from 'node:test'
import assert from 'node:assert/strict'
import {suggestGoals} from '../../../src/planning/suggestGoals.ts'

const suggest = (input, provider = 'nano') => suggestGoals(input, 25, new AbortController().signal, () => {
}, provider)

function assertNoSuggestions(result) {
    assert.deepEqual(result.steps, [])
    assert.equal(result.source, undefined)
    assert.ok(result.notice)
}

test('on-device planning uses the focus duration, strips list markers and returns one next task', async t => {
    const prompt = t.mock.fn(async () => '1. Draft\n\n- Proofread\n')
    const destroy = t.mock.fn()
    globalThis.LanguageModel = {availability: async () => 'available', create: async () => ({prompt, destroy})}
    t.after(() => {
        delete globalThis.LanguageModel
    })

    const result = await suggest('Write')
    assert.equal(result.source, 'Gemini Nano')
    assert.deepEqual(result.steps, ['Draft', 'Proofread'])
    assert.match(prompt.mock.calls[0].arguments[0], /25 minutes/)
    assert.deepEqual((await suggest(['Research', 'Outline'])).steps, ['Draft'])
    assert.match(prompt.mock.calls[1].arguments[0], /Research.*Outline/)
    assert.equal(destroy.mock.callCount(), 2)
})

function cloud(t, response) {
    const data = {geminiKey: 'synthetic-key'}
    globalThis.chrome = {
        storage: {
            local: {get: async () => ({})}, session: {
                get: async () => ({...data}),
                set: async values => {
                    Object.assign(data, values)
                },
            }
        }
    }
    t.after(() => {
        delete globalThis.chrome
    })
    return t.mock.method(globalThis, 'fetch', response)
}

test('cloud planning ignores internal thoughts and uses a single next step', async t => {
    const request = cloud(t, async () => Response.json({
        candidates: [{content: {parts: [{thought: true, text: 'internal'}, {text: '1. Review'}, {text: ' notes\n2. Submit'}]}}],
    }))
    const result = await suggest(['Read', 'Write'], 'api')
    assert.equal(result.source, 'Gemini API')
    assert.deepEqual(result.steps, ['Review notes'])
    const [url, options] = request.mock.calls[0].arguments
    assert.equal(new URL(url).origin, 'https://generativelanguage.googleapis.com')
    assert.equal(options.redirect, 'error')
    assert.equal(options.credentials, 'omit')
    assert.match(options.body, /Read.*Write/)
})

test('rejected, incomplete, malformed and failed responses provide no suggestions or credentials', async t => {
    const responses = [
        () => new Response('synthetic-key', {status: 403}),
        () => new Response('bad json'),
        () => Response.json({candidates: []}),
        () => Response.json({candidates: [{finishReason: 'MAX_TOKENS', content: {parts: [{text: 'Truncated'}]}}]}),
        () => {
            throw new Error('synthetic-key')
        },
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
    cloud(t, async () => response)

    async function check(delay, retry, body) {
        response = new Response(body, {status: 429, headers: retry ? {'Retry-After': retry} : {}})
        const result = await suggest('Study', 'api')
        assertNoSuggestions(result)
        assert.match(result.notice, /limit reached/)
        now += delay
        assert.equal((await chrome.storage.session.get()).geminiRetryAt, now)
    }

    await check(15_000, '15')
    await check(90_000, new Date(now + 90_000).toUTCString())
    await check(120_500, null, JSON.stringify({
        error: {
            details: [
                {'@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '120.5s'},
            ]
        }
    }))
    await check(60_000)
})
