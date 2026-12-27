import assert from 'node:assert/strict'
import test from 'node:test'
import {openPlanner, nanoStep, sample} from '../fixtures/planner.mjs'

test('a cancelled Nano prompt cannot clear a newer generation or show stale suggestions', async t => {
    const {page, click, requests} = await openPlanner(t)
    await click('Use Gemini Nano')
    await click('Save preference')
    await page.evaluate(() => {
        window.prompts = []
        // Simulate a local model that finishes after the user cancels.
        window.LanguageModel.create = async () => ({
            prompt: () => new Promise(resolve => window.prompts.push(resolve)),
            destroy() {
            },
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
            return {
                prompt: async () => 'Write a poem about spring.\nDebug Python code.', destroy() {
                }
            }
        }
    })
    await click('Change provider')
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('radio', {name: 'Gemini Nano'}).check()
    await dialog.getByText(/Nano needs a download/).waitFor()
    assert.equal(await page.evaluate(() => window.nanoStarts), 0)
    await click('Download and test Gemini Nano')
    await dialog.getByRole('alert').filter({hasText: 'without two distinct steps'}).waitFor()
    assert.equal(await page.evaluate(() => window.nanoStarts), 1)
    assert.ok(await dialog.getByRole('button', {name: 'Save preference'}).isHidden())
    assert.deepEqual(await page.evaluate(() => chrome.storage.local.get('aiProvider')), {})
    await page.evaluate(sample => {
        window.LanguageModel.create = async () => ({
            prompt: async () => sample, destroy() {
            }
        })
    }, sample)
    await click('Try again')
    await dialog.getByText(/is downloaded/).waitFor()
    await click('Save preference')
    await dialog.waitFor({state: 'hidden'})
    assert.deepEqual(await page.evaluate(() => chrome.storage.local.get('aiProvider')), {aiProvider: 'nano'})
})

test('canceling a Nano setup download leaves the provider unchanged and drops late progress', async t => {
    const {page, click} = await openPlanner(t)
    await page.evaluate(() => {
        window.LanguageModel.availability = async () => 'downloadable'
        window.LanguageModel.create = ({signal, monitor}) => {
            const events = new EventTarget()
            monitor(events)
            events.dispatchEvent(new ProgressEvent('downloadprogress', {loaded: 0.5}))
            return new Promise((resolve, reject) => signal.addEventListener('abort', () => {
                window.aborted = true
                events.dispatchEvent(new ProgressEvent('downloadprogress', {loaded: 1}))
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
    await page.getByLabel('Gemini API Key', {exact: true}).waitFor()
})
