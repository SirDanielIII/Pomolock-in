import assert from 'node:assert/strict'
import test from 'node:test'
import {openCamera, calibrateMainScreen, startCalibration} from './fixtures/camera.mjs'
import {waitForExtension} from './fixtures/extension.mjs'
import {usePortrait} from './fixtures/portrait.mjs'

async function openWorkspace(t, options) {
  const camera = await openCamera(t, options)
  const {page} = camera
  const noFace = page.locator('.camera-status').getByText('No face detected', {exact:true})
  async function setMissingDelay(seconds) {
    await camera.click('Settings')
    await camera.click('Reminders')
    const input = page.getByRole('spinbutton', {name:/No Face Detected/})
    await input.fill(String(seconds))
    await input.blur()
    await camera.click('Close settings')
  }
  return {...camera, noFace, setMissingDelay}
}

// Use Chromium's fake feed for both inputs while simulating hotplug and camera labels.
function simulateCameras() {
  const media = navigator.mediaDevices
  const capture = media.getUserMedia.bind(media)
  window.requests = []
  window.tracks = []
  window.devices = [
    {kind: 'audioinput', deviceId: 'mic', label: 'Microphone'},
    {kind: 'videoinput', deviceId: 'internal', label: ''},
  ]
  media.enumerateDevices = async () => window.devices
  media.getUserMedia = async ({video, audio}) => {
    window.requests.push(video.deviceId?.exact)
    window.devices[1].label = 'Built-in camera'
    const stream = await capture({video: true, audio})
    window.tracks.push(stream.getVideoTracks()[0])
    return stream
  }
}

test('webcam preview is opt-in, survives focus and releases each camera on switch or stop', async t => {
  const {page, button, toggle, video, noFace} = await openWorkspace(t, {setupDevices:simulateCameras})
  const shortcut = button('Webcam tracking')
  async function checkShortcut(status, enabled = status === 'Tracking ready for focus' || status === 'Tracking on') {
    const icon = enabled ? '.lucide-video' : '.lucide-video-off'
    const color = el => getComputedStyle(el).color
    const toolbarColor = await shortcut.locator(icon).evaluate(color)
    assert.equal(await page.locator('#camera-heading').locator(icon).evaluate(color), toolbarColor)
    assert.equal(await shortcut.getAttribute('aria-description'), status)
    assert.equal(await shortcut.getAttribute('aria-pressed'), String(enabled))
    assert.equal(await toggle.getAttribute('aria-checked'), String(enabled))
    const [red, green] = toolbarColor.match(/\d+/g).map(Number)
    assert.ok(enabled ? green > red : red > green)
  }
  await page.getByRole('heading', {name: 'Webcam'}).waitFor()
  await checkShortcut('Webcam off')
  const tip = page.getByText(/reading near the edges of your screen/)
  assert.equal(await tip.count(), 0)
  await toggle.click()
  await checkShortcut('Tracking ready for focus')
  await tip.waitFor()
  await button('Relaxed').click()
  await tip.waitFor({state:'hidden'})
  await button('Strict').click()
  await tip.waitFor()
  await button('Balanced').click()
  await shortcut.click()
  await checkShortcut('Webcam off')
  await shortcut.click()
  await checkShortcut('Tracking ready for focus')
  await toggle.click()
  await checkShortcut('Webcam off')
  const camera = page.getByRole('combobox', {name: 'Camera'})
  await camera.getByRole('option', {name: 'Camera 1'}).waitFor({state: 'attached'})
  assert.deepEqual(await camera.locator('option').allTextContents(), ['Default camera', 'Camera 1'])
  await page.evaluate(() => window.devices.push({kind: 'videoinput', deviceId: 'usb', label: 'Desk camera'}))
  await button('Refresh cameras').click()
  await camera.selectOption({label: 'Desk camera'})
  assert.deepEqual(await page.evaluate(() => window.requests), [])

  await button('Start preview').click()
  await noFace.waitFor()
  await checkShortcut('Preview on')
  await shortcut.click()
  await checkShortcut('Preview on', true)
  await shortcut.click()
  await checkShortcut('Preview on')
  assert.equal(await page.evaluate(() => window.tracks[0].readyState), 'live')
  assert.equal(await page.locator('iframe[src$="detector.html"]').count(), 1)
  assert.equal(await toggle.getAttribute('aria-checked'), 'false')
  assert.equal(await page.locator('#webcam canvas').count(), 1)
  assert.deepEqual(await page.evaluate(() => window.requests), ['usb'])

  await camera.selectOption({label: 'Built-in camera'})
  await page.waitForFunction(() => window.tracks.length === 2 && window.tracks[0].readyState === 'ended')
  await noFace.waitFor()
  assert.deepEqual(await page.evaluate(() => window.requests), ['usb', 'internal'])
  await button('Stop preview').click()
  await video.waitFor({state: 'detached'})
  await checkShortcut('Webcam off')
  await page.waitForFunction(() => window.tracks[1].readyState === 'ended')

  await button('Start preview').click()
  await noFace.waitFor()
  await button('Start focus').click()
  await button('Pause').waitFor()
  await checkShortcut('Preview on')
  assert.equal(await page.evaluate(() => window.tracks[2].readyState), 'live')
  await button('Stop preview').click()
  await video.waitFor({state: 'detached'})
  await page.waitForFunction(() => window.tracks[2].readyState === 'ended')
  assert.ok(await button('Start preview').isEnabled())

  await shortcut.click()
  await page.locator('.camera-stats').getByText(/% facing screen/).waitFor()
  assert.ok(await video.isHidden())
  await checkShortcut('Tracking on')
  assert.equal(await page.evaluate(() => window.tracks[3].readyState), 'live')
  await shortcut.click()
  await video.waitFor({state: 'detached'})
  await page.waitForFunction(() => window.tracks[3].readyState === 'ended')
  await checkShortcut('Webcam off')
  assert.ok(await button('Pause').isEnabled())

  await toggle.click()
  await button('Start preview').click()
  await noFace.waitFor()
  await checkShortcut('Tracking on')
  await page.evaluate(() => {
    window.devices.splice(1, 1)
    navigator.mediaDevices.dispatchEvent(new Event('devicechange'))
  })
  await page.getByText(/Camera disconnected/).waitFor()
  await page.waitForFunction(() => window.tracks[4].readyState === 'ended')
  assert.deepEqual(await page.evaluate(() => window.requests), ['usb', 'internal', 'internal', 'internal', 'internal'])
  assert.equal(await toggle.getAttribute('aria-checked'), 'false')
  assert.equal(await camera.inputValue(), '')
  assert.equal(await video.count(), 0)
  await checkShortcut('Webcam off')
})

