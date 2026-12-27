import assert from 'node:assert/strict'
import {launchExtension} from './extension.mjs'

export const base = 'http://localhost:11434/v1'
export const customBase = 'https://ai.example.test:9443/team/agent/v1'
export const customHost = {origins:['https://ai.example.test/*']}
export const modelId = 'local-search'
export const fakeKey = 'synthetic-endpoint-key'
export const goal = 'Study Saturn and its moons'
const step = 'Compare Titan and Enceladus'
export const sampleSteps = [
  'Research the causes of solar eclipses',
  'Draw a diagram of the Sun and Moon',
  'Prepare slides for the class',
].join('\n')

export async function openEndpoint(t, {responsesOnly = false, reply = sampleSteps, status = 200, servers = [base],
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
      return route.fulfill({headers, json: {data: [modelId, 'text-only', 'no-search', 'plain-text'].map(id => ({id}))}})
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
  const model = page.getByRole('combobox', {name:'Model', exact:true})
  const key = field('API key (optional)')
  const save = button('Save preference')
  const load = button('Load models')
  const search = button('Test web search')
  await url.fill(servers[0])
  async function choose(id = modelId) {
    await load.click()
    await model.waitFor()
    assert.equal(await model.inputValue(), '')
    assert.ok(await save.isDisabled())
    assert.equal(calls.at(-1).method, 'GET')
    await model.selectOption(id)
  }
  async function breakDown() {
    await button('Plan with AI').click()
    await button('Break down goal').click()
    await page.getByText(step, {exact:true}).waitFor()
  }
  return {page, calls, access, button, field, url, model, key, save, load, choose, search, breakDown}
}

export function assertPlanningRequest(call, protocol, model = modelId) {
  assert.equal(call.url, base + '/' + protocol)
  assert.equal(call.method, 'POST')
  assert.equal(call.body.model, model)
  assert.equal(call.body.web_search_options, undefined)
  assert.equal(call.body.tools, undefined)
  if (protocol === 'responses') return call.body.input
  assert.equal(call.body.stream, false)
  return call.body.messages.find(message => message.role === 'user').content
}

export function assertSampleRequest(call, protocol, model) {
  const prompt = assertPlanningRequest(call, protocol, model)
  assert.match(prompt, /steps?|tasks?/i)
  assert.match(prompt, /class presentation/i)
  assert.match(prompt, /solar eclipses?/i)
  assert.ok(!JSON.stringify(call.body).includes(goal))
}
