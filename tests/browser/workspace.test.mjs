import assert from 'node:assert/strict'
import test from 'node:test'
import {allowedPresets} from '../../src/sites/rules.ts'
import {launchExtension} from './extension.mjs'

test('site reminders start off and only pause on sites the user selects', async t => {
  const {open} = await launchExtension(t)
  const page = await open('workspace.html')
  const reminders = page.getByRole('switch', {name:'Site reminders'})
  const blocked = page.getByRole('textbox', {name:'Pause on', exact:true})
  const button = name => page.getByRole('button', {name, exact:true})
  assert.equal(await reminders.getAttribute('aria-checked'), 'false')
  await reminders.click()
  await page.locator('.guard details[open]').waitFor()
  assert.equal(await blocked.inputValue(), '')
  assert.equal(await page.getByRole('textbox', {name:'Always allow'}).inputValue(), '')
  assert.equal(await page.getByRole('checkbox', {name:/Remind me when/}).isChecked(), false)
  for (const name of ['Social media', 'Streaming', 'Gaming', 'Entertainment', 'Google Workspace', 'Microsoft 365']) {
    assert.equal(await button(name).getAttribute('aria-pressed'), 'false')
  }
  await button('Streaming').click()
  await button('Save sites').click()
  await page.locator('.guard details:not([open])').waitFor()
  await page.reload()
  await page.getByText('Manage sites').click()
  await page.getByRole('button', {name:'Streaming', pressed:true}).waitFor()
  assert.equal(await reminders.getAttribute('aria-checked'), 'true')
  assert.match(await blocked.inputValue(), /youtube\.com/)
  assert.doesNotMatch(await blocked.inputValue(), /tiktok\.com/)
  await button('Streaming').click()
  await button('Save sites').click()
  await page.locator('.guard details:not([open])').waitFor()
  const saved = await page.evaluate(async () => (await chrome.storage.local.get('rules')).rules)
  assert.equal(saved.blocked, '')
  assert.equal(saved.allowed, '')
})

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
  await click('Webcam tracking')
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'webcam')
  assert.equal(await page.getByRole('switch', {name:'Camera tracking'}).getAttribute('aria-checked'), 'true')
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
  await click('Remove all defaults')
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
  await click('Remove all defaults')
  assert.equal(await blocked.inputValue(), 'my.example')
})

test('upgrading clears the old suite defaults and keeps explicit opt-ins after reload', async t => {
  const {worker, open} = await launchExtension(t)
  const previous = ['github.com', 'notion.so', ...allowedPresets.flatMap(group => group.domains)].join(', ')
  await worker.evaluate(allowed => chrome.storage.local.set({rules:{
    enabled:true, blocked:'my.example', allowed, allowListVersion:1, checkGoals:true,
  }}), previous)
  const page = await open('workspace.html')
  const button = name => page.getByRole('button', {name, exact:true})
  const allowed = page.getByRole('textbox', {name:'Always allow'})
  await page.getByRole('switch', {name:'Site reminders', checked:true}).waitFor()
  await page.getByText('Manage sites').click()
  assert.equal(await allowed.inputValue(), '')
  await allowed.fill('github.com, notion.so')
  for (const name of ['Google Workspace', 'Microsoft 365']) {
    assert.equal(await button(name).getAttribute('aria-pressed'), 'false')
    await button(name).click()
  }
  assert.equal(await allowed.inputValue(), previous)
  await button('Save sites').click()
  await page.locator('.guard details:not([open])').waitFor()
  await page.reload()
  await page.getByText('Manage sites').click()
  for (const name of ['Google Workspace', 'Microsoft 365']) {
    await page.getByRole('button', {name, pressed:true}).waitFor()
  }
  assert.equal(await allowed.inputValue(), previous)
  assert.equal(await page.getByRole('textbox', {name:'Pause on'}).inputValue(), 'my.example')
  assert.equal(await page.getByRole('checkbox', {name:/Remind me when/}).isChecked(), true)
  await button('Microsoft 365').click()
  assert.doesNotMatch(await allowed.inputValue(), /sharepoint\.com/)
  assert.match(await allowed.inputValue(), /github\.com.*notion\.so.*mail\.google\.com/)
})
