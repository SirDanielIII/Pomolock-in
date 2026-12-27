import test from 'node:test'
import assert from 'node:assert/strict'
import {launchExtension, waitForExtension} from './fixtures/extension.mjs'

test('a browser restart restores the deadline and theme, clears session-only keys and supports offscreen audio', {timeout:30000}, async t => {
  const browser = await launchExtension(t, {persistent:true, timeout:30_000})
  const popup = await browser.open('index.html')
  await popup.getByRole('button', {name:'Switch to light mode'}).click()
  await popup.locator('html[data-theme=light]').waitFor()
  const deadline = await popup.evaluate(async () => {
    await chrome.storage.session.set({
      geminiKey:'synthetic', geminiRetryAt:Date.now()+60000,
      endpointKey:{baseUrl:'http://localhost:11434/v1',key:'synthetic'},
    })
    await chrome.runtime.sendMessage({action:'start'})
    await chrome.runtime.sendMessage({action:'skip'})
    return (await chrome.storage.local.get('timer')).timer.endsAt
  })
  // Chrome lists an offscreen document before its script starts listening.
  await waitForExtension(popup, async () => {
    const docs = await chrome.runtime.getContexts({contextTypes:['OFFSCREEN_DOCUMENT']})
    return docs.length && await chrome.runtime.sendMessage({target:'audio',cue:'work'}) === true
  }, {polling:300, timeout:5000})
  const restarted = await browser.restart()
  const next = await restarted.open('index.html')
  await next.getByText('Break',{exact:true}).waitFor({timeout:5000})
  const restored = await next.evaluate(async () => ({
    timer:(await chrome.storage.local.get('timer')).timer,
    alarm:await chrome.alarms.get('phase-end'),
    theme:document.documentElement.dataset.theme,
    credentials:await chrome.storage.session.get(['geminiKey','geminiRetryAt','endpointKey']),
  }))
  assert.equal(restored.theme,'light')
  assert.deepEqual(restored.credentials,{})
  assert.equal(restored.timer.endsAt,deadline)
  assert.equal(restored.timer.timerRunning,true)
  assert.equal(restored.alarm.scheduledTime,deadline)
})

