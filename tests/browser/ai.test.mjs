import assert from 'node:assert/strict'
import test from 'node:test'
import {launchExtension} from './extension.mjs'

const fakeKey = 'fake-test-key-for-intercepted-requests-only'
const cloudStep = 'Sketch a map of the solar system'
const nextStep = 'Label the inner planets'
const sample = 'Outline the solar eclipse presentation\nDraw the Moon'
const nanoStep = 'Read one page about Saturn'

function completion(text) {
  return { candidates: [{ finishReason: 'STOP', content: { parts: [{ text }] } }] }
}

async function openPlanner(t, status = 200) {
  const {context, open, errors} = await launchExtension(t, {
    args: ['--host-resolver-rules=MAP generativelanguage.googleapis.com ~NOTFOUND'],
  })
  const requests = []
  const checks = []
  // Never send even synthetic goals or credentials to an external service.
  await context.route(/^https?:\/\//, route => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin !== 'https://generativelanguage.googleapis.com') {
      errors.push('Unexpected request to ' + url.origin)
      return route.abort()
    }
    const prompt = request.postDataJSON().contents[0].parts[0].text
    const call = { url, method: request.method(), headers: request.headers(), body: request.postData() }
    if (prompt.includes('solar eclipses')) {
      checks.push(call)
      return route.fulfill({json:completion(sample)})
    }
    requests.push(call)
    const text = prompt.startsWith('Suggest one new task') ? nextStep : cloudStep + '\nLook up orbital periods'
    return route.fulfill({
      status,
      json: status === 200
        ? completion(text)
        : { error: { message: 'synthetic API failure' } },
    })
  })
  const page = await open('workspace.html', page => page.addInitScript(({step, sample}) => {
    window.nanoStarts = 0
    Object.defineProperty(window, 'LanguageModel', { value: {
      availability: async () => 'available',
      create: async () => {
        window.nanoStarts++
        return { prompt: async prompt => prompt.includes('solar eclipses') ? sample : step, destroy() {} }
      },
    } })
  }, {step:nanoStep, sample}))
  const click = name => page.getByRole('button', { name, exact: true }).click()
  const draft = page.getByLabel('New goal', { exact: true })
  await draft.fill('Unrelated example task')
  await click('Add goal')
  await page.getByRole('button', { name: 'Edit Unrelated example task' }).waitFor()
  await draft.fill('Study astronomy')
  await click('Plan with AI')
  const key = page.getByLabel('Gemini API key', { exact: true })
  await key.waitFor()
  assert.equal(await key.getAttribute('type'), 'password')
  assert.doesNotMatch(await page.locator('.ai-settings').first().innerText(), /Gemini \d|Flash-Lite/i)
  assert.equal(requests.length, 0)
  assert.equal(checks.length, 0)
  const saveKey = async () => {
    await key.fill(fakeKey)
    await page.getByText('Gemini API passed the planning check.').waitFor()
    assert.equal(checks.length, 1)
    assert.equal(checks[0].headers['x-goog-api-key'], fakeKey)
    assert.doesNotMatch(checks[0].body, /Study astronomy|Unrelated example task/)
    await click('Save key')
    await page.getByRole('button', { name: 'Break down goal' }).waitFor()
    assert.equal(requests.length, 0)
    assert.equal(await page.evaluate(async () => (await chrome.storage.session.get('geminiKey')).geminiKey), fakeKey)
    for (const area of ['sync', 'local']) {
      const persisted = await page.evaluate(name => chrome.storage[name].get(null), area)
      assert.ok(!JSON.stringify(persisted).includes(fakeKey))
    }
  }
  const settings = async () => {
    await click('Settings')
    await click('AI planning')
  }
  return { page, click, requests, checks, saveKey, settings }
}

