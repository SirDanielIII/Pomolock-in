import assert from 'node:assert/strict'
import test from 'node:test'
import {launchExtension} from './fixtures/extension.mjs'

test('the speaker stays centered while pressing and toggling sound in either view', async t => {
  const {open} = await launchExtension(t, {reducedMotion:'reduce'})
  for (const [file, width] of [['index.html', 376], ['workspace.html', 1280]]) {
    const page = await open(file, page => page.setViewportSize({width, height:600}))
    const sound = page.locator('.sound')
    await sound.waitFor()
    await page.evaluate(() => document.fonts.ready)
    const bounds = await sound.boundingBox()
    for (const label of ['Unmute sounds', 'Mute sounds']) {
      await sound.hover()
      await page.mouse.down()
      assert.deepEqual(await sound.boundingBox(), bounds)
      await page.mouse.up()
      await page.getByRole('button', {name:label, exact:true}).waitFor()
      assert.deepEqual(await sound.boundingBox(), bounds)
      // Check the visible drawing as well as its fixed-size SVG viewport.
      const offset = await sound.locator('svg').evaluate(icon => {
        const box = icon.getBBox()
        const middle = new DOMPoint(box.x + box.width / 2, box.y + box.height / 2).matrixTransform(icon.getScreenCTM())
        const button = icon.parentElement.getBoundingClientRect()
        return middle.x - (button.x + button.width / 2)
      })
      assert.ok(Math.abs(offset) < .01, label + ' shifted by ' + offset + 'px')
    }
  }
})

test('webcam and site panels share state colors and renew the highlight before a half-second fade', async t => {
  const {open} = await launchExtension(t, {reducedMotion:'no-preference'})
  const page = await open('workspace.html')
  const panels = [page.locator('#webcam'), page.locator('.guard')]
  const iconColor = panel => panel.locator('h2 svg').evaluate(el => getComputedStyle(el).color)
  const switchColor = panel => panel.getByRole('switch').evaluate(el => getComputedStyle(el).backgroundColor)
  const border = panel => panel.evaluate(el => getComputedStyle(el).borderTopColor)
  const offBorder = await border(panels[1])
  const off = await iconColor(panels[0])
  for (const panel of panels) {
    assert.equal(await border(panel), offBorder)
    assert.equal(await iconColor(panel), off)
    assert.equal(await switchColor(panel), off)
  }
  await page.getByRole('button', {name:'Webcam tracking'}).click()
  await page.getByRole('switch', {name:'Site Reminders'}).click()
  const on = await iconColor(panels[0])
  assert.notEqual(on, off)
  async function checkHighlights(color) {
    await page.waitForTimeout(1100)
    for (const panel of panels) {
      assert.equal(await iconColor(panel), color)
      assert.equal(await switchColor(panel), color)
      assert.equal(await panel.evaluate(el => getComputedStyle(el).outlineColor), color)
    }
  }
  await checkHighlights(on)
  const onBorder = await border(panels[0])
  assert.equal(await border(panels[1]), onBorder)
  assert.notEqual(onBorder, offBorder)
  assert.notEqual(onBorder, await border(page.locator('.goals')))
  for (const panel of panels) await panel.getByRole('switch').click()
  // Past the initial two seconds, the renewed highlights should still be solid.
  await checkHighlights(off)
  for (const panel of panels) {
    await page.waitForFunction(el => getComputedStyle(el).outlineColor === 'rgba(0, 0, 0, 0)',
      await panel.elementHandle(), {timeout:5000})
    assert.equal(await border(panel), offBorder)
    assert.equal(await panel.evaluate(el => getComputedStyle(el).transitionDuration), '0.5s')
  }
})

test('dark by default, with a shared theme across the popup, workspace and settings', async t => {
  const {open} = await launchExtension(t, {colorScheme:'light', timeout:10_000})
  const popup = await open('index.html', page => page.setViewportSize({width:376, height:600}))
  const workspace = await open('workspace.html')
  const button = (page, name) => page.getByRole('button', {name, exact:true})
  const scheme = locator => locator.evaluate(el => getComputedStyle(el).colorScheme)
  const checkTheme = async theme => {
    for (const page of [popup, workspace]) {
      await page.locator(`html[data-theme="${theme}"]`).waitFor()
      assert.equal(await scheme(page.getByRole('timer')), theme)
    }
  }

  await checkTheme('dark')
  await button(workspace, 'Settings').click()
  const field = workspace.getByLabel('Focus (min)')
  assert.equal(await scheme(field), 'dark')
  await button(popup, 'Switch to light mode').click()
  await checkTheme('light')
  assert.equal(await scheme(field), 'light')
  await button(workspace, 'Close settings').click()

  // Record the first theme rendered, before any later storage updates.
  await popup.addInitScript(() => {
    const observer = new MutationObserver(() => {
      if (!document.querySelector('.topbar')) return
      window.initialTheme = document.documentElement.dataset.theme
      observer.disconnect()
    })
    observer.observe(document, {childList:true, subtree:true})
  })
  await popup.reload()
  await checkTheme('light')
  assert.equal(await popup.evaluate(() => window.initialTheme), 'light')
  await button(workspace, 'Switch to dark mode').press('Enter')
  await checkTheme('dark')
  assert.deepEqual(await popup.evaluate(() => chrome.storage.local.get('theme')), {theme:'dark'})
})