for (const provider of ['Gemini API', 'OpenAI-Compatible']) {
  test(provider + ' remembers a key across restarts only while opted in', {timeout:45000}, async t => {
    const browser = await launchExtension(t, {persistent:true})
    const custom = provider === 'OpenAI-Compatible'
    const baseUrl = 'https://ai.example.test:9443/team/v1'
    const key = custom ? 'synthetic-endpoint-key' : 'synthetic-gemini-key'
    const header = custom ? 'Bearer ' + key : key
    const name = custom ? 'endpointKey' : 'geminiKey'
    const sessionOnly = {[name]:custom ? {baseUrl,key} : key}
    const address = custom ? baseUrl + '/chat/completions'
      : 'https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-lite-latest:generateContent'
    const calls = []

    async function workspace({context, open}) {
      // Each fresh Chromium process needs its own interception and simulated host grant.
      await context.route(/^https?:\/\//, route => {
        const request = route.request()
        const discovery = custom && request.url() === baseUrl + '/models'
        if (!discovery && request.url() !== address) {
          browser.errors.push('Unexpected request to ' + new URL(request.url()).origin)
          return route.abort()
        }
        const headers = {'access-control-allow-origin':'*', 'access-control-allow-methods':'GET, POST',
          'access-control-allow-headers':'authorization, content-type, x-goog-api-key'}
        if (request.method() === 'OPTIONS') return route.fulfill({status:204, headers})
        calls.push(request.headers()[custom ? 'authorization' : 'x-goog-api-key'])
        if (discovery) return route.fulfill({headers, json:{data:[{id:'sample-model'}]}})
        const text = 'Outline the solar eclipse slides\nDraw the Moon'
        const json = custom ? {choices:[{message:{role:'assistant', content:text}}]}
          : {candidates:[{content:{parts:[{text}]}}]}
        return route.fulfill({headers, json})
      })
      return open('workspace.html', page => page.addInitScript(() => {
        chrome.permissions.request = chrome.permissions.contains = async () => true
        Object.defineProperty(window, 'LanguageModel', {value:undefined})
      }))
    }

    let page = await workspace(browser)
    const click = name => page.getByRole('button', {name, exact:true}).click()
    const field = name => page.getByLabel(name, {exact:true})
    const password = () => field(custom ? 'API Key (Optional)' : 'Gemini API Key')
    const copy = () => page.getByRole('button', {name:'Copy API key', exact:true})
    const remember = () => page.getByRole('checkbox', {name:'Remember API key on this device', exact:true})
    const save = async name => {
      await click(name)
      await page.getByRole('dialog').waitFor({state:'hidden'})
    }
    async function checkMaskedKey() {
      assert.equal(await password().getAttribute('type'), 'password')
      assert.equal(await password().inputValue(), '•'.repeat(key.length))
      assert.doesNotMatch(await password().getAttribute('placeholder') ?? '', /•/)
      assert.ok(await page.getByRole('button', {name:/^(Show|Hide) API key$/}).isHidden())
      assert.ok(await copy().isHidden())
    }
    async function checkStores(local, session) {
      const keys = ['geminiKey','endpointKey']
      assert.deepEqual(await page.evaluate(keys => chrome.storage.local.get(keys), keys), local)
      assert.deepEqual(await page.evaluate(keys => chrome.storage.session.get(keys), keys), session)
      for (const area of ['local','sync']) {
        const persisted = await page.evaluate(area => chrome.storage[area].get(null), area)
        assert.ok(!JSON.stringify(persisted).includes(key))
      }
    }

    await click('Settings')
    await click('AI Planning')
    await page.getByRole('radio', {name:provider, exact:true}).check()
    if (custom) await field('Base URL').fill(baseUrl)
    await password().fill(key)
    assert.ok(!await remember().isChecked())
    await remember().check()
    const warning = page.getByRole('dialog').getByText(
      'Encrypted on this device. Anyone using your Chrome profile can still use this key.',
      {exact:true},
    )
    await warning.waitFor()
    await checkStores({}, {})
    if (custom) {
      await click('Load models')
      await page.getByRole('button', {name:'Test web search'}).waitFor()
      const model = page.getByRole('combobox', {name:'Model', exact:true})
      assert.ok(await model.isVisible())
      assert.equal(await model.inputValue(), 'sample-model')
      assert.deepEqual(calls, [header, header], 'one discovery request and one automatic model check')
      assert.deepEqual(await page.evaluate(() => chrome.storage.local.get(['aiProvider', 'endpoint'])), {})
      await checkStores({}, {})
    }
    await save(custom ? 'Save preference' : 'Save key')
    assert.deepEqual(calls, custom ? [header, header] : [header])
    const stored = await page.evaluate(name => chrome.storage.local.get(name), name)
    const envelope = stored[name]
    assert.deepEqual(Object.keys(envelope).sort(), ['ciphertext','iv','version'])
    assert.equal(envelope.version, 1)
    assert.match(envelope.iv, /^[A-Za-z0-9+/]{16}$/)
    assert.ok(Buffer.from(envelope.ciphertext, 'base64').length > key.length)
    assert.ok(!JSON.stringify(envelope).includes(baseUrl))
    await checkStores(stored, {})

    calls.length = 0
    page = await workspace(await browser.restart())
    await field('New goal').fill('Prepare a talk')
    await click('Plan with AI')
    await click('Break down goal')
    await page.getByText('Outline the solar eclipse slides', {exact:true}).waitFor()
    assert.deepEqual(calls, [header])
    await checkStores(stored, {})
    await click('Change provider')
    assert.ok(await remember().isChecked())
    assert.ok(!(await page.locator('body').innerText()).includes(key))
    await checkMaskedKey()
    await password().press('ControlOrMeta+a')
    assert.deepEqual(await password().evaluate(input => [input.selectionStart, input.selectionEnd]), [0, key.length])
    await page.keyboard.insertText('replacement-key')
    assert.equal(await password().inputValue(), 'replacement-key')
    assert.ok(await page.getByRole('button', {name:'Show API key', exact:true}).isVisible())
    assert.ok(await copy().isVisible())
    await click('Close settings')
    await checkStores(stored, {})
    await click('Change provider')
    await checkMaskedKey()
    await remember().uncheck()
    await save('Save preference')
    assert.equal(calls.length, 1, 'changing storage alone never sends the key to a server')
    await checkStores({}, sessionOnly)

    await click('Change provider')
    await checkMaskedKey()
    if (custom) {
      await field('Base URL').fill(baseUrl + '/other')
      assert.equal(await password().inputValue(), '')
      assert.doesNotMatch(await password().getAttribute('placeholder') ?? '', /•/)
      assert.ok(await page.getByRole('button', {name:/^(Show|Hide) API key$/}).isHidden())
      assert.ok(await copy().isHidden())
      await field('Base URL').fill(baseUrl)
      await checkMaskedKey()
    }
    await password().press('End')
    await password().press('Backspace')
    assert.equal(await password().inputValue(), '')
    assert.ok(await page.getByRole('button', {name:/^(Show|Hide) API key$/}).isHidden())
    assert.ok(await copy().isHidden())
    await click('Close settings')
    await checkStores({}, sessionOnly)
    await click('Change provider')
    await checkMaskedKey()
    assert.deepEqual(calls, [header], 'masks and discarded changes do not trigger requests')

    page = await workspace(await browser.restart())
    await click('Plan with AI')
    if (custom) {
      await page.getByText(/to reconnect your model in Settings/).waitFor()
      assert.ok(await field('Base URL').isHidden())
      await click('Change provider')
      assert.equal(await field('Base URL').inputValue(), baseUrl)
    }
    await password().waitFor()
    assert.equal(await password().inputValue(), '')
    assert.doesNotMatch(await password().getAttribute('placeholder') ?? '', /•/)
    if (custom) assert.ok(await remember().isHidden())
    else assert.ok(!await remember().isChecked())
    await checkStores({}, {})
  })
}
