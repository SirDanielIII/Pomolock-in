import assert from 'node:assert/strict'
import test from 'node:test'
import {launchExtension} from './extension.mjs'

const base = 'http://localhost:11434/v1'
const customBase = 'https://ai.example.test:9443/team/agent/v1'
const customHost = {origins:['https://ai.example.test/*']}
const modelId = 'local-search'
const fakeKey = 'synthetic-endpoint-key'
const goal = 'Study Saturn and its moons'
const step = 'Compare Titan and Enceladus'
const sampleSteps = [
  'Research the causes of solar eclipses',
  'Draw a diagram of the Sun and Moon',
  'Prepare slides for the class',
].join('\n')

async function openEndpoint(t, {responsesOnly = false, reply = sampleSteps, status = 200, servers = [base],
  searchAnswer = 'See https://www.python.org/downloads/'} = {}) {
  const {context, open, errors} = await launchExtension(t)
  const calls = []
  // Intercept all HTTP(S) traffic, including requests to localhost.
  const allowedUrls = servers.flatMap(server => ['/models', '/responses', '/chat/completions'].map(path => server + path))
  await context.route(/^https?:\/\//, route => {
    const request = route.request()
    const url = request.url()
    if (!allowedUrls.includes(url)) {
      errors.push('Unexpected request to ' + new URL(url).origin)
      return route.abort()
    }
    const headers = {
      'access-control-allow-origin': '*',
      'access-control-allow-methods': 'GET, POST, OPTIONS',
      'access-control-allow-headers': 'authorization, content-type',
    }
    if (request.method() === 'OPTIONS') return route.fulfill({status: 204, headers})
    const body = request.postDataJSON()
    calls.push({url, method: request.method(), body, auth: request.headers().authorization})
    if (url.endsWith('/models')) {
      return route.fulfill({headers, json: {data: [{id:modelId}, {id:'text-only'}]}})
    }
    if (status === 0) return route.abort('connectionrefused')
    if (status !== 200) return route.fulfill({headers, status, json:{error:{message:'Request rejected'}}})
    if (responsesOnly && url.endsWith('/chat/completions')) {
      return route.fulfill({headers, status:404, json:{error:{message:'Unknown route'}}})
    }

    if (body.model === 'no-search' && body.web_search_options) {
      return route.fulfill({headers, status:400, json:{error:{message:'Unsupported web_search_options'}}})
    }
    const prompt = body.input ?? body.messages.map(message => message.content).join('\n')
    const search = body.web_search_options || body.tools || /search the web/i.test(prompt)
    const verified = search && body.model === modelId
    const text = search ? searchAnswer : prompt.includes(goal) ? step : reply
    const citation = {url:'https://www.python.org/downloads/', title:'Python'}
    if (url.endsWith('/chat/completions')) {
      const annotations = verified ? [{type:'url_citation', url_citation:citation}] : []
      const message = {role:'assistant', content:text, annotations}
      return route.fulfill({headers, json:{choices:[{message}]}})
    }
    const annotations = verified ? [{type:'url_citation', ...citation}] : []
    const output = []
    if (verified) {
      output.push({type:'web_search_call', status:'completed', action:{type:'search', query:'python release'}})
    }
    output.push({type:'message', role:'assistant', status:'completed',
      content:[{type:'output_text', text, annotations}]})
    return route.fulfill({headers, json:{status:'completed', model:body.model, output}})
  })
  const access = {allowed:true, requests:[], checks:[]}
  const page = await open('workspace.html', async page => {
    await page.exposeFunction('hostAccess', (action, permission) => {
      access[action].push(permission)
      return access.allowed
    })
    await page.addInitScript(() => {
      // Simulate the user's per-host grant without triggering a browser permission dialog.
      chrome.permissions.request = permission => window.hostAccess('requests', permission)
      chrome.permissions.contains = permission => window.hostAccess('checks', permission)
      Object.defineProperty(window, 'LanguageModel', {value:undefined})
    })
  })
  const button = name => page.getByRole('button', {name, exact:true})
  const field = name => page.getByLabel(name, {exact:true})
  await field('New goal').fill(goal)
  await button('Settings').click()
  await button('AI planning').click()
  await page.getByRole('radio', {name:'OpenAI-compatible', exact:true}).check()
  const url = field('Base URL')
  const model = field('Model')
  const key = field('API key (optional)')
  const save = button('Save preference')
  const run = button('Run AI test')
  const search = button('Test web search')
  await url.fill(servers[0])
  assert.equal(await key.getAttribute('type'), 'password')
  assert.ok(await save.isDisabled())
  assert.ok(await search.isHidden())
  assert.equal(calls.length, 0)
  return {page, calls, access, button, field, url, model, key, save, run, search}
}

