import assert from 'node:assert/strict'
import test from 'node:test'
import {openEndpoint, assertSampleRequest, base, fakeKey, goal} from './fixtures/endpoint.mjs'

for (const id of ['text-only', 'no-search']) {
  test('optional search stays unverified and allows saving for ' + id, async t => {
    const {page, calls, save, choose, search} = await openEndpoint(t)
    await choose(id)
    await search.waitFor()
    assert.ok(await save.isEnabled())
    assert.equal(calls.length, 2)
    assertSampleRequest(calls[1], 'chat/completions', id)
    await search.click()
    await page.getByText(/Search unverified/i).waitFor()
    assert.ok(await save.isEnabled())
    assert.deepEqual(calls[2].body.web_search_options, {})
    if (id === 'text-only') assert.equal(calls.length, 3)
    for (const call of calls.slice(2)) {
      assert.equal(call.url, base + '/chat/completions')
      assert.equal(call.body.model, id)
      assert.equal(call.auth, undefined)
      assert.ok(!JSON.stringify(call.body).includes(goal))
    }
    await save.click()
    await page.getByRole('dialog').waitFor({state:'hidden'})
    assert.equal(await page.evaluate(async () => (await chrome.storage.local.get('endpoint')).endpoint.model), id)
  })
}

const tagsUrl = 'https://api.github.com/repos/python/cpython/tags?per_page=100'
const searchAnswer = '[Python 3.14.10](https://www.python.org/downloads/release/python-31410/)'

for (const responsesOnly of [false, true]) {
  test('plain citations are checked anonymously for ' + (responsesOnly ? 'Responses' : 'Chat Completions'), async t => {
    const {page,key,choose,search,save} = await openEndpoint(t, {responsesOnly, searchAnswer})
    const requests = []
    await page.route(tagsUrl, route => {
      requests.push(route.request())
      return route.fulfill({headers:{'access-control-allow-origin':'*'}, json:[
        {name:'v3.15.0rc2'}, {name:requests.length === 1 ? 'v3.14.11' : 'v3.14.10'},
      ]})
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
      for (const name of ['authorization','cookie','referer']) assert.equal(request.headers()[name], undefined)
    }
  })
}

test('canceling the reference lookup keeps the planning test valid', async t => {
  const {page,button,save,choose,search} = await openEndpoint(t, {searchAnswer})
  await choose('plain-text')
  await search.waitFor()
  const pending = Promise.withResolvers()
  await page.route(tagsUrl, route => pending.resolve(route), {times:1})
  await search.click()
  const route = await pending.promise
  await button('Cancel search').click()
  await route.abort()
  await search.waitFor()
  assert.ok(await save.isEnabled())
  assert.equal(await page.getByText(/Search (?:unverified|test passed)/).count(), 0)
})

test('canceling an optional search retains the approved model, and selecting another resets both checks', async t => {
  const {page, calls, button, model, save, choose, search} = await openEndpoint(t)
  await choose()
  await search.waitFor()
  const pending = Promise.withResolvers()
  await page.route(base + '/chat/completions', route => pending.resolve(route), {times:1})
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
  assertSampleRequest(calls[1], 'chat/completions')
  assert.equal(calls.length, 3)
  assert.equal(calls[2].url, base + '/chat/completions')
  assert.deepEqual(calls[2].body.web_search_options, {})

  const next = Promise.withResolvers()
  await page.route(base + '/chat/completions', route => next.resolve(route), {times:1})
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
