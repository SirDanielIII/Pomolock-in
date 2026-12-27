import assert from 'node:assert/strict'
import test from 'node:test'
import {allowedPresets} from '../../src/sites/presets.ts'
import {launchExtension} from './fixtures/extension.mjs'

test('sensitivity hints fit on one line as the webcam panel changes width', async t => {
  const {open} = await launchExtension(t)
  const page = await open('workspace.html')
  const hint = page.locator('#sensitivity-info')
  for (const mode of ['Relaxed', 'Balanced', 'Strict']) {
    await page.getByRole('button', {name:mode, exact:true}).click()
    await page.evaluate(() => document.fonts.ready)
    for (const width of [360, 761, 1023, 1024, 1280, 1440]) {
      await page.setViewportSize({width, height:800})
      assert.ok(await hint.evaluate(el => {
        const style = getComputedStyle(el)
        return parseFloat(style.fontSize) >= 12 && el.scrollWidth <= el.clientWidth &&
          el.offsetHeight <= Math.ceil(parseFloat(style.lineHeight))
      }), mode + ' at ' + width)
    }
  }
})

test('reload resumes only the current workspace and a long list keeps all columns in place', async t => {
  const {open} = await launchExtension(t)
  const page = await open('workspace.html')
  const click = name => page.getByRole('button', {name, exact:true}).click()
  await page.setViewportSize({width:1280, height:810})
  await page.getByText('Start with One Small Goal').waitFor()
  const columns = () => page.evaluate(() => ['.goals','#webcam','.guard']
    .map(selector => document.querySelector(selector).getBoundingClientRect().left))
  const before = await columns()
  await page.evaluate(() => chrome.storage.local.set({
    goals:Array.from({length:30}, (_, i) => ({id:String(i), text:'Exercise ' + i, completed:false})),
  }))
  await page.getByText('0/30').waitFor()
  assert.deepEqual(await columns(), before)
  assert.ok(await page.locator('.goals-list').evaluate(el => el.scrollHeight > el.clientHeight))
  await page.getByLabel('New goal').fill('Project outline')
  await click('Plan with AI')
  await page.getByText('Manage Sites').click()
  await click('Settings')
  await page.getByLabel('Focus (min)').fill('7.5')
  await page.reload()
  assert.equal(await page.getByLabel('Focus (min)').inputValue(), '7.5')
  await click('Close settings')
  await page.getByLabel('Always Allow').waitFor()
  await page.getByRole('button', {name:'Close planner'}).waitFor()
  assert.equal(await page.getByLabel('New goal').inputValue(), 'Project outline')
  const other = await open('workspace.html')
  await other.getByText('0/30').waitFor()
  assert.equal(await other.getByLabel('New goal').inputValue(), '')
  assert.equal(await other.locator('dialog, details[open], .goal-plan').count(), 0)
})

