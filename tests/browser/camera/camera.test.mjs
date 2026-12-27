import assert from 'node:assert/strict'
import test from 'node:test'
import {openCamera} from '../fixtures/camera.mjs'
import {waitForExtension} from '../fixtures/extension.mjs'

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

test('webcam preview is opt-in, survives focus and releases each camera on switch or disconnect', async t => {
    const {page, button, toggle, video, status} = await openCamera(t, {setupDevices: simulateCameras})
    const shortcut = button('Webcam tracking')
    assert.equal(await toggle.getAttribute('aria-checked'), 'false')
    const camera = page.getByRole('combobox', {name: 'Camera'})
    await camera.getByRole('option', {name: 'Camera 1'}).waitFor({state: 'attached'})
    assert.deepEqual(await camera.locator('option').allTextContents(), ['Default camera', 'Camera 1'])
    await page.evaluate(() => window.devices.push({kind: 'videoinput', deviceId: 'usb', label: 'Desk camera'}))
    await button('Refresh cameras').click()
    await camera.selectOption({label: 'Desk camera'})
    assert.deepEqual(await page.evaluate(() => window.requests), [])

    await button('Start preview').click()
    await status('No face detected')
    await shortcut.click()
    assert.equal(await toggle.getAttribute('aria-checked'), 'true')
    await toggle.click()
    assert.equal(await shortcut.getAttribute('aria-pressed'), 'false')
    assert.equal(await page.evaluate(() => window.tracks[0].readyState), 'live')
    await camera.selectOption({label: 'Built-in camera'})
    await page.waitForFunction(() => window.tracks.length === 2 && window.tracks[0].readyState === 'ended')
    await status('No face detected')
    assert.deepEqual(await page.evaluate(() => window.requests), ['usb', 'internal'])
    await button('Start focus').click()
    await button('Pause').waitFor()
    assert.equal(await page.evaluate(() => window.tracks[1].readyState), 'live')
    await shortcut.click()
    await page.locator('.camera-stats').waitFor()
    assert.equal(await toggle.getAttribute('aria-checked'), 'true')
    await page.evaluate(() => {
        window.devices.splice(1, 1)
        navigator.mediaDevices.dispatchEvent(new Event('devicechange'))
    })
    await page.getByText(/Camera disconnected/).waitFor()
    await page.waitForFunction(() => window.tracks[1].readyState === 'ended')
    assert.deepEqual(await page.evaluate(() => window.requests), ['usb', 'internal'])
    assert.equal(await toggle.getAttribute('aria-checked'), 'false')
    assert.equal(await camera.inputValue(), '')
    assert.equal(await video.count(), 0)
})

test('camera reminds during focus, releases on pause and keeps the same preview on Skip and Stop',
    {timeout: 90_000}, async t => {
        const {context, page, toggle, button, video, status, cameraTrack} = await openCamera(t)

        async function checkStopped(track) {
            await video.waitFor({state: 'detached'})
            await page.locator('iframe[src$="detector.html"]').waitFor({state: 'detached'})
            await track.waitForStop()
        }

        await page.evaluate(() => chrome.storage.local.set({cameraReminderDelays: {away: 10, missing: 4}}))
        await toggle.click()
        assert.equal(await video.count(), 0)
        await button('Start focus').click()
        await status('No face detected')
        await page.locator('iframe[src$="detector.html"]').waitFor({state: 'attached'})
        const detector = page.frame({url: /\/detector\.html$/})
        // The detector must never inherit the workspace's HTTPS access, even for
        // a simple request that would not need CORS permission.
        const blocked = await detector.evaluate(async () => {
            try {
                await fetch('https://ai.example.test/', {mode: 'no-cors'})
                return false
            } catch {
                return true
            }
        })
        assert.equal(blocked, true)
        const fakeTrack = await cameraTrack()
        await fakeTrack.assertLive()
        const other = await context.newPage()
        await other.bringToFront()
        // Playwright emulates focus even for background pages. Check Chrome's actual tab state.
        assert.equal(await page.evaluate(async () => (await chrome.tabs.getCurrent()).active), false)
        await waitForExtension(page, async () => (await chrome.storage.local.get('timer')).timer.stats.away === 1,
            {polling: 250, timeout: 25_000})
        await page.bringToFront()
        await page.locator('.camera-reminder').filter({hasText: 'No face detected'}).waitFor()
        await button('Dismiss reminder').click()
        await button('Pause').click()
        await checkStopped(fakeTrack)

        await button('Resume').click()
        await status('No face detected')
        const resumedTrack = await cameraTrack()
        const frame = await page.locator('iframe[src$="detector.html"]').elementHandle()

        async function unchanged() {
            await resumedTrack.assertLive()
            assert.ok(await frame.evaluate(el => el.isConnected))
            assert.equal(await toggle.getAttribute('aria-checked'), 'true')
        }

        const previewOnly = page.getByText('Preview · Reminders off')
        await button('Skip phase').click()
        await previewOnly.waitFor()
        await unchanged()
        const popup = await context.newPage()
        await popup.goto(new URL('index.html', page.url()).href)
        // A full missing-face interval on break should neither notify nor count
        // toward the next focus phase.
        await page.waitForTimeout(4200)
        assert.equal(await page.evaluate(async () => (await chrome.storage.local.get('timer')).timer.stats.away), 1)
        const start = performance.now()
        await popup.getByRole('button', {name: 'Skip phase'}).click()
        await previewOnly.waitFor({state: 'hidden'})
        await status('No face detected')
        await unchanged()
        await page.locator('.camera-reminder').waitFor()
        assert.ok(performance.now() - start >= 4000)
        await popup.bringToFront()
        await popup.getByRole('button', {name: 'Stop session'}).click()
        await previewOnly.waitFor()
        await unchanged()
        await page.bringToFront()
        await button('Stop preview').click()
        await checkStopped(resumedTrack)
    })

test('an automatic break still releases the camera and Stop never reopens it', async t => {
    const {page, button, video, toggle, status} = await openCamera(t, {setupDevices: simulateCameras})
    await page.evaluate(() => chrome.runtime.sendMessage({action: 'configure', workDuration: 4, breakDuration: 60, loops: 1}))
    await toggle.click()
    await button('Start focus').click()
    await status('No face detected')
    await video.waitFor({state: 'detached'})
    await page.waitForFunction(() => window.tracks[0].readyState === 'ended')
    await button('Stop session').click()
    await button('Start focus').waitFor()
    assert.equal(await video.count(), 0)
    assert.equal(await page.evaluate(() => window.requests.length), 1)
})

test('Chrome denying camera access leaves the timer running and the switch off', async t => {
    const {page, toggle, button, video} = await openCamera(t, {denied: true})
    await button('Start focus').click()
    const shortcut = button('Webcam tracking')
    await shortcut.click()
    await page.getByText(/Camera blocked/).waitFor()
    assert.equal(await shortcut.getAttribute('aria-pressed'), 'false')
    assert.equal(await toggle.getAttribute('aria-checked'), 'false')
    assert.equal(await video.count(), 0)
    assert.equal(await button('Pause').isEnabled(), true)
})
