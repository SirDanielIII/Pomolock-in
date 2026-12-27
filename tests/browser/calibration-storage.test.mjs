import assert from 'node:assert/strict'
import test from 'node:test'
import {calibrateMainScreen} from './fixtures/camera.mjs'
import {launchExtension} from './fixtures/extension.mjs'
import {usePortrait} from './fixtures/portrait.mjs'

async function workspace(browser) {
  return browser.open('workspace.html', page => page.addInitScript(() => {
    navigator.mediaDevices.enumerateDevices = async () => [
      {kind:'videoinput', deviceId:'portrait', label:'Portrait camera'},
    ]
    window.cameraRequests = 0
    navigator.mediaDevices.getUserMedia = async () => {
      window.cameraRequests++
      throw new Error('Unexpected camera request while restoring calibration')
    }
  }))
}

// This resting position is outside Balanced's default center but inside
// the calibration area. The live label reveals which reference is in use.
async function installOffsetCamera(page) {
  await usePortrait(page, true)
  await page.evaluate(() => {
    const front = window.cameraFrames[0]
    const canvas = document.createElement('canvas')
    canvas.width = front.width
    canvas.height = front.height
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = 'gray'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(front, Math.round(canvas.width * .2), 0)
    window.pose = window.cameraFrames.push(canvas) - 1
  })
}

test('calibration survives reload, cancellation and browser restart until reset', {timeout:75_000}, async t => {
  const browser = await launchExtension(t, {
    persistent:true, timeout:15_000,
    args:['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--mute-audio'],
  })
  let page = await workspace(browser)
  const button = name => page.getByRole('button', {name, exact:true})
  const status = text => page.locator('.camera-status').getByText(text, {exact:true}).waitFor()
  async function restored() {
    await button('Recalibrate').waitFor()
    await page.getByText('Face position calibrated', {exact:true}).waitFor()
    assert.equal(await page.evaluate(() => window.cameraRequests), 0)
    assert.equal(await page.locator('video').count(), 0)
    assert.equal(await page.getByRole('switch', {name:'Camera tracking'}).getAttribute('aria-checked'), 'false')
  }

  await installOffsetCamera(page)
  await calibrateMainScreen(page)
  await page.reload()
  await restored()

  // Collect a different reference, then cancel at the last moment.
  await usePortrait(page, true)
  await button('Recalibrate').click()
  const dialog = page.getByRole('dialog', {name:'Webcam calibration'})
  await dialog.getByRole('button', {name:'Start calibration'}).click()
  await dialog.getByRole('button', {name:'Finish early'}).click()
  await dialog.getByRole('button', {name:'Use calibration'}).waitFor()
  await dialog.getByRole('button', {name:'Cancel'}).click()
  await dialog.waitFor({state:'hidden'})

  const restarted = await browser.restart()
  page = await workspace(restarted)
  await restored()
  await installOffsetCamera(page)
  await button('Start preview').click()
  await status('Facing screen')
  await button('Reset calibration').click()
  await button('Calibrate').waitFor()
  await status('Off center')

  await button('Stop preview').click()
  await page.reload()
  await button('Calibrate').waitFor()
  await installOffsetCamera(page)
  await button('Start preview').click()
  await status('Off center')
  assert.equal(await button('Reset calibration').count(), 0)
  await page.evaluate(() => { window.pose = 0 })
  await status('Facing screen')
  await page.evaluate(() => { window.pose = 2 })
  await status('Looking sideways')
  // Preview still detects a sustained turn without sending focus reminders.
  await page.waitForTimeout(11_000)
  assert.equal(await page.locator('.camera-reminder').count(), 0)
  assert.ok(!restarted.context.pages().some(p => p.url().includes('reminder.html')))
  await button('Stop preview').click()
})

test('saved settings follow the selected camera and reset leaves other cameras alone', async t => {
  const browser = await launchExtension(t, {
    timeout:15_000, args:['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--mute-audio'],
  })
  const page = await browser.open('workspace.html', page => page.addInitScript(() => {
    navigator.mediaDevices.enumerateDevices = async () => ['internal', 'usb'].map(deviceId => ({
      kind:'videoinput', deviceId, label:deviceId,
    }))
  }))
  const camera = page.getByRole('combobox', {name:'Camera'})
  const button = name => page.getByRole('button', {name, exact:true})
  await usePortrait(page, true)
  for (const selected of ['internal','usb']) {
    await camera.selectOption(selected)
    await calibrateMainScreen(page)
    await button('Recalibrate').waitFor()
  }
  await page.reload()
  await button('Recalibrate').waitFor()
  assert.equal(await camera.inputValue(), 'usb')
  await button('Reset calibration').click()
  await page.getByText('Using default calibration').waitFor()
  await camera.selectOption('internal')
  await button('Recalibrate').waitFor()
  await camera.selectOption('usb')
  await button('Calibrate').waitFor()
  const stored = await page.evaluate(() => chrome.storage.local.get(
    ['calibratedCamera', 'cameraCalibration:usb', 'cameraCalibration:internal']))
  assert.deepEqual(Object.keys(stored), ['cameraCalibration:internal'])
  assert.equal(await page.locator('video').count(), 0)
})