test('site reminders start off and save presets and typed changes automatically', async t => {
  const {open} = await launchExtension(t)
  const page = await open('workspace.html')
  const reminders = page.getByRole('switch', {name:'Site Reminders'})
  const blocked = page.getByRole('textbox', {name:'Close Tabs For', exact:true})
  const allowed = page.getByRole('textbox', {name:'Always Allow'})
  const checkGoals = page.getByRole('checkbox', {name:/Remind me when/})
  const button = name => page.getByRole('button', {name, exact:true})
  assert.equal(await reminders.getAttribute('aria-checked'), 'false')
  await reminders.click()
  await page.locator('.guard details[open]').waitFor()
  assert.equal(await blocked.inputValue(), '')
  assert.equal(await allowed.inputValue(), '')
  assert.equal(await checkGoals.isChecked(), false)
  assert.equal(await page.locator('.guard').getByRole('button', {name:/Save|Cancel/}).count(), 0)
  for (const field of [blocked, allowed]) assert.equal(await field.getAttribute('rows'), '5')
  for (const name of ['Social media', 'Streaming', 'Gaming', 'Entertainment', 'Google Workspace', 'Microsoft 365']) {
    assert.equal(await button(name).getAttribute('aria-pressed'), 'false')
  }
  await button('Streaming').click()
  assert.ok(await blocked.isVisible())
  await page.reload()
  await blocked.waitFor()
  await page.getByRole('button', {name:'Streaming', pressed:true}).waitFor()
  assert.equal(await reminders.getAttribute('aria-checked'), 'true')
  assert.match(await blocked.inputValue(), /youtube\.com/)
  assert.doesNotMatch(await blocked.inputValue(), /tiktok\.com/)
  await button('Streaming').click()
  assert.equal(await blocked.inputValue(), '')
  await blocked.pressSequentially('news.example, video.example')
  await allowed.fill('work.news.example')
  await checkGoals.check()
  await page.reload()
  await blocked.waitFor()
  assert.equal(await blocked.inputValue(), 'news.example, video.example')
  assert.equal(await allowed.inputValue(), 'work.news.example')
  assert.equal(await checkGoals.isChecked(), true)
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
  await page.getByLabel('Gemini API Key', {exact:true}).waitFor()
  await page.getByText('Manage Sites').click()
  const blocked = page.getByRole('textbox', {name:'Close Tabs For', exact:true})
  assert.equal(await blocked.inputValue(), 'my.example')
  await click('Streaming')
  await click('Social media')
  assert.match(await blocked.inputValue(), /my\.example.*youtube\.com.*instagram\.com/)
  assert.deepEqual(await positions(),before)
  await click('Start preview')
  await page.locator('.camera-status').getByText('No face detected', {exact:true}).waitFor()
  for (const width of [360, 760, 761, 915, 1023, 1024, 1280]) {
    await page.setViewportSize({width,height:720})
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), String(width))
    const [goals, camera, sites] = await page.evaluate(() => ['.goals','#webcam','.guard']
      .map(selector => document.querySelector(selector).getBoundingClientRect().toJSON()))
    if (width <= 760) {
      assert.ok(camera.bottom <= goals.top && goals.bottom <= sites.top)
    } else {
      assert.ok(goals.right <= camera.left && camera.width > goals.width)
      assert.equal(goals.top, camera.top)
      if (width <= 1023) assert.ok(goals.bottom <= sites.top && sites.right <= camera.left)
      else {
        assert.ok(camera.right <= sites.left)
        assert.ok(Math.abs(camera.left + camera.width / 2 - width / 2) < 1)
      }
    }
  }
  await click('Stop preview')
  await click('Remove all defaults')
  assert.equal(await blocked.inputValue(), 'my.example')
  await click('Streaming')
  await page.getByText('Manage Sites').click()
  const saved = await page.evaluate(async () => (await chrome.storage.local.get('rules')).rules)
  assert.match(saved.blocked, /my\.example.*youtube\.com/)
  assert.doesNotMatch(saved.blocked, /instagram\.com/)
  assert.equal(saved.allowed, 'music.youtube.com')
  await page.getByText('Manage Sites').click()
  await click('Add all defaults')
  const merged = (await blocked.inputValue()).split(', ')
  assert.equal(new Set(merged).size, merged.length)
  for (const domain of ['my.example', 'messenger.com', 'pluto.tv', 'roblox.com', 'imgur.com']) {
    assert.ok(merged.includes(domain), domain)
  }
  await page.reload()
  await blocked.waitFor()
  assert.equal(await blocked.inputValue(), merged.join(', '))
  assert.equal(await page.getByRole('textbox', {name:'Always Allow'}).inputValue(), 'music.youtube.com')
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
  const allowed = page.getByRole('textbox', {name:'Always Allow'})
  await page.getByRole('switch', {name:'Site Reminders', checked:true}).waitFor()
  await page.getByText('Manage Sites').click()
  assert.equal(await allowed.inputValue(), '')
  await allowed.fill('github.com, notion.so')
  for (const name of ['Google Workspace', 'Microsoft 365']) {
    assert.equal(await button(name).getAttribute('aria-pressed'), 'false')
    await button(name).click()
  }
  assert.equal(await allowed.inputValue(), previous)
  await page.reload()
  await allowed.waitFor()
  for (const name of ['Google Workspace', 'Microsoft 365']) {
    await page.getByRole('button', {name, pressed:true}).waitFor()
  }
  assert.equal(await allowed.inputValue(), previous)
  assert.equal(await page.getByRole('textbox', {name:'Close Tabs For'}).inputValue(), 'my.example')
  assert.equal(await page.getByRole('checkbox', {name:/Remind me when/}).isChecked(), true)
  await button('Microsoft 365').click()
  assert.doesNotMatch(await allowed.inputValue(), /sharepoint\.com/)
  assert.match(await allowed.inputValue(), /github\.com.*notion\.so.*mail\.google\.com/)
})
