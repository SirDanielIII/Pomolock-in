import assert from 'node:assert/strict'
import test from 'node:test'
import {launchExtension, waitForExtension} from './fixtures/extension.mjs'

const baseUrl = 'https://planner.example.test/team/v1'
const endpoint = {baseUrl, model:'test', protocol:'chat/completions', requiresKey:true}
const legacy = {geminiKey:'old-gemini-value', endpointKey:{baseUrl, key:'old-endpoint-value'}}
const names = Object.keys(legacy)

function blockRequests({context, errors}) {
  return context.route(/^https?:\/\//, route => {
    errors.push('Unexpected request to ' + new URL(route.request().url()).origin)
    return route.abort()
  })
}

test('startup encrypts both legacy credentials before the planner opens, including an inactive provider', async t => {
  const browser = await launchExtension(t, {persistent:true})
  const seed = await browser.open('index.html')
  await seed.evaluate(data => chrome.storage.local.set(data), {...legacy, endpoint, aiProvider:'nano'})
  const restarted = await browser.restart()
  await blockRequests(restarted)
  const page = await restarted.open('index.html')
  const local = await waitForExtension(page, async () => {
    const stored = await chrome.storage.local.get(null)
    if (stored.geminiKey?.version === 1 && stored.endpointKey?.version === 1) return stored
  })
  for (const secret of [legacy.geminiKey, legacy.endpointKey.key]) assert.ok(!JSON.stringify(local).includes(secret))
  assert.notEqual(local.geminiKey.iv, local.endpointKey.iv)
  assert.deepEqual(await page.evaluate(names => chrome.storage.session.get(names), names), {})
  assert.equal(local.aiProvider, 'nano')
  assert.deepEqual(local.endpoint, endpoint)

  const metadata = await page.evaluate(() => new Promise((resolve, reject) => {
    const open = indexedDB.open('pomolock-credentials')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const request = open.result.transaction('keys').objectStore('keys').get('profile')
      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        const {algorithm, extractable} = request.result
        resolve({algorithm, extractable})
      }
      open.result.close()
    }
  }))
  assert.deepEqual(metadata, {algorithm:{name:'AES-GCM', length:256}, extractable:false})

  // Moving each credential back to session storage proves it survived migration intact.
  const click = name => page.getByRole('button', {name, exact:true}).click()
  for (const provider of ['Gemini API', 'OpenAI-Compatible']) {
    await click('Settings')
    await click('AI Planning')
    await page.getByRole('radio', {name:provider, exact:true}).check()
    const remember = page.getByRole('checkbox', {name:'Remember API key on this device'})
    assert.ok(await remember.isChecked())
    await remember.uncheck()
    await click('Save preference')
    await page.getByRole('dialog').waitFor({state:'hidden'})
  }
  assert.deepEqual(await page.evaluate(names => chrome.storage.session.get(names), names), legacy)
  assert.deepEqual(await page.evaluate(names => chrome.storage.local.get(names), names), {})
})

test('damaged credentials, an endpoint path change and a lost profile key prompt for re-entry', async t => {
  const browser = await launchExtension(t)
  await blockRequests(browser)
  const page = await browser.open('workspace.html')
  const set = data => page.evaluate(data => chrome.storage.local.set(data), data)
  await set({...legacy, endpoint, aiProvider:'api'})
  await page.getByRole('button', {name:'Plan with AI'}).click()
  const ready = page.getByRole('button', {name:'Break down goal'})
  await ready.waitFor()
  const {geminiKey, endpointKey} = await page.evaluate(names => chrome.storage.local.get(names), names)
  await set({geminiKey:{...geminiKey, ciphertext:endpointKey.ciphertext}})
  await page.getByLabel('Gemini API Key', {exact:true}).waitFor()
  await page.getByText(/unlock your saved key/).waitFor()
  await set({aiProvider:'openai'})
  await ready.waitFor()
  await set({endpoint:{...endpoint, baseUrl:baseUrl + '/other'}})
  const reconnect = page.getByText(/to reconnect your model in Settings/)
  const password = page.getByLabel('API Key (Optional)', {exact:true})
  await reconnect.waitFor()
  assert.ok(await password.isHidden())
  await set({endpoint})
  await ready.waitFor()
  await page.evaluate(() => new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase('pomolock-credentials')
    request.onsuccess = () => resolve()
    request.onerror = () => reject(request.error)
  }))
  await page.reload()
  await page.getByRole('button', {name:'Close planner'}).waitFor()
  await reconnect.waitFor()
  await page.getByRole('button', {name:'Change provider'}).click()
  await password.waitFor()
  assert.equal(await password.inputValue(), '')
  await page.getByRole('button', {name:'Remove endpoint key'}).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('radio', {name:'Gemini API', exact:true}).check()
  await dialog.getByRole('button', {name:'Remove key', exact:true}).click()
  await dialog.waitFor({state:'hidden'})
  assert.deepEqual(await page.evaluate(names => chrome.storage.local.get(names), names), {})
})

test('opting out removes the remembered copy even if the session write is interrupted', async t => {
  const browser = await launchExtension(t)
  await blockRequests(browser)
  const page = await browser.open('index.html')
  await page.evaluate(key => chrome.storage.local.set({geminiKey:key}), legacy.geminiKey)
  const click = name => page.getByRole('button', {name, exact:true}).click()
  await click('Settings')
  await click('AI Planning')
  await page.getByRole('checkbox', {name:'Remember API key on this device'}).uncheck()
  await page.evaluate(() => {
    chrome.storage.session.set = async () => { throw new Error('Simulated interruption') }
  })
  await click('Save preference')
  await page.getByRole('alert').getByText(/Could not save/).waitFor()
  assert.deepEqual(await page.evaluate(() => chrome.storage.local.get('geminiKey')), {})
})

test('unavailable encryption never persists plaintext and still allows a session-only key', async t => {
  const browser = await launchExtension(t)
  await blockRequests(browser)
  const calls = []
  await browser.context.route('https://generativelanguage.googleapis.com/**', route => {
    calls.push(route.request().headers()['x-goog-api-key'])
    const text = 'Outline the solar eclipse slides\nDraw the Moon'
    return route.fulfill({json:{candidates:[{content:{parts:[{text}]}}]}})
  })
  const page = await browser.open('workspace.html', page => page.addInitScript(() => {
    indexedDB.open = () => { throw new Error('Storage unavailable') }
  }))
  await page.evaluate(data => chrome.storage.local.set(data), legacy)
  const click = name => page.getByRole('button', {name, exact:true}).click()
  await click('Plan with AI')
  const input = page.getByLabel('Gemini API Key', {exact:true})
  await input.fill('new-test-key')
  const remember = page.getByRole('checkbox', {name:'Remember API key on this device'})
  await remember.check()
  await click('Save key')
  await page.getByRole('alert').getByText(/Could not save/).waitFor()
  for (const area of ['local','session','sync']) {
    assert.deepEqual(await page.evaluate(({area, names}) => chrome.storage[area].get(names), {area, names}), {})
  }
  await remember.uncheck()
  await click('Save key')
  await page.getByRole('button', {name:'Break down goal'}).waitFor()
  assert.deepEqual(calls, ['new-test-key'])
  assert.deepEqual(await page.evaluate(names => chrome.storage.session.get(names), names), {geminiKey:'new-test-key'})
  assert.deepEqual(await page.evaluate(names => chrome.storage.local.get(names), names), {})
})