test('copying and revealing unsaved keys preserves the draft without submitting or rechecking', async t => {
  const {page, click, checks, requests} = await openPlanner(t)
  await click('Change provider')
  const dialog = page.getByRole('dialog')
  await dialog.evaluate(element => {
    window.submissions = 0
    window.copies = []
    Object.defineProperty(navigator, 'clipboard', {value:{
      writeText:async text => { window.copies.push(text) },
    }})
    element.addEventListener('submit', () => { window.submissions++ })
  })
  for (const [provider, label] of [['Gemini API', 'Gemini API key'], ['OpenAI-compatible', 'API key (optional)']]) {
    await dialog.getByRole('radio', {name:provider, exact:true}).check()
    const field = dialog.getByLabel(label, {exact:true})
    const eye = dialog.getByRole('button', {name:/^(Show|Hide) API key$/})
    const copy = dialog.getByRole('button', {name:'Copy API key', exact:true})
    assert.ok(await eye.isHidden())
    assert.ok(await copy.isHidden())
    await field.fill(fakeKey)
    assert.ok(await eye.isVisible())
    assert.ok(await copy.isVisible())
    await copy.click()
    await copy.locator('.lucide-check').waitFor()
    assert.equal(await field.getAttribute('type'), 'password')
    if (provider === 'Gemini API') await dialog.getByText('Gemini API passed the planning check.').waitFor()
    for (const [name, type] of [['Show API key', 'text'], ['Hide API key', 'password']]) {
      await dialog.getByRole('button', {name, exact:true}).click()
      assert.equal(await field.getAttribute('type'), type)
      assert.equal(await field.inputValue(), fakeKey)
      if (provider === 'Gemini API') assert.ok(await dialog.getByRole('button', {name:'Save key'}).isEnabled())
    }
    await field.clear()
    assert.ok(await eye.isHidden())
    assert.ok(await copy.isHidden())
  }
  assert.equal(await page.evaluate(() => window.submissions), 0)
  assert.deepEqual(await page.evaluate(() => window.copies), [fakeKey, fakeKey])
  assert.equal(checks.length, 1)
  assert.equal(requests.length, 0)
})

test('first use can skip the key and run Gemini Nano without any network requests', async t => {
  const { page, click, requests } = await openPlanner(t)
  await click('Use Gemini Nano')
  await click('Save preference')
  await click('Break down goal')
  await page.getByText(nanoStep, { exact: true }).waitFor()
  assert.equal(await page.evaluate(async () => (await chrome.storage.local.get('aiProvider')).aiProvider), 'nano')
  assert.equal(requests.length, 0)
})

test('Change provider opens AI settings directly during setup and after saving', async t => {
  const {page, click, requests, saveKey} = await openPlanner(t)
  const dialog = page.getByRole('dialog')
  const radio = name => dialog.getByRole('radio', {name, exact:true})
  const goals = page.getByRole('region', {name:/^Goals/})
  await click('Change provider')
  await dialog.getByRole('button', {name:'AI planning', pressed:true}).waitFor()
  assert.ok(await radio('Gemini API').isChecked())
  await radio('OpenAI-compatible').check()
  await dialog.getByRole('button', {name:'Load models'}).waitFor()
  assert.ok(await dialog.getByRole('combobox', {name:'Model'}).isHidden())
  await click('Close settings')
  await saveKey()
  for (const provider of ['Gemini Nano', 'Gemini API']) {
    await click('Change provider')
    await radio(provider).check()
    await click('Save preference')
    await dialog.waitFor({state:'hidden'})
    await goals.getByText(provider, {exact:true}).waitFor()
  }
  assert.equal(requests.length, 0)
})

async function assertGraySpinner(container) {
  const color = await container.locator('.lucide-loader-circle').evaluate(icon => getComputedStyle(icon).color)
  assert.match(color, /^rgb\((\d+), \1, \1\)$/)
}

