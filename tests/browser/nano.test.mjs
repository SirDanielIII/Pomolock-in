import assert from 'node:assert/strict'
import test from 'node:test'
import {openPlanner, assertGraySpinner, nanoStep, sample} from './fixtures/planner.mjs'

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
  const gaps = await dialog.locator('.ai-notes li:visible').evaluateAll(rows => {
    const boxes = rows.map(row => row.getBoundingClientRect())
    return boxes.slice(1).map((box, index) => box.top - boxes[index].bottom)
  })
  assert.deepEqual(gaps, [11, 11, 11])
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
  await page.getByRole('status').getByText('Generating Next Step…').waitFor()
  await page.evaluate(step => window.prompts[1](step), nanoStep)
  await page.getByText(nanoStep, {exact: true}).waitFor()
  assert.equal(await page.getByText('Discard this old result').count(), 0)
  assert.equal(requests.length, 0)
})

test('Nano setup reports download status, waits for permission and requires a usable sample plan', async t => {
  const {page, click} = await openPlanner(t)
  await page.evaluate(() => {
    window.LanguageModel.availability = async () => 'downloadable'
    window.LanguageModel.create = async () => {
      window.nanoStarts++
      window.LanguageModel.availability = async () => 'available'
      return {prompt:async () => 'Write a poem about spring.\nDebug Python code.', destroy() {}}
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
  await dialog.getByRole('alert').filter({hasText:'without two distinct steps'}).waitFor()
  assert.equal(await page.evaluate(() => window.nanoStarts), 1)
  assert.ok(await dialog.getByRole('button', {name:'Save preference'}).isHidden())
  assert.deepEqual(await page.evaluate(() => chrome.storage.local.get('aiProvider')), {})
  await page.evaluate(() => {
    window.LanguageModel.create = async () => { throw new Error('Session unavailable') }
  })
  await click('Try again')
  await dialog.getByRole('alert').filter({hasText:'get a response from Nano'}).waitFor()
  assert.ok(await dialog.getByRole('button', {name:'Save preference'}).isHidden())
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
  await page.getByLabel('Gemini API Key', {exact:true}).waitFor()
})