test('canceling calibration restores live preview without arming tracking or sending Strict reminders', async t => {
  const {context, page, button, toggle, noFace, setMissingDelay} = await openWorkspace(t)
  const detector = page.locator('iframe[src$="detector.html"]')
  await button('Strict').click()
  await setMissingDelay(2)
  await button('Start preview').click()
  await noFace.waitFor()
  const dialog = await startCalibration(page)
  await dialog.getByRole('heading', {name:'Face Your Main Screen'}).waitFor()
  assert.equal(await detector.count(), 1)
  await dialog.getByRole('button', {name:'Cancel', exact:true}).click()
  await dialog.waitFor({state:'hidden'})
  await noFace.waitFor()
  // Stay in preview past the configured missing-face delay.
  await page.waitForTimeout(3000)
  assert.equal(await detector.count(), 1)
  assert.equal(await page.locator('.camera-reminder, .camera-stats').count(), 0)
  assert.equal(context.pages().filter(p => p.url().endsWith('/reminder.html')).length, 0)
  assert.equal(await toggle.getAttribute('aria-checked'), 'false')
  assert.equal(await page.locator('.calibration-result').count(), 0)
  await button('Stop preview').click()
  await detector.waitFor({state:'detached'})
})

test('calibration stays with the camera while sensitivity and notes preferences survive reload', async t => {
  const {page, button, toggle, video} = await openWorkspace(t, {setupDevices:simulateCameras})
  const sensitivity = page.getByRole('group', {name:'Sensitivity'})
  const selected = name => sensitivity.getByRole('button', {name, pressed:true}).waitFor()
  const notes = page.getByRole('checkbox', {name:'Handwritten Notes'})
  const notesEnabled = page.getByRole('checkbox', {name:'Handwritten Notes', checked:true})
  const calibrated = page.getByText('Face position calibrated', {exact:true})
  await selected('Balanced')
  assert.equal(await notes.isChecked(), false)
  assert.equal(await video.count(), 0)

  await usePortrait(page, true)
  await button('Start preview').click()
  // Even without a personal reference the preview should follow head turns.
  await page.getByText('Facing screen', {exact:true}).waitFor()
  await page.evaluate(() => { window.pose = 2 })
  await page.getByText('Looking sideways', {exact:true}).waitFor()
  await page.evaluate(() => { window.pose = 0 })
  await page.getByText('Facing screen', {exact:true}).waitFor()
  await button('Calibrate').waitFor()
  const storage = () => page.evaluate(() => Promise.all([
    chrome.storage.local.get(null), chrome.storage.session.get(null), chrome.storage.sync.get(null),
  ]))
  const before = await storage()
  const start = performance.now()
  await calibrateMainScreen(page)
  assert.ok(performance.now() - start >= 3000)
  await page.getByText('Facing screen', {exact:true}).waitFor()
  const [local, session, sync] = await storage()
  const {'cameraCalibration:portrait': saved, calibratedCamera} = local
  assert.ok(saved)
  assert.ok(calibratedCamera)
  assert.deepEqual(local, {...before[0], 'cameraCalibration:portrait':saved, calibratedCamera})
  assert.deepEqual([session, sync], before.slice(1))
  assert.equal(await toggle.getAttribute('aria-checked'), 'false')
  await button('Stop preview').click()
  await video.waitFor({state:'detached'})
  await page.locator('iframe[src$="detector.html"]').waitFor({state:'detached'})
  await button('Start preview').click()
  await page.getByText('Facing screen', {exact:true}).waitFor()
  await calibrated.waitFor()
  await button('Recalibrate').waitFor()

  await toggle.click()
  await button('Start focus').click()
  // The preview already shows this label. Wait for focus to own the stream.
  await page.locator('.camera-stats').waitFor()
  await page.getByText('Facing screen', {exact:true}).waitFor()
  const track = await video.evaluateHandle(v => v.srcObject.getVideoTracks()[0])
  await button('Relaxed').click()
  await selected('Relaxed')
  await notes.click()
  await notesEnabled.waitFor()
  await button('Strict').click()
  await selected('Strict')
  assert.ok(await video.evaluate((v, original) =>
    original.readyState === 'live' && v.srcObject.getVideoTracks()[0] === original, track))
  await button('Stop session').click()
  await button('Stop preview').click()
  await page.waitForFunction(original => original.readyState === 'ended', track)
  await track.dispose()

  await button('Start preview').click()
  await calibrated.waitFor()
  await button('Stop preview').click()
  await page.evaluate(() => { window.defaultCamera = 'replacement' })
  await button('Start preview').click()
  await page.getByText('Facing screen', {exact:true}).waitFor()
  await calibrated.waitFor({state:'detached'})
  await calibrateMainScreen(page)
  const camera = page.getByRole('combobox', {name:'Camera'})
  await camera.selectOption('internal')
  await calibrated.waitFor({state:'detached'})
  await button('Calibrate').waitFor()
  await page.evaluate(() => { window.defaultCamera = 'portrait' })
  await camera.selectOption('')
  await page.getByText('Facing screen', {exact:true}).waitFor()
  await button('Recalibrate').waitFor()
  const profiles = (await storage())[0]
  assert.deepEqual(profiles['cameraCalibration:portrait'], saved)
  assert.ok(profiles['cameraCalibration:replacement'])
  await page.reload()
  await selected('Strict')
  await notesEnabled.waitFor()
  assert.equal(await toggle.getAttribute('aria-checked'), 'true')
  await button('Stop preview').waitFor()
  await page.locator('.camera-status').getByText('No face detected', {exact:true}).waitFor()
  assert.equal(await video.evaluate(v => v.srcObject.active), true)
})