test('Nano shows spinners only while checking and keeps information separate from results', async t => {
  const {page, click} = await openPlanner(t)
  await page.emulateMedia({reducedMotion:'no-preference'})
  await page.evaluate(() => {
    window.availability = Promise.withResolvers()
    window.planCheck = Promise.withResolvers()
    window.LanguageModel.availability = () => window.availability.promise
    window.LanguageModel.create = async () => ({prompt:() => window.planCheck.promise, destroy() {}})
  })
  await click('Change provider')
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('radio', {name:'Gemini Nano'}).check()
  const row = text => dialog.locator('li').filter({hasText:text})
  const animation = text => row(text).locator('.lucide-loader-circle').evaluate(icon => getComputedStyle(icon).animationName)
  assert.notEqual(await animation('Checking for Nano'), 'none')
  await page.evaluate(() => window.availability.resolve('available'))
  assert.notEqual(await animation('Trying a sample goal'), 'none')
  await assertGraySpinner(dialog)
  assert.equal(await row('Nano is downloaded').locator('.lucide-check').count(), 1)
  await page.emulateMedia({reducedMotion:'reduce'})
  assert.equal(await animation('Trying a sample goal'), 'none')
  await page.evaluate(sample => window.planCheck.resolve(sample), sample)
  await row('Ready to plan').locator('.lucide-check').waitFor()
  assert.equal(await dialog.locator('.lucide-loader-circle').count(), 0)
  for (const text of ['Runs on your device', 'No API key needed']) {
    await row(text).waitFor()
    assert.equal(await row(text).locator('svg').count(), 0)
  }
})

test('Manage Gemini Nano opens Chrome AI settings without switching providers or starting a download', async t => {
  const {page, click, requests} = await openPlanner(t)
  await click('Change provider')
  const dialog = page.getByRole('dialog')
  const management = dialog.getByText('Manage Gemini Nano', {exact:true})
  assert.ok(await management.isHidden())
  await dialog.getByRole('radio', {name:'Gemini Nano'}).check()
  await dialog.getByText(/Nano is downloaded/).waitFor()
  await management.click()
  await dialog.getByText(/To delete Nano/).waitFor()
  assert.deepEqual(await page.evaluate(() => chrome.storage.local.get('aiProvider')), {})
  await click('Save preference')
  await dialog.waitFor({state:'hidden'})
  await page.evaluate(() => { window.nanoStarts = 0 })
  await click('Change provider')
  await dialog.getByText('Manage Gemini Nano', {exact:true}).click()
  await dialog.getByText(/Other Chrome features/).waitFor()
  const opened = page.context().waitForEvent('page')
  await click('Open Chrome AI settings')
  const settings = await opened
  await settings.waitForURL('chrome://settings/ai')
  assert.ok(await dialog.getByRole('radio', {name:'Gemini Nano'}).isChecked())
  assert.equal(await page.evaluate(() => window.nanoStarts), 0)
  assert.equal(requests.length, 0)
})

test('breaking down a saved goal follows its ID through edits, reordering and provider changes', async t => {
  const {page, click, requests, saveKey} = await openPlanner(t)
  await saveKey()
  const draft = page.getByLabel('New goal', {exact:true})
  const picker = page.getByRole('combobox', {name:'Goal to break down'})
  await click('Add goal')
  await page.getByRole('button', {name:'Edit Study astronomy'}).waitFor()
  await draft.fill('Draft a speech')
  await picker.selectOption({label:'Study astronomy'})
  const id = await picker.inputValue()
  await click('Edit Study astronomy')
  const edit = page.getByLabel('Edit goal', {exact:true})
  await edit.fill('Study the Moon')
  await edit.press('Enter')
  await page.getByRole('button', {name:'Reorder Study the Moon'}).press('ArrowUp')
  await page.getByRole('listitem').first().getByText('Study the Moon').waitFor()
  await click('Change provider')
  await page.getByRole('radio', {name:'Gemini Nano'}).check()
  await click('Save preference')
  await page.getByText('Gemini Nano', {exact:true}).waitFor()
  await click('Change provider')
  await page.getByRole('radio', {name:'Gemini API'}).check()
  await click('Save preference')
  await page.getByText('Gemini API', {exact:true}).waitFor()
  assert.equal(await picker.inputValue(), id)
  await click('Break down goal')
  await page.getByText(cloudStep, {exact:true}).waitFor()
  const prompt = JSON.parse(requests[0].body).contents[0].parts[0].text
  assert.equal(JSON.parse(prompt.split('\n').at(-1)), 'Study the Moon')
  assert.doesNotMatch(prompt, /Unrelated example task|Draft a speech/)
  await click('Skip')
  await click('Skip')
  await click('Delete Study the Moon')
  await page.getByRole('button', {name:'Edit Study the Moon'}).waitFor({state:'detached'})
  assert.equal(await picker.locator('option:checked').innerText(), 'Draft · Draft a speech')
  await draft.fill('')
  assert.equal(await picker.locator('option:checked').innerText(), 'Unrelated example task')
  assert.equal(requests.length, 1)
})

