import assert from 'node:assert/strict'
import test from 'node:test'
import {launchExtension} from './extension.mjs'

test('webcam, planning and site editing can expand together, preserving the timer and custom domains', async t => {
  const {open} = await launchExtension(t, {
    args:['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  })
  const page = await open('workspace.html')
  const click = name => page.getByRole('button', {name, exact:true}).click()
  await page.evaluate(() => chrome.storage.local.set({rules:{
    enabled:false, blocked:'my.example', allowed:'music.youtube.com', checkGoals:false,
  }}))
  await page.setViewportSize({width:1160, height:700})
  await click('Go to webcam')
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'webcam')
  assert.equal(await page.locator('video').count(), 0)
  const positions = () => page.evaluate(() => ['.timer', '#webcam'].map(s => document.querySelector(s).offsetTop))
  const before = await positions()
  await click('Plan with AI')
  await page.getByLabel('Gemini API key', {exact:true}).waitFor()
  await page.getByText('Manage sites').click()
  const blocked = page.getByRole('textbox', {name:'Pause on', exact:true})
  assert.equal(await blocked.inputValue(), 'my.example')
  await click('Streaming')
  await click('Social media')
  assert.match(await blocked.inputValue(), /my\.example.*youtube\.com.*instagram\.com/)
  assert.deepEqual(await positions(),before)
  await click('Start preview')
  await page.getByText('Preview only').waitFor()
  for (const width of [360, 760, 768, 915, 1280]) {
    await page.setViewportSize({width,height:720})
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), String(width))
  }
  await click('Stop preview')
  await click('Cancel')
  await page.getByText('Manage sites').click()
  assert.equal(await blocked.inputValue(), 'my.example')
  await click('Streaming')
  await click('Save sites')
  await page.locator('.guard details:not([open])').waitFor()
  const saved = await page.evaluate(async () => (await chrome.storage.local.get('rules')).rules)
  assert.match(saved.blocked, /my\.example.*youtube\.com/)
  assert.doesNotMatch(saved.blocked, /instagram\.com/)
  assert.equal(saved.allowed, 'music.youtube.com')
  await page.getByText('Manage sites').click()
  await click('Add all defaults')
  const merged = (await blocked.inputValue()).split(', ')
  assert.equal(new Set(merged).size, merged.length)
  for (const domain of ['my.example', 'messenger.com', 'pluto.tv', 'roblox.com', 'imgur.com']) {
    assert.ok(merged.includes(domain), domain)
  }
  await click('Save sites')
  await page.locator('.guard details:not([open])').waitFor()
  await page.reload()
  await page.getByText('Manage sites').click()
  assert.equal(await blocked.inputValue(), merged.join(', '))
  assert.equal(await page.getByRole('textbox', {name:'Always allow'}).inputValue(), 'music.youtube.com')
})

test('upgrading the old default enables both suite presets and keeps them editable', async t => {
  const {worker, open} = await launchExtension(t)
  await worker.evaluate(() => chrome.storage.local.set({rules:{
    enabled:true, blocked:'my.example', allowed:'github.com, docs.google.com, notion.so', checkGoals:true,
  }}))
  const page = await open('workspace.html')
  const button = name => page.getByRole('button', {name, exact:true})
  const allowed = page.getByRole('textbox', {name:'Always allow'})
  await page.getByText('Manage sites').click()
  for (const name of ['Google Workspace', 'Microsoft 365']) {
    assert.equal(await button(name).getAttribute('aria-pressed'), 'true')
  }
  assert.match(await allowed.inputValue(), /mail\.google\.com/)
  assert.match(await allowed.inputValue(), /sharepoint\.com/)
  await button('Microsoft 365').click()
  await button('Save sites').click()
  await page.locator('.guard details:not([open])').waitFor()
  await page.reload()
  await page.getByText('Manage sites').click()
  await page.getByRole('button', {name:'Microsoft 365', pressed:false}).waitFor()
  assert.doesNotMatch(await allowed.inputValue(), /sharepoint\.com/)
  assert.match(await allowed.inputValue(), /github\.com.*notion\.so.*mail\.google\.com/)
  assert.equal(await page.getByRole('textbox', {name:'Pause on'}).inputValue(), 'my.example')
})