test('camera reminds during focus, releases on pause and keeps the same preview on Skip and Stop',
  {timeout: 90_000}, async t => {
    const {context, page, toggle, button, video, noFace, setMissingDelay} = await openWorkspace(t)
    const track = () => video.evaluateHandle(v => v.srcObject.getVideoTracks()[0])
    async function checkStopped(handle) {
      await video.waitFor({state: 'detached'})
      await page.locator('iframe[src$="detector.html"]').waitFor({state: 'detached'})
      await page.waitForFunction(item => item.readyState === 'ended', handle)
      await handle.dispose()
    }

    await setMissingDelay(7)
    await toggle.click()
    assert.equal(await video.count(), 0)
    await button('Start focus').click()
    await noFace.waitFor()
    await page.locator('iframe[src$="detector.html"]').waitFor({state:'attached'})
    const detector = page.frame({url:/\/detector\.html$/})
    // The detector must never inherit the workspace's HTTPS access, even for
    // a simple request that would not need CORS permission.
    const blocked = await detector.evaluate(async () => {
      try {
        await fetch('https://ai.example.test/', {mode:'no-cors'})
        return false
      } catch { return true }
    })
    assert.equal(blocked, true)
    const fakeTrack = await track()
    assert.equal(await fakeTrack.evaluate(item => item.readyState), 'live')
    const other = await context.newPage()
    await other.bringToFront()
    // Playwright emulates focus even for background pages. Check Chrome's actual tab state.
    assert.equal(await page.evaluate(async () => (await chrome.tabs.getCurrent()).active), false)
    await waitForExtension(page, async () => (await chrome.storage.local.get('timer')).timer.stats.away === 1,
      {polling: 250, timeout: 25_000})
    await page.bringToFront()
    await page.locator('.camera-reminder').filter({hasText:'No face detected'}).waitFor()
    await button('Dismiss reminder').click()
    await button('Pause').click()
    await checkStopped(fakeTrack)

    await usePortrait(page)
    await button('Resume').click()
    await page.getByText('Facing screen', {exact:true}).waitFor()
    const portraitTrack = await track()
    const frame = await page.locator('iframe[src$="detector.html"]').elementHandle()
    const panel = page.locator('#webcam')
    const layout = () => panel.evaluate(el => [el, el.querySelector('video'), el.querySelector('.camera-options')]
      .map(item => [item.offsetTop, item.offsetHeight, item.offsetWidth]))
    const initial = await layout()
    async function unchanged() {
      assert.ok(await video.evaluate((v, original) =>
        original.readyState === 'live' && v.srcObject.getVideoTracks()[0] === original, portraitTrack))
      assert.ok(await frame.evaluate(el => el.isConnected))
      assert.deepEqual(await layout(), initial)
      assert.equal(await toggle.getAttribute('aria-checked'), 'true')
    }
    const previewOnly = page.getByText('Preview · Reminders off')
    await button('Skip phase').click()
    await previewOnly.waitFor()
    await unchanged()
    const popup = await context.newPage()
    await popup.goto(new URL('index.html', page.url()).href)
    await popup.getByRole('button', {name:'Skip phase'}).click()
    await previewOnly.waitFor({state:'hidden'})
    await page.getByText('Facing screen', {exact:true}).waitFor()
    await unchanged()
    await popup.getByRole('button', {name:'Stop session'}).click()
    await previewOnly.waitFor()
    await unchanged()
    await page.bringToFront()
    await button('Stop preview').click()
    await checkStopped(portraitTrack)
  })