test('planning shows cancellable progress for a breakdown and the next step', {timeout: 30000}, async t => {
  const { page, click, requests, saveKey } = await openPlanner(t)
  await saveKey()
  const goals = page.getByRole('region', { name: /^Goals/ })
  const status = goals.getByRole('status').filter({ hasText: 'Generating' })
  const cancel = goals.getByRole('button', { name: 'Cancel', exact: true })
  const animation = () => status.locator('svg').evaluate(icon => getComputedStyle(icon).animationName)
  async function start(action, heading) {
    // Hold each intercepted request until the in-progress UI has been checked.
    const pending = Promise.withResolvers()
    await page.route('https://generativelanguage.googleapis.com/**', route => pending.resolve(route), {times: 1})
    await click(action)
    await status.getByText(heading, {exact: true}).waitFor()
    await status.getByText(/Planning with the Gemini API/).waitFor()
    assert.ok(await cancel.isEnabled())
    assert.equal(await goals.getByRole('button', {name: action}).count(), 0)
    return pending.promise
  }

  await page.emulateMedia({reducedMotion: 'no-preference'})
  const breakdown = await start('Break down goal', 'Generating steps…')
  assert.notEqual(await animation(), 'none')
  await assertGraySpinner(status)
  await cancel.click()
  await breakdown.abort()
  await goals.getByRole('button', {name: 'Break down goal'}).waitFor()
  assert.equal(await status.count(), 0)
  assert.equal(await goals.getByRole('button', {name: 'Add suggestion'}).count(), 0)
  assert.equal(await page.getByLabel('New goal', {exact: true}).inputValue(), 'Study astronomy')

  await page.emulateMedia({reducedMotion: 'reduce'})
  const next = await start('Suggest next step', 'Generating next step…')
  assert.equal(await animation(), 'none')
  await next.fulfill({json: completion(nextStep)})
  await page.getByText(nextStep, {exact: true}).waitFor()
  assert.equal(await status.count(), 0)
  assert.equal(await cancel.count(), 0)
  assert.equal(requests.length, 0)
})

test('a cancelled Nano prompt cannot clear a newer generation or show stale suggestions', async t => {
  const { page, click, requests } = await openPlanner(t)
  await click('Use Gemini Nano')
  await click('Save preference')
  await page.evaluate(() => {
    window.prompts = []
    // Simulate a local model that finishes after the user cancels.
    window.LanguageModel.create = async () => ({
      prompt: () => new Promise(resolve => window.prompts.push(resolve)),
      destroy() {},
    })
  })
  await click('Break down goal')
  await page.waitForFunction(() => window.prompts.length === 1)
  await click('Cancel')
  await click('Suggest next step')
  await page.waitForFunction(() => window.prompts.length === 2)
  await page.evaluate(() => window.prompts[0]('Discard this old result'))
  await page.getByRole('status').getByText('Generating next step…').waitFor()
  await page.evaluate(step => window.prompts[1](step), nanoStep)
  await page.getByText(nanoStep, {exact: true}).waitFor()
  assert.equal(await page.getByText('Discard this old result').count(), 0)
  assert.equal(requests.length, 0)
})

test('invalid input stays local and an expired key prompts again without sending a request', async t => {
  const { page, click, requests, saveKey } = await openPlanner(t)
  const field = page.getByLabel('Gemini API key', { exact: true })
  await field.fill('malformed key')
  assert.ok(await page.getByRole('button', {name:'Save key'}).isDisabled())
  await page.getByRole('alert').getByText(/without spaces/).waitFor()
  assert.equal(await page.evaluate(async () => (await chrome.storage.session.get('geminiKey')).geminiKey), undefined)
  await saveKey()
  await click('Close planner')
  await page.evaluate(() => chrome.storage.session.clear())
  await page.reload()
  await click('Plan with AI')
  await field.waitFor()
  assert.equal(await field.inputValue(), '')
  assert.equal(await page.getByRole('button', { name: 'Save key' }).isDisabled(), true)
  assert.equal(requests.length, 0)
})

