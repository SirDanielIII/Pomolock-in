import assert from 'node:assert/strict'
import test from 'node:test'
import {openCamera} from './fixtures/camera.mjs'

test('an explicit preview keeps its stream through focus, pause, break and completion', async t => {
  const {page, click, toggle, video, status} = await openCamera(t)
  await page.evaluate(() => chrome.runtime.sendMessage({action:'configure', workDuration:3, breakDuration:2, loops:1}))
  await click('Start preview')
  await status('No face detected')
  const track = await video.evaluateHandle(v => v.srcObject.getVideoTracks()[0])
  const detector = await page.locator('iframe[src$="detector.html"]').elementHandle()
  async function checkPreview() {
    assert.ok(await video.isVisible())
    assert.ok(await video.evaluate((v, original) =>
      original.readyState === 'live' && v.srcObject.getVideoTracks()[0] === original, track))
    assert.ok(await detector.evaluate(frame => frame.isConnected))
  }

  await toggle.click()
  await click('Start focus')
  await page.locator('.camera-stats').waitFor()
  await checkPreview()
  await click('Pause')
  await page.getByText('Focus Paused', {exact:true}).waitFor()
  await checkPreview()
  await click('Resume')
  await page.locator('.phase').filter({hasText:'Break'}).waitFor()
  await checkPreview()
  await page.getByRole('heading', {name:'Session Complete'}).waitFor()
  await checkPreview()
  await page.bringToFront()
  await click('Stop preview')
  await page.waitForFunction(item => item.readyState === 'ended', track)
  assert.equal(await toggle.getAttribute('aria-checked'), 'true')
})

test('hiding the preview keeps tracking and reminders active on the same stream', async t => {
  const {page, click, toggle, video, status} = await openCamera(t)
  await toggle.click()
  await click('Start focus')
  await status('No face detected')
  const track = await video.evaluateHandle(v => v.srcObject.getVideoTracks()[0])
  const stats = page.locator('.camera-stats')
  await stats.getByRole('button', {name:'Stop preview'}).click()
  await video.waitFor({state:'hidden'})
  assert.equal(await toggle.getAttribute('aria-checked'), 'true')

  // The synthetic feed contains no face. Shorten the delay only after hiding it.
  await page.evaluate(() => chrome.storage.local.set({cameraReminderDelays:{away:10, missing:2}}))
  await page.locator('.summary div').filter({hasText:'Away Alerts'}).getByText('1', {exact:true}).waitFor()
  assert.ok(await video.isHidden())
  await page.bringToFront()
  await stats.getByRole('button', {name:'Start preview'}).click()
  await status('No face detected')
  assert.ok(await video.evaluate((v, original) =>
    original.readyState === 'live' && v.srcObject.getVideoTracks()[0] === original, track))
  assert.doesNotMatch(await stats.innerText(), /\d+ reminders?/)
  await click('Stop session')
  await page.getByRole('button', {name:'Start focus'}).waitFor()
  assert.ok(await video.isVisible())
  await click('Stop preview')
  await page.waitForFunction(item => item.readyState === 'ended', track)
  await click('Start focus')
  await stats.getByRole('button', {name:'Start preview'}).waitFor()
  assert.ok(await video.isHidden())
  const hiddenTrack = await page.waitForFunction(() => document.querySelector('.camera-preview video')?.srcObject?.getVideoTracks()[0])
  await click('Pause')
  await page.waitForFunction(item => item.readyState === 'ended', hiddenTrack)
  await click('Resume')
  await stats.getByRole('button', {name:'Start preview'}).waitFor()
  assert.ok(await video.isHidden())
})
