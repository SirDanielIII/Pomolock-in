import assert from 'node:assert/strict'
import test from 'node:test'
import {openEndpoint, base, fakeKey} from '../fixtures/endpoint.mjs'

const tagsUrl = 'https://api.github.com/repos/python/cpython/tags?per_page=100'
const searchAnswer = '[Python 3.14.10](https://www.python.org/downloads/release/python-31410/)'

test('plain citations are checked anonymously and unverified search does not block saving', async t => {
    const {page, key, choose, search, save} = await openEndpoint(t, {searchAnswer})
    const requests = []
    await page.route(tagsUrl, route => {
        requests.push(route.request())
        return route.fulfill({
            headers: {'access-control-allow-origin': '*'}, json: [
                {name: 'v3.15.0rc2'}, {name: requests.length === 1 ? 'v3.14.11' : 'v3.14.10'},
            ]
        })
    })
    await key.fill(fakeKey)
    await choose('plain-text')
    await search.waitFor()
    assert.equal(requests.length, 0)
    await search.click()
    await page.getByText(/Search unverified.*latest stable/).waitFor()
    assert.ok(await save.isEnabled())
    await search.click()
    await page.getByText(/Search test passed.*3\.14\.10/).waitFor()
    assert.ok(await save.isEnabled())
    assert.equal(requests.length, 2)
    for (const request of requests) {
        assert.equal(request.method(), 'GET')
        assert.equal(request.postData(), null)
        for (const name of ['authorization', 'cookie', 'referer']) assert.equal(request.headers()[name], undefined)
    }
})

test('canceling an optional search retains the approved model, and selecting another resets both checks', async t => {
    const {page, button, model, save, choose, search} = await openEndpoint(t)
    await choose()
    await search.waitFor()
    const pending = Promise.withResolvers()
    await page.route(base + '/chat/completions', route => pending.resolve(route), {times: 1})
    await search.click()
    const route = await pending.promise
    assert.ok(await save.isEnabled())
    await button('Cancel search').click()
    await route.abort()
    await search.waitFor()
    assert.ok(await save.isEnabled())
    await search.click()
    await page.getByText(/Search verified/).waitFor()
    assert.ok(await save.isEnabled())

    const next = Promise.withResolvers()
    await page.route(base + '/chat/completions', route => next.resolve(route), {times: 1})
    await model.selectOption('text-only')
    const check = await next.promise
    assert.equal(check.request().postDataJSON().model, 'text-only')
    assert.ok(await search.isHidden())
    assert.ok(await save.isDisabled())
    assert.equal(await page.getByText(/Search verified/).count(), 0)
    await check.abort()
    await page.getByRole('dialog').getByRole('alert').waitFor()
    assert.ok(await save.isDisabled())
})