test('remembering a key requires trusted storage access and does not silently persist on failure', async t => {
  const {page, click, requests, saveKey} = await openPlanner(t)
  await page.evaluate(() => {
    chrome.storage.local.setAccessLevel = async ({accessLevel}) => {
      window.attemptedAccess = accessLevel
      throw new Error('Simulated storage error')
    }
  })
  const remember = page.getByRole('checkbox', {name:'Remember API key on this device'})
  await page.getByLabel('Gemini API key', {exact:true}).fill(fakeKey)
  await remember.check()
  await click('Save key')
  await page.getByRole('alert').getByText(/Could not save/).waitFor()
  assert.equal(await page.evaluate(() => window.attemptedAccess), 'TRUSTED_CONTEXTS')
  for (const area of ['local','session','sync']) {
    assert.deepEqual(await page.evaluate(area => chrome.storage[area].get('geminiKey'), area), {})
  }
  await remember.uncheck()
  await saveKey()
  assert.equal(requests.length, 0)
})

test('cloud planning is explicit, sends only the selected goal, and respects preference changes', async t => {
  const { page, click, requests, saveKey, settings } = await openPlanner(t)
  await saveKey()
  await click('Break down goal')
  await page.getByText(cloudStep, { exact: true }).waitFor()
  assert.equal(requests.length, 1)
  const [{ url, method, headers, body }] = requests
  assert.equal(method, 'POST')
  assert.equal(url.pathname, '/v1beta/models/gemini-flash-lite-latest:generateContent')
  assert.equal(JSON.parse(body).generationConfig.maxOutputTokens, 384)
  assert.ok(!url.href.includes(fakeKey))
  assert.equal(headers['x-goog-api-key'], fakeKey)
  assert.ok(!body.includes(fakeKey))
  const prompt = JSON.parse(body).contents[0].parts[0].text
  assert.match(prompt, /Study astronomy/)
  assert.match(prompt, /40 minutes/)
  assert.doesNotMatch(body, /Unrelated example task/)

  await click('Close planner')
  await settings()
  const radio = name => page.getByRole('radio', { name, exact: true })
  await radio('Gemini Nano').check()
  await click('Save preference')
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  await page.reload()
  await click('Plan with AI')
  await click('Break down goal')
  await page.getByText(nanoStep, { exact: true }).waitFor()
  assert.equal(requests.length, 1)

  await click('Close planner')
  await settings()
  await radio('Gemini API').check()
  await click('Save preference')
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  await click('Plan with AI')
  await click('Break down goal')
  await page.getByText(cloudStep, { exact: true }).waitFor()
  assert.equal(requests.length, 2)
  await click('Close planner')
  await settings()
  await click('Remove key')
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  assert.equal(await page.evaluate(async () => (await chrome.storage.session.get('geminiKey')).geminiKey), undefined)
  await click('Plan with AI')
  await page.getByLabel('Gemini API key', {exact:true}).waitFor()
  assert.equal(await page.evaluate(async () => (await chrome.storage.local.get('aiProvider')).aiProvider), 'api')
  assert.equal(requests.length, 2)
})

test('accepted suggestions persist and the next step uses only saved goals', async t => {
  const { page, click, requests, saveKey } = await openPlanner(t)
  const saved = text => page.getByRole('button', { name: 'Edit ' + text, exact: true })
  await saveKey()
  await click('Break down goal')
  await page.getByText(cloudStep, { exact: true }).waitFor()
  // Hold the same lock another workspace tab uses to save a goal.
  await page.evaluate(() => new Promise(acquired => {
    void navigator.locks.request('pomolock-goals', () => new Promise(release => {
      window.releaseGoalLock = release
      acquired()
    }))
  }))
  await click('Add suggestion')
  assert.ok(await page.getByRole('button', { name: 'Add suggestion' }).isDisabled())
  assert.ok(await page.getByRole('button', { name: 'Skip', exact: true }).isDisabled())
  await page.evaluate(() => window.releaseGoalLock())
  await saved(cloudStep).waitFor()
  await page.getByText('Look up orbital periods', { exact: true }).waitFor()
  await click('Skip')
  await click('Suggest next step')
  await page.getByText(nextStep, { exact: true }).waitFor()
  const prompt = JSON.parse(requests[1].body).contents[0].parts[0].text
  assert.deepEqual(JSON.parse(prompt.split('\n').at(-1)), ['Unrelated example task', cloudStep])
  assert.equal(await saved(nextStep).count(), 0)
  await click('Add suggestion')
  await saved(nextStep).waitFor()
  await page.reload()
  await saved(nextStep).waitFor()
  assert.deepEqual(await page.locator('.goal-text').allTextContents(), ['Unrelated example task', cloudStep, nextStep])
  assert.equal(requests.length, 2)
})

