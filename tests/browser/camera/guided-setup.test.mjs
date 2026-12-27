import assert from 'node:assert/strict'
import test from 'node:test'
import {usePortrait} from '../fixtures/portrait.mjs'
import {openCamera, calibrateMainScreen, startCalibration} from '../fixtures/camera.mjs'

async function preview(t) {
    const {page, button, cameraTrack} = await openCamera(t, {sound: true})
    await usePortrait(page, true)
    await page.evaluate(() => {
        if (window.speechSynthesis) window.speechSynthesis.getVoices = () => []
    })
    const dialog = page.getByRole('dialog', {name: 'Webcam Calibration'})
    await button('Start preview').click()
    await page.getByText('Facing screen', {exact: true}).waitFor()
    return {page, button, dialog, track: await cameraTrack()}
}

test('muting in the popup stops an alert and calibration audio in other views', async t => {
    const {page, button, dialog} = await preview(t)
    const popup = await page.context().newPage()
    await popup.goto(new URL('index.html', page.url()).href)
    // Load the offscreen player as an inspectable extension page.
    const audio = await page.context().newPage()
    await audio.addInitScript(() => {
        const Player = window.Audio
        window.Audio = function () {
            window.player = new Player()
            window.player.loop = true
            return window.player
        }
    })
    await audio.goto(new URL('audio.html', page.url()).href)
    await page.bringToFront()
    await button('Calibrate').click()
    await page.evaluate(() => {
        const create = AudioContext.prototype.createOscillator
        AudioContext.prototype.createOscillator = function () {
            window.guideAudio = this
            return create.call(this)
        }
    })
    await popup.evaluate(() => chrome.runtime.sendMessage({target: 'audio', cue: 'break'}))
    await audio.waitForFunction(() => !window.player.paused && window.player.currentTime > 0)
    await button('Test sound').click()
    await page.waitForFunction(() => window.guideAudio?.state === 'running')
    await popup.getByRole('button', {name: 'Mute sounds', exact: true}).click()
    await audio.waitForFunction(() => window.player.paused && window.player.currentTime === 0)
    await page.waitForFunction(() => window.guideAudio.state === 'closed')
    await button('Test sound').waitFor({state: 'hidden'})
    assert.equal(await dialog.getByRole('checkbox', {name: 'Sound Cues'}).isChecked(), false)
    await popup.getByRole('button', {name: 'Unmute sounds', exact: true}).click()
    await button('Test sound').waitFor()
    assert.ok(await audio.evaluate(() => window.player.paused))

    // Unmuting during calibration should allow the next cue without a restart.
    await button('Start calibration').click()
    await button('Finish early').waitFor()
    await popup.getByRole('button', {name: 'Mute sounds', exact: true}).click()
    await page.locator('.sound[aria-label="Unmute sounds"]').waitFor()
    await popup.getByRole('button', {name: 'Unmute sounds', exact: true}).click()
    await page.locator('.sound[aria-label="Mute sounds"]').waitFor()
    await button('Finish early').click()
    await page.waitForFunction(() => window.guideAudio.state === 'running')
})

test('starting focus elsewhere interrupts calibration without closing an explicit preview', async t => {
    const {page, button, track} = await preview(t)
    const dialog = await startCalibration(page)
    await page.evaluate(() => chrome.runtime.sendMessage({action: 'start'}))
    await dialog.waitFor({state: 'hidden'})
    await page.getByText('Facing screen', {exact: true}).waitFor()
    await track.assertLive()
    await button('Stop preview').click()
    await page.locator('video').waitFor({state: 'detached'})
    await page.locator('iframe[src$="detector.html"]').waitFor({state: 'detached'})
    await track.waitForStop()
    assert.equal(await page.getByRole('switch', {name: 'Camera tracking'}).getAttribute('aria-checked'), 'false')
    await button('Stop session').click()
})

test('Relaxed guides a two-screen calibration and applies it only after confirmation', {timeout: 80_000}, async t => {
    const {page, button, track} = await preview(t)
    await button('Relaxed').click()
    await calibrateMainScreen(page)
    const summary = page.locator('.calibration-result')
    await summary.getByText('1 screen calibrated', {exact: true}).waitFor()
    const calibration = () => page.evaluate(async () => {
        const key = 'cameraCalibration:portrait'
        const {local, sync, session} = chrome.storage
        return {saved: (await local.get(key))[key], sync: await sync.get(key), session: await session.get(key)}
    })
    const before = await calibration()
    assert.ok(before.saved)
    const blank = await page.evaluate(async () => {
        const canvas = document.createElement('canvas')
        canvas.width = canvas.height = 224
        canvas.getContext('2d').fillRect(0, 0, 224, 224)
        return window.cameraFrames.push(await createImageBitmap(canvas)) - 1
    })
    const dialog = await startCalibration(page, 2)
    const follow = async (cue, pose) => {
        await dialog.getByRole('heading', {name: cue, exact: true}).waitFor()
        await page.evaluate(index => {
            window.pose = index
        }, pose)
    }
    await follow('Face Your Main Screen', 0)
    await follow('Face Screen 2', 2)
    await follow('Back to Center', 0)
    await follow('Face the Main Screen Again', 0)
    await follow('Turn to Screen 2', 2)
    await follow('Back to Center', 0)
    await follow('Move Out of View', blank)
    const save = dialog.getByRole('button', {name: 'Use calibration'})
    await save.waitFor()
    await page.evaluate(() => {
        window.pose = 0
    })
    await dialog.getByText('Calibration Complete', {exact: true}).waitFor()
    assert.equal(await summary.getByText('1 screen calibrated', {exact: true}).count(), 1)
    assert.deepEqual(await calibration(), before)
    await save.click()
    await dialog.waitFor({state: 'hidden'})
    await summary.getByText('2 screens calibrated', {exact: true}).waitFor()
    const {saved, sync, session} = await calibration()
    assert.ok(saved)
    assert.notDeepEqual(saved, before.saved)
    assert.deepEqual(sync, {})
    assert.deepEqual(session, {})
    await track.assertLive()

    // Only Relaxed should treat this head turn as a second screen.
    await page.evaluate(() => {
        window.pose = 2
    })
    const status = text => page.locator('.camera-status').getByText(text, {exact: true}).waitFor()
    await button('Balanced').click()
    await status('Looking sideways')
    await button('Relaxed').click()
    await status('Facing screen')
    await button('Forget extra screens').click()
    await summary.getByText('1 screen calibrated', {exact: true}).waitFor()
    await button('Stop preview').click()
    await page.locator('iframe[src$="detector.html"]').waitFor({state: 'detached'})
})
