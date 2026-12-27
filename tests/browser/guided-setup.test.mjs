import assert from 'node:assert/strict'
import test from 'node:test'
import {launchExtension} from './extension.mjs'
import {usePortrait} from './portrait.mjs'
import {calibrateMainScreen} from './calibrate.mjs'

async function preview(t) {
  const {context, open, errors} = await launchExtension(t, {
    args:['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--mute-audio'],
    timeout:15_000,
  })
  await context.route(/^https?:\/\//, route => {
    errors.push('Unexpected external request during camera setup')
    return route.abort()
  })
  const page = await open('workspace.html')
  await usePortrait(page, true)
  await page.evaluate(() => {
    if (window.speechSynthesis) window.speechSynthesis.getVoices = () => []
    const camera = navigator.mediaDevices.getUserMedia
    window.cameraRequests = 0
    navigator.mediaDevices.getUserMedia = options => {
      window.cameraRequests++
      return camera(options)
    }
  })
  const button = name => page.getByRole('button', {name, exact:true})
  const dialog = page.getByRole('dialog', {name:'Webcam calibration'})
  const video = page.locator('.camera-preview video')
  await button('Start preview').click()
  await page.getByText('Facing screen', {exact:true}).waitFor()
  const track = await video.evaluateHandle(element => element.srcObject.getVideoTracks()[0])
  const sameCamera = async () => {
    assert.equal(await page.evaluate(() => window.cameraRequests), 1)
    assert.ok(await video.evaluate((element, original) =>
      original.readyState === 'live' && element.srcObject.getVideoTracks()[0] === original, track))
  }
  return {page, button, dialog, track, sameCamera}
}

test('canceling guided setup keeps the existing calibration and starting focus elsewhere stops the guide', async t => {
  const {page, button, dialog, track, sameCamera} = await preview(t)
  await calibrateMainScreen(page)
  const calibrated = page.getByText('Face position calibrated', {exact:true})
  await button('Recalibrate').click()
  await dialog.getByRole('button', {name:'Start calibration'}).click()
  await page.keyboard.press('Escape')
  await dialog.waitFor({state:'hidden'})
  await calibrated.waitFor()
  await button('Recalibrate').waitFor()
  await sameCamera()

  await button('Recalibrate').click()
  await dialog.getByRole('button', {name:'Start calibration'}).click()
  // A popup can start focus while the workspace modal is open. Tracking is off.
  await page.evaluate(() => chrome.runtime.sendMessage({action:'start'}))
  await dialog.waitFor({state:'hidden'})
  await page.locator('video').waitFor({state:'detached'})
  await page.locator('iframe[src$="detector.html"]').waitFor({state:'detached'})
  await page.waitForFunction(item => item.readyState === 'ended', track)
  assert.equal(await page.getByRole('switch', {name:'Camera tracking'}).getAttribute('aria-checked'), 'false')
  await button('Stop session').click()
})

test('Relaxed guides a two-screen calibration and applies it only after confirmation', {timeout:80_000}, async t => {
  const {page, button, dialog, sameCamera} = await preview(t)
  await button('Relaxed').click()
  await calibrateMainScreen(page)
  const summary = page.locator('.calibration-result')
  await summary.getByText('1 screen calibrated', {exact:true}).waitFor()
  const storage = () => page.evaluate(() => Promise.all([
    chrome.storage.local.get(null), chrome.storage.session.get(null), chrome.storage.sync.get(null),
  ]))
  const before = await storage()
  const blank = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 224
    canvas.getContext('2d').fillRect(0, 0, 224, 224)
    return window.cameraFrames.push(canvas) - 1
  })
  const follow = async (cue, pose) => {
    await dialog.getByRole('heading', {name:cue, exact:true}).waitFor()
    await page.evaluate(index => { window.pose = index }, pose)
  }
  await button('Recalibrate').click()
  await dialog.getByRole('radio', {name:'2 screens', exact:true}).check()
  await dialog.getByRole('button', {name:'Start calibration'}).click()
  await follow('Face your main screen', 0)
  await follow('Face screen 2', 2)
  await follow('Back to center', 0)
  await follow('Face the main screen again', 0)
  await follow('Turn to screen 2', 2)
  await follow('Back to center', 0)
  await follow('Move out of view', blank)
  const save = dialog.getByRole('button', {name:'Use calibration'})
  await save.waitFor()
  await page.evaluate(() => { window.pose = 0 })
  await dialog.getByText('Calibration complete', {exact:true}).waitFor()
  assert.equal(await summary.getByText('1 screen calibrated', {exact:true}).count(), 1)
  assert.deepEqual(await storage(), before)
  await save.click()
  await dialog.waitFor({state:'hidden'})
  await summary.getByText('2 screens calibrated', {exact:true}).waitFor()
  const [local, session, sync] = await storage()
  const key = 'cameraCalibration:portrait'
  assert.ok(local[key])
  assert.notDeepEqual(local[key], before[0][key])
  assert.deepEqual(local, {...before[0], [key]:local[key]})
  assert.deepEqual([session, sync], before.slice(1))
  await sameCamera()
  await button('Stop preview').click()
  await page.locator('iframe[src$="detector.html"]').waitFor({state:'detached'})
})