test('a rate limit offers Nano and blocks repeated API calls during cooldown', async t => {
  const { page, click, requests, saveKey } = await openPlanner(t, 429)
  await saveKey()
  await click('Change provider')
  await page.getByRole('dialog').getByRole('checkbox', {name:'Remember API key on this device'}).check()
  await click('Save preference')
  await page.getByRole('dialog').waitFor({state:'hidden'})
  assert.deepEqual(await page.evaluate(() => chrome.storage.session.get('geminiKey')), {})
  const local = await page.evaluate(() => chrome.storage.local.get(null))
  assert.equal(local.geminiKey.version, 1)
  assert.ok(!JSON.stringify(local).includes(fakeKey))
  await click('Break down goal')
  await page.getByText('Use Gemini Nano for this request?').waitFor()
  await click('Use Gemini Nano')
  await page.getByText(nanoStep, { exact: true }).waitFor()
  assert.equal(requests.length, 1)
  assert.equal(requests[0].headers['x-goog-api-key'], fakeKey)
  assert.ok(!(await page.locator('body').innerText()).includes(fakeKey))
  await click('Skip')
  await click('Suggest next step')
  await page.getByText('Use Gemini Nano for this request?').waitFor()
  await click('Use Gemini Nano')
  await page.getByText(nanoStep, { exact: true }).waitFor()
  assert.equal(requests.length, 1)
  await click('Skip')
  await page.evaluate(() => chrome.storage.session.set({ geminiRetryAt: Date.now() - 1000 }))
  await click('Break down goal')
  await page.getByText('Use Gemini Nano for this request?').waitFor()
  await click('Use Gemini Nano')
  await page.getByText(nanoStep, { exact: true }).waitFor()
  assert.equal(requests.length, 2)
  assert.equal(requests[1].headers['x-goog-api-key'], fakeKey)
})

test('a failed replacement check keeps the working Gemini key and offers Nano without starting it', async t => {
  const {page, click, saveKey} = await openPlanner(t)
  await saveKey()
  await click('Change provider')
  await page.route('https://generativelanguage.googleapis.com/**', route =>
    route.fulfill({status:403, json:{error:{message:'test'}}}))
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Gemini API key', {exact:true}).fill('bad-replacement')
  await dialog.getByRole('alert').getByText(/Google rejected/).waitFor()
  assert.doesNotMatch(await dialog.getByRole('alert').innerText(), /in Settings/i)
  assert.ok(await dialog.getByRole('button', {name:'Save key'}).isDisabled())
  assert.ok(await dialog.getByRole('button', {name:'Use Gemini Nano'}).isVisible())
  assert.equal(await page.evaluate(() => window.nanoStarts), 0)
  assert.deepEqual(await page.evaluate(() => chrome.storage.session.get('geminiKey')), {geminiKey:fakeKey})
})

test('Nano setup reports download status, waits for permission and requires a usable sample plan', async t => {
  const {page, click} = await openPlanner(t)
  await page.evaluate(() => {
    window.LanguageModel.availability = async () => 'downloadable'
    window.LanguageModel.create = async () => {
      window.nanoStarts++
      window.LanguageModel.availability = async () => 'available'
      return {prompt:async () => 'OK', destroy() {}}
    }
  })
  await click('Change provider')
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('radio', {name:'Gemini Nano'}).check()
  await dialog.getByText(/Nano needs a download/).waitFor()
  await dialog.getByText('Manage Gemini Nano', {exact:true}).click()
  await dialog.getByText(/On-device AI/).waitFor()
  assert.equal(await page.evaluate(() => window.nanoStarts), 0)
  await click('Download and test Gemini Nano')
  await dialog.getByRole('alert').waitFor()
  assert.equal(await page.evaluate(() => window.nanoStarts), 1)
  assert.ok(await dialog.getByRole('button', {name:'Save preference'}).isHidden())
  assert.deepEqual(await page.evaluate(() => chrome.storage.local.get('aiProvider')), {})
  await page.evaluate(sample => {
    window.LanguageModel.create = async () => ({prompt:async () => sample, destroy() {}})
  }, sample)
  await click('Try again')
  await dialog.getByText(/is downloaded/).waitFor()
  await click('Save preference')
  await dialog.waitFor({state:'hidden'})
  assert.deepEqual(await page.evaluate(() => chrome.storage.local.get('aiProvider')), {aiProvider:'nano'})
})