function assertPlanningRequest(call, protocol, model = modelId) {
  assert.equal(call.url, base + '/' + protocol)
  assert.equal(call.method, 'POST')
  assert.equal(call.body.model, model)
  assert.equal(call.body.web_search_options, undefined)
  assert.equal(call.body.tools, undefined)
  if (protocol === 'responses') return call.body.input
  assert.equal(call.body.stream, false)
  return call.body.messages.find(message => message.role === 'user').content
}

function assertSampleRequest(call, protocol, model) {
  const prompt = assertPlanningRequest(call, protocol, model)
  assert.match(prompt, /steps?|tasks?/i)
  assert.match(prompt, /class presentation/i)
  assert.match(prompt, /solar eclipses?/i)
  assert.ok(!JSON.stringify(call.body).includes(goal))
}

for (const [problem, options] of [
  ['the server is unreachable', {status:0}],
  ['authentication fails', {status:401}],
  ['the server rate-limits the request', {status:429}],
  ['the model returns an empty answer', {reply:''}],
  ['the model returns a single acknowledgment', {reply:'OK'}],
]) {
  test('the AI test blocks saving when ' + problem, async t => {
    const {page, calls, model, save, run, search} = await openEndpoint(t, options)
    await model.fill(modelId)
    await run.click()
    await page.getByRole('dialog').getByRole('alert').waitFor()
    assert.ok(await save.isDisabled())
    assert.ok(await search.isHidden())
    assert.equal(calls.length, 1)
    assertSampleRequest(calls[0], 'chat/completions')
    assert.equal(await page.evaluate(async () => (await chrome.storage.local.get('aiProvider')).aiProvider), undefined)
  })
}

test('a sample breakdown unlocks keyless Chat Completions planning without a search', async t => {
  const {page, calls, button, model, save, run, search} = await openEndpoint(t)
  await model.fill(modelId)
  assert.ok(await save.isDisabled())
  assert.ok(await search.isHidden())
  await run.click()
  await search.waitFor()
  assert.ok(await save.isEnabled())
  await save.click()
  await page.getByRole('dialog').waitFor({state:'hidden'})
  assert.equal(calls.length, 1)
  assertSampleRequest(calls[0], 'chat/completions')
  await button('Plan with AI').click()
  await button('Break down goal').click()
  await page.getByText(step, {exact:true}).waitFor()
  assert.equal(calls.length, 2)
  assert.ok(assertPlanningRequest(calls[1], 'chat/completions').includes(goal))
  assert.ok(calls.every(call => call.auth === undefined))
})

