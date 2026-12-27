import assert from 'node:assert/strict'
import test from 'node:test'
import {launchExtension} from './fixtures/extension.mjs'

test('settings navigation stays put across tabs, provider changes and scrolling', async t => {
  const {open} = await launchExtension(t)
  for (const [file, width, height] of [['index.html', 376, 440], ['workspace.html', 1280, 800]]) {
    const page = await open(file, page => page.setViewportSize({width, height}))
    const click = name => page.getByRole('button', {name, exact:true}).click()
    await click('Settings')
    await page.evaluate(() => document.fonts.ready)
    const tabs = page.locator('.settings-pages')
    const initial = await tabs.boundingBox()
    await click('AI Planning')
    await page.getByRole('button', {name:'Save key'}).scrollIntoViewIfNeeded()
    assert.deepEqual(await tabs.boundingBox(), initial)
    await page.getByLabel('OpenAI-Compatible').check()
    await page.locator('.endpoint').waitFor()
    assert.deepEqual(await tabs.boundingBox(), initial)
    for (const name of ['Reminders', 'Timer']) {
      await click(name)
      assert.deepEqual(await tabs.boundingBox(), initial)
      assert.equal(await page.locator('.settings-content').evaluate(el => el.scrollTop), 0)
    }
  }
})
