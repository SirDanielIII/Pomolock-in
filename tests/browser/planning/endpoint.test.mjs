import assert from 'node:assert/strict'
import test from 'node:test'
import {openEndpoint, assertSampleRequest, assertPlanningRequest, base, modelId, fakeKey, goal} from '../fixtures/endpoint.mjs'

test('keyless planning recovers from failed model discovery without requiring search', async t => {
    const {page, calls, model, load, save, choose, search, breakDown} = await openEndpoint(t)
    await page.route(base + '/models', route => route.fulfill({
        status: 404, headers: {'access-control-allow-origin': '*'}, json: {data: []},
    }), {times: 1})
    await load.click()
    await page.getByRole('dialog').getByRole('alert').waitFor()
    assert.ok(await model.isHidden())
    assert.ok(await save.isHidden())
    assert.equal(calls.length, 0)
    await choose()
    await search.waitFor()
    assert.ok(await save.isEnabled())
    await save.click()
    await page.getByRole('dialog').waitFor({state: 'hidden'})
    assert.equal(calls.length, 2)
    assertSampleRequest(calls[1], 'chat/completions')
    await breakDown()
    assert.equal(calls.length, 3)
    assert.ok(assertPlanningRequest(calls[2], 'chat/completions').includes(goal))
    assert.ok(calls.every(call => call.auth === undefined))
})

test('model discovery, Responses fallback, optional search and planning use the session key', async t => {
    const {page, calls, breakDown, field, key, save, choose, search} = await openEndpoint(t, {responsesOnly: true})
    await key.fill(fakeKey)
    await choose()
    await search.waitFor()
    assert.equal(calls.length, 3)
    assertSampleRequest(calls[1], 'chat/completions')
    assertSampleRequest(calls[2], 'responses')
    assert.ok(await save.isEnabled())
    await search.click()
    await page.getByText(/Search verified/i).waitFor()
    await save.click()
    await page.getByRole('dialog').waitFor({state: 'hidden'})
    assert.equal(calls.length, 4)
    const probe = calls[3]
    assert.equal(probe.url, base + '/responses')
    assert.equal(probe.method, 'POST')
    assert.equal(probe.body.model, modelId)
    assert.ok(probe.body.tools.some(tool => tool.type === 'web_search'))
    assert.ok(!JSON.stringify(probe.body).includes(goal))
    for (const area of ['local', 'sync', 'session']) {
        const values = await page.evaluate(name => chrome.storage[name].get(null), area)
        assert.equal(JSON.stringify(values).includes(fakeKey), area === 'session')
    }
    await page.reload()
    await field('New goal').fill(goal)
    await breakDown()
    assert.equal(calls.length, 5)
    assert.ok(assertPlanningRequest(calls[4], 'responses').includes(goal))
    for (const call of calls) {
        assert.equal(call.auth, 'Bearer ' + fakeKey)
        assert.ok(!JSON.stringify(call.body ?? null).includes(fakeKey))
    }
})
