import assert from 'node:assert/strict'
import test from 'node:test'
import {usePortrait} from './fixtures/portrait.mjs'
import {openCamera, calibrateMainScreen} from './fixtures/camera.mjs'

async function preview(t) {
  const {page, button, video} = await openCamera(t, {sound:true})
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
  const dialog = page.getByRole('dialog', {name:'Webcam Calibration'})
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
  await follow('Face Your Main Screen', 0)
  await follow('Face Screen 2', 2)
  await follow('Back to Center', 0)
  await follow('Face the Main Screen Again', 0)
  await follow('Turn to Screen 2', 2)
  await follow('Back to Center', 0)
  await follow('Move Out of View', blank)
  const save = dialog.getByRole('button', {name:'Use calibration'})
  await save.waitFor()
  await page.evaluate(() => { window.pose = 0 })
  await dialog.getByText('Calibration Complete', {exact:true}).waitFor()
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