for (const id of ['text-only', 'no-search']) {
  test('optional search stays unverified and allows saving for ' + id, async t => {
    const {page, calls, model, save, run, search} = await openEndpoint(t)
    await model.fill(id)
    await run.click()
    await search.waitFor()
    assert.ok(await save.isEnabled())
    assert.equal(calls.length, 1)
    assertSampleRequest(calls[0], 'chat/completions', id)
    await search.click()
    await page.getByText(/Search unverified/i).waitFor()
    assert.ok(await save.isEnabled())
    assert.deepEqual(calls[1].body.web_search_options, {})
    if (id === 'text-only') assert.equal(calls.length, 2)
    for (const call of calls.slice(1)) {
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
    const {page,model,key,run,search,save} = await openEndpoint(t, {responsesOnly, searchAnswer})
    const requests = []
    await page.route(tagsUrl, route => {
      requests.push(route.request())
      return route.fulfill({headers:{'access-control-allow-origin':'*'}, json:[
        {name:'v3.15.0rc2'}, {name:requests.length === 1 ? 'v3.14.11' : 'v3.14.10'},
      ]})
    })
    await model.fill('plain-text')
    await key.fill(fakeKey)
    await run.click()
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
  const {page,button,model,save,run,search} = await openEndpoint(t, {searchAnswer})
  await model.fill('plain-text')
  await run.click()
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

test('canceling an optional search retains the approved model, and editing it resets both checks', async t => {
  const {page, button, model, save, run, search} = await openEndpoint(t)
  await model.fill(modelId)
  await run.click()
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
  await model.fill('another-model')
  assert.ok(await search.isHidden())
  assert.ok(await save.isDisabled())
  assert.equal(await page.getByText(/Search verified/).count(), 0)
})

test('optional Chat Completions search accepts a structured citation', async t => {
  const {page, calls, model, save, run, search} = await openEndpoint(t)
  await model.fill(modelId)
  await run.click()
  await search.click()
  await page.getByText(/Search verified/i).waitFor()
  assert.ok(await save.isEnabled())
  assert.equal(calls.length, 2)
  assertSampleRequest(calls[0], 'chat/completions')
  assert.equal(calls[1].url, base + '/chat/completions')
  assert.deepEqual(calls[1].body.web_search_options, {})
})

test('a custom HTTPS endpoint keeps the port and path but requests only its host for planning and search', async t => {
  const {page, calls, access, button, model, key, run, search, save} = await openEndpoint(t, {servers:[customBase]})
  // getAll reads the real grants of the installed extension before the simulated prompt.
  const granted = await page.evaluate(async () => (await chrome.permissions.getAll()).origins)
  assert.deepEqual(granted, ['https://generativelanguage.googleapis.com/*'])
  await key.fill(fakeKey)
  assert.deepEqual(access.requests, [])
  await button('Load models').click()
  await page.locator('option[value="' + modelId + '"]').waitFor({state:'attached'})
  await model.fill(modelId)
  await run.click()
  await search.click()
  await page.getByText(/Search verified/i).waitFor()
  await save.click()
  await page.getByRole('dialog').waitFor({state:'hidden'})
  await button('Plan with AI').click()
  await button('Break down goal').click()
  await page.getByText(step, {exact:true}).waitFor()
  assert.deepEqual(access.requests, [customHost, customHost])
  assert.deepEqual(access.checks, [customHost, customHost, customHost, customHost])
  assert.deepEqual(calls.map(call => call.url), [
    customBase + '/models', ...Array(3).fill(customBase + '/chat/completions'),
  ])
  assert.ok(calls.every(call => call.auth === 'Bearer ' + fakeKey))
  assert.deepEqual(calls[2].body.web_search_options, {})
  assert.equal(calls[3].body.web_search_options, undefined)
})

test('switching HTTPS servers clears credentials and requires a separate host grant', async t => {
  const other = 'https://another.example.test:8123/api/v1'
  const {page, calls, access, button, url, model, key, run, search, save} = await openEndpoint(t, {servers:[customBase, other]})
  await model.fill(modelId)
  await key.fill(fakeKey)
  const remember = page.getByRole('checkbox', {name:'Remember API key on this device'})
  await remember.check()
  await run.click()
  await search.waitFor()
  await save.click()
  await page.getByRole('dialog').waitFor({state:'hidden'})
  await button('Settings').click()
  await button('AI planning').click()
  await button('Remove endpoint key').waitFor()
  assert.ok(await remember.isChecked())
  await key.fill('replacement-key')
  await url.fill(other)
  assert.equal(await key.inputValue(), '')
  assert.ok(!await remember.isChecked())
  assert.ok(await save.isDisabled())
  assert.equal(calls.length, 1)
  await run.click()
  await search.waitFor()
  assert.deepEqual(access.requests, [customHost, {origins:['https://another.example.test/*']}])
  assert.deepEqual(access.checks, access.requests)
  assert.equal(calls.length, 2)
  assert.equal(calls[0].auth, 'Bearer ' + fakeKey)
  assert.equal(calls[1].url, other + '/chat/completions')
  assert.equal(calls[1].auth, undefined)
  await save.click()
  await page.getByRole('dialog').waitFor({state:'hidden'})
  for (const area of ['session','local']) {
    assert.deepEqual(await page.evaluate(area => chrome.storage[area].get('endpointKey'), area), {})
  }
})

test('remembered keys are independent, replaceable and removable across providers', async t => {
  const {page, button, model, key, save, run, search, calls} = await openEndpoint(t)
  const dialog = page.getByRole('dialog')
  const remember = dialog.getByRole('checkbox', {name:'Remember API key on this device'})
  const gemini = dialog.getByLabel('Gemini API key', {exact:true})
  const keys = async () => {
    const saved = await page.evaluate(() => chrome.storage.local.get(['geminiKey','endpointKey']))
    const raw = JSON.stringify(saved)
    for (const value of [base, fakeKey, 'synthetic-gemini', 'replacement-gemini', 'replacement-endpoint']) {
      assert.ok(!raw.includes(value))
    }
    for (const envelope of Object.values(saved)) {
      assert.equal(envelope.version, 1)
      assert.equal(Buffer.from(envelope.iv, 'base64').length, 12)
      assert.ok(envelope.ciphertext.length > 0)
    }
    return saved
  }
  const switchTo = async provider => {
    await button('Settings').click()
    await button('AI planning').click()
    await dialog.getByRole('radio', {name:provider, exact:true}).check()
  }
  await model.fill(modelId)
  await key.fill(fakeKey)
  await remember.check()
  await run.click()
  await search.waitFor()
  await save.click()
  await dialog.waitFor({state:'hidden'})

  await switchTo('Gemini API')
  assert.ok(!await remember.isChecked())
  await gemini.fill('synthetic-gemini')
  await remember.check()
  await button('Save key').click()
  await dialog.waitFor({state:'hidden'})
  const first = await keys()
  assert.notEqual(first.geminiKey.iv, first.endpointKey.iv)
  await switchTo('Gemini API')
  await gemini.fill('replacement-gemini')
  await button('Save key').click()
  await dialog.waitFor({state:'hidden'})
  const second = await keys()
  assert.deepEqual(second.endpointKey, first.endpointKey)
  assert.notEqual(second.geminiKey.iv, first.geminiKey.iv)
  assert.notEqual(second.geminiKey.ciphertext, first.geminiKey.ciphertext)

  await switchTo('OpenAI-compatible')
  await key.fill('replacement-endpoint')
  await run.click()
  await search.waitFor()
  await save.click()
  await dialog.waitFor({state:'hidden'})
  const third = await keys()
  assert.deepEqual(third.geminiKey, second.geminiKey)
  assert.notEqual(third.endpointKey.iv, second.endpointKey.iv)
  assert.notEqual(third.endpointKey.ciphertext, second.endpointKey.ciphertext)
  await switchTo('Gemini API')
  await button('Remove key').click()
  await dialog.waitFor({state:'hidden'})
  assert.deepEqual(await keys(), {endpointKey:third.endpointKey})
  assert.equal(await page.evaluate(async () => (await chrome.storage.local.get('aiProvider')).aiProvider), 'openai')
  await button('Plan with AI').click()
  await button('Break down goal').click()
  await page.getByText(step, {exact:true}).waitFor()
  assert.equal(calls.at(-1).auth, 'Bearer replacement-endpoint')
  await button('Close planner').click()
  await switchTo('OpenAI-compatible')
  await button('Remove endpoint key').click()
  await button('Remove endpoint key').waitFor({state:'detached'})
  assert.deepEqual(await keys(), {})
  assert.deepEqual(await page.evaluate(() => chrome.storage.session.get(['geminiKey','endpointKey'])), {})
})

test('revoked host access prevents search and planning requests to a previously tested endpoint', async t => {
  const {page, calls, access, button, model, key, run, search, save} = await openEndpoint(t, {servers:[customBase]})
  await model.fill(modelId)
  await key.fill(fakeKey)
  await run.click()
  await search.waitFor()
  access.allowed = false
  await search.click()
  await page.getByText(/Search unverified/i).waitFor()
  assert.equal(calls.length, 1)
  await save.click()
  await page.getByRole('dialog').waitFor({state:'hidden'})
  await button('Plan with AI').click()
  await button('Break down goal').click()
  await page.getByText(/Local template/).waitFor()
  assert.deepEqual(access.requests, [customHost])
  assert.deepEqual(access.checks, [customHost, customHost, customHost])
  assert.equal(calls.length, 1)
})

test('declining host access keeps the previous provider and sends nothing', async t => {
  const {page, calls, access, model, key, save, run} = await openEndpoint(t, {servers:[customBase]})
  access.allowed = false
  await model.fill(modelId)
  await key.fill(fakeKey)
  await run.click()
  await page.getByRole('dialog').getByRole('alert').waitFor()
  assert.ok(await save.isDisabled())
  assert.deepEqual(access.requests, [customHost])
  assert.equal(calls.length, 0)
  assert.equal(await page.evaluate(async () => (await chrome.storage.local.get('aiProvider')).aiProvider), undefined)
})

test('the AI test belongs to the exact URL, model and key, including keyless setups', async t => {
  const {calls, url, model, key, save, run, search} = await openEndpoint(t)
  await model.fill(modelId)
  for (const [input, change] of [[model, 'text-only'], [key, fakeKey], [url, base + '/other']]) {
    await run.click()
    await search.waitFor()
    assert.ok(await save.isEnabled())
    assert.equal(calls.at(-1).auth, undefined)
    const original = await input.inputValue()
    await input.fill(change)
    assert.ok(await save.isDisabled())
    assert.ok(await search.isHidden())
    await input.fill(original)
  }
})

test('model discovery, Responses fallback, optional search and planning use the session key', async t => {
  const {page, calls, button, field, model, key, save, run, search} = await openEndpoint(t, {responsesOnly:true})
  await key.fill(fakeKey)
  await button('Load models').click()
  await page.locator('option[value="' + modelId + '"]').waitFor({state:'attached'})
  assert.equal(calls[0].method, 'GET')
  assert.equal(calls[0].url, base + '/models')
  await model.fill(modelId)
  assert.ok(await save.isDisabled())
  await run.click()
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
  await button('Plan with AI').click()
  await button('Break down goal').click()
  await page.getByText(step, {exact:true}).waitFor()
  assert.equal(calls.length, 5)
  assert.ok(assertPlanningRequest(calls[4], 'responses').includes(goal))
  for (const call of calls) {
    assert.equal(call.auth, 'Bearer ' + fakeKey)
    assert.ok(!JSON.stringify(call.body ?? null).includes(fakeKey))
  }
})