test('a skipped break keeps video but carries no reminder time into the next focus', async t => {
  const {page, button, video, toggle, noFace, setMissingDelay} = await openWorkspace(t, {setupDevices:simulateCameras})
  const count = () => page.evaluate(async () => (await chrome.storage.local.get('timer')).timer.stats.away)
  await setMissingDelay(2)
  await toggle.click()
  await button('Start focus').click()
  await noFace.waitFor()
  await button('Skip phase').click()
  await button('Stop preview').waitFor()
  await page.waitForTimeout(2600)
  assert.equal(await count(), 0)
  assert.equal(await page.locator('.camera-reminder').count(), 0)
  const start = performance.now()
  await button('Skip phase').click()
  await page.locator('.camera-reminder').waitFor()
  assert.ok(performance.now() - start >= 2000)
  assert.equal(await page.evaluate(() => window.tracks.length), 1)
  await page.bringToFront()
  await button('Stop session').click()
  await button('Stop preview').waitFor()
  assert.equal(await page.locator('.camera-reminder').count(), 0)
  await toggle.click()
  await video.waitFor({state:'detached'})
  await page.waitForFunction(() => window.tracks[0].readyState === 'ended')
})

test('an automatic break still releases the camera and Stop never reopens it', async t => {
  const {page, button, video, toggle, noFace} = await openWorkspace(t, {setupDevices:simulateCameras})
  await page.evaluate(() => chrome.runtime.sendMessage({action:'configure', workDuration:4, breakDuration:60, loops:1}))
  await toggle.click()
  await button('Start focus').click()
  await noFace.waitFor()
  await video.waitFor({state:'detached'})
  await page.waitForFunction(() => window.tracks[0].readyState === 'ended')
  await button('Stop session').click()
  await button('Start focus').waitFor()
  assert.equal(await video.count(), 0)
  assert.equal(await page.evaluate(() => window.requests.length), 1)
})

test('Chrome denying camera access leaves the timer running and the switch off', async t => {
  const {page, toggle, button, video} = await openWorkspace(t, {denied:true})
  await button('Start focus').click()
  const shortcut = button('Webcam tracking')
  await shortcut.click()
  await page.getByText(/Camera blocked/).waitFor()
  await shortcut.locator('.lucide-video-off').waitFor()
  assert.equal(await shortcut.getAttribute('aria-pressed'), 'false')
  assert.equal(await shortcut.getAttribute('aria-description'), 'Webcam off')
  assert.equal(await toggle.getAttribute('aria-checked'), 'false')
  assert.equal(await video.count(), 0)
  assert.equal(await button('Pause').isEnabled(), true)
})