test('a failed plan needs explicit one-time consent before starting a Nano download', async t => {
  const {page, click, saveKey, requests} = await openPlanner(t, 503)
  await saveKey()
  await page.evaluate(() => { window.LanguageModel.availability = async () => 'downloadable' })
  const offer = page.getByText(/Nano needs a download/)
  await click('Break down goal')
  await offer.waitFor()
  await click('Cancel')
  await click('Suggest next step')
  await offer.waitFor()
  assert.ok(await page.getByRole('button', {name:/template/i}).isHidden())
  await click('Cancel')
  assert.ok(await page.getByRole('button', {name:'Add suggestion'}).isHidden())
  await click('Break down goal')
  await offer.waitFor()
  assert.equal(await page.evaluate(() => window.nanoStarts), 0)
  await click('Download and use Gemini Nano')
  await page.getByText(nanoStep, {exact:true}).waitFor()
  assert.equal(await page.evaluate(() => window.nanoStarts), 1)
  assert.equal(requests.length, 3)
  assert.deepEqual(await page.evaluate(() => chrome.storage.local.get('aiProvider')), {aiProvider:'api'})
})

test('canceling a Nano setup download leaves the provider unchanged and drops late progress', async t => {
  const {page, click} = await openPlanner(t)
  await page.evaluate(() => {
    window.LanguageModel.availability = async () => 'downloadable'
    window.LanguageModel.create = ({signal, monitor}) => {
      const events = new EventTarget()
      monitor(events)
      events.dispatchEvent(new ProgressEvent('downloadprogress', {loaded:0.5}))
      return new Promise((resolve, reject) => signal.addEventListener('abort', () => {
        window.aborted = true
        events.dispatchEvent(new ProgressEvent('downloadprogress', {loaded:1}))
        reject(signal.reason)
      }))
    }
  })
  await click('Use Gemini Nano')
  await click('Download and test Gemini Nano')
  await page.getByText(/Downloading Gemini Nano/).waitFor()
  await click('Cancel')
  await page.getByText(/Nano needs a download/).waitFor()
  assert.ok(await page.evaluate(() => window.aborted))
  assert.deepEqual(await page.evaluate(() => chrome.storage.local.get('aiProvider')), {})
  await click('Back to Gemini API')
  await page.getByLabel('Gemini API key', {exact:true}).waitFor()
})

test('a short typing pause does not check a partial Gemini key', async t => {
  const {page, checks, saveKey} = await openPlanner(t)
  const input = page.getByLabel('Gemini API key', {exact:true})
  await input.fill('partial')
  await page.waitForTimeout(1_000)
  assert.equal(checks.length, 0)
  assert.ok(await page.getByText('Checking Gemini API…').isHidden())
  await saveKey()
})

test('an old template preference requires setup even with a saved key', async t => {
  const {page, click, checks, requests} = await openPlanner(t)
  await click('Close planner')
  await page.evaluate(async key => {
    await chrome.storage.session.set({geminiKey:key})
    await chrome.storage.local.set({aiProvider:'template'})
  }, fakeKey)
  await click('Plan with AI')
  await page.getByText('Choose a provider', {exact:true}).waitFor()
  assert.ok(await page.getByRole('button', {name:'Break down goal'}).isHidden())
  await click('Change provider')
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('radio', {name:'Gemini API'}).waitFor()
  assert.equal(await dialog.getByRole('radio').count(), 3)
  assert.ok(await dialog.getByText(/template/i).isHidden())
  assert.equal(checks.length + requests.length, 0)
})
