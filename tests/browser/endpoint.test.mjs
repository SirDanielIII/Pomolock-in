import assert from 'node:assert/strict'
import test from 'node:test'
import {openEndpoint, assertSampleRequest, assertPlanningRequest, base, modelId, fakeKey, goal} from './fixtures/endpoint.mjs'

for (const [problem, options] of [
  ['the server is unreachable', {status:0}],
  ['authentication fails', {status:401}],
  ['the server rate-limits the request', {status:429}],
  ['the model returns an empty answer', {reply:''}],
  ['the model returns a single acknowledgment', {reply:'OK'}],
]) {
  test('the AI test blocks saving when ' + problem, async t => {
    const {page, calls, button, save, choose, search} = await openEndpoint(t, options)
    await choose()
    await page.getByRole('dialog').getByRole('alert').waitFor()
    assert.ok(await save.isDisabled())
    assert.ok(await search.isHidden())
    assert.ok(await button('Use Gemini Nano').isVisible())
    assert.equal(calls.length, 2)
    assertSampleRequest(calls[1], 'chat/completions')
    assert.deepEqual(await page.evaluate(() => chrome.storage.local.get(['aiProvider', 'endpoint'])), {})
  })
}

test('a lone model is checked automatically and a failed check keeps saving disabled', async t => {
  const {page, calls, load, model, save} = await openEndpoint(t, {reply:'OK'})
  await page.route(base + '/models', route => route.fulfill({
    headers:{'access-control-allow-origin':'*'}, json:{data:[{id:modelId}]},
  }))
  await load.click()
  await page.getByRole('dialog').getByRole('alert').waitFor()
  assert.equal(await model.inputValue(), modelId)
  assert.equal(calls.length, 1)
  assertSampleRequest(calls[0], 'chat/completions')
  assert.ok(await save.isDisabled())
  assert.deepEqual(await page.evaluate(() => chrome.storage.local.get(['aiProvider','endpoint'])), {})
})

test('a sample breakdown unlocks keyless Chat Completions planning without a search', async t => {
  const {page, calls, button, key, model, field, save, choose, search, breakDown} = await openEndpoint(t)
  assert.equal(await key.getAttribute('type'), 'password')
  assert.ok(await model.isHidden())
  assert.ok(await field('Model ID').isHidden())
  assert.ok(await button('Run AI test').isHidden())
  assert.ok(await save.isHidden())
  assert.ok(await search.isHidden())
  assert.equal(calls.length, 0)
  await choose()
  await search.waitFor()
  assert.ok(await save.isEnabled())
  await save.click()
  await page.getByRole('dialog').waitFor({state:'hidden'})
  assert.equal(calls.length, 2)
  assertSampleRequest(calls[1], 'chat/completions')
  await breakDown()
  assert.equal(calls.length, 3)
  assert.ok(assertPlanningRequest(calls[2], 'chat/completions').includes(goal))
  assert.ok(calls.every(call => call.auth === undefined))
})

test('editing the connection discards the AI check, including for keyless setups', async t => {
  const {calls, button, url, model, key, save, choose, search} = await openEndpoint(t)
  for (const [input, change] of [[key, fakeKey], [url, base + '/other']]) {
    await choose()
    await search.waitFor()
    assert.ok(await save.isEnabled())
    assert.equal(calls.at(-1).auth, undefined)
    await button('Edit connection').click()
    assert.ok(await model.isHidden())
    assert.ok(await search.isHidden())
    assert.ok(await save.isHidden())
    const original = await input.inputValue()
    await input.fill(change)
    await input.fill(original)
    assert.ok(await save.isHidden())
  }
})

for (const [problem, status] of [['empty', 200], ['unavailable', 404]]) {
  test('an ' + problem + ' model list keeps setup on the connection form until discovery succeeds', async t => {
    const {page, calls, field, button, url, model, load, save, choose, search} = await openEndpoint(t)
    await page.route(base + '/models', route => route.fulfill({
      status, headers:{'access-control-allow-origin':'*'}, json:{data:[]},
    }), {times:1})
    await load.click()
    await page.getByRole('dialog').getByRole('alert').waitFor()
    assert.ok(await url.isEditable())
    assert.ok(await load.isEnabled())
    assert.ok(await model.isHidden())
    assert.ok(await field('Model ID').isHidden())
    assert.ok(await button('Enter ID manually').isHidden())
    assert.ok(await save.isHidden())
    assert.equal(calls.length, 0)
    assert.deepEqual(await page.evaluate(() => chrome.storage.local.get(['aiProvider', 'endpoint'])), {})

    await choose()
    await search.waitFor()
    assert.ok(await save.isEnabled())
    assertSampleRequest(calls[1], 'chat/completions')
  })
}

test('model discovery, Responses fallback, optional search and planning use the session key', async t => {
  const {page, calls, breakDown, field, model, key, save, load, search} = await openEndpoint(t, {responsesOnly:true})
  await key.fill(fakeKey)
  await load.click()
  await page.locator('option[value="' + modelId + '"]').waitFor({state:'attached'})
  assert.equal(calls.length, 1)
  assert.equal(calls[0].method, 'GET')
  assert.equal(calls[0].url, base + '/models')
  assert.ok(await save.isDisabled())
  await model.selectOption(modelId)
  await search.waitFor()
  assert.equal(calls.length, 3)
  assertSampleRequest(calls[1], 'chat/completions')
  assertSampleRequest(calls[2], 'responses')
  assert.ok(await save.isEnabled())
  await search.click()
  await page.getByText(/Search verified/i).waitFor()
  await save.click()
  await page.getByRole('dialog').waitFor({state:'hidden'})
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
