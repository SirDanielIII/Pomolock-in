import assert from 'node:assert/strict'
import {launchExtension} from './extension.mjs'

// The synthetic camera is mandatory. Sound tests still exercise the Web Audio
// graph with Chromium output muted, while other tests mute the extension too.
export async function openCamera(t, {setupDevices, denied = false, sound = false} = {}) {
    const permission = denied ? '--deny-permission-prompts' : '--use-fake-ui-for-media-stream'
    const {context, open, errors} = await launchExtension(t, {
        args: ['--use-fake-device-for-media-stream', permission, '--mute-audio'],
        timeout: 15_000,
    })
    // Fail even on a failed upload or preflight. Never send test data outside the browser.
    await context.route(/^https?:\/\//, route => {
        errors.push('Unexpected external request ' + route.request().url())
        return route.abort()
    })
    const page = await open('workspace.html', async page => {
        page.on('response', response => {
            if (/^https?:/.test(response.url())) errors.push('Unexpected external response ' + response.url())
        })
        if (setupDevices) await page.addInitScript(setupDevices)
    })
    if (!sound) await page.evaluate(() => chrome.storage.local.set({muted: true}))
    const toggle = page.getByRole('switch', {name: 'Camera tracking'})
    const button = name => page.getByRole('button', {name, exact: true})
    const click = name => button(name).click()
    const video = page.locator('.camera-preview video')
    const status = name => page.locator('.camera-status').getByText(name, {exact: true}).waitFor()

    async function look(index, expected) {
        await page.evaluate(i => {
            window.pose = i
        }, index)
        if (expected) await status(expected)
    }

    // Keep the original track so a silently reopened camera can't pass as a continuous stream.
    async function cameraTrack() {
        const track = await page.waitForFunction(() => {
            const player = document.querySelector('.camera-preview video')
            if (player instanceof HTMLVideoElement && player.srcObject instanceof MediaStream) return player.srcObject.getVideoTracks()[0]
        })
        return {
            async assertLive() {
                assert.ok(await video.evaluate((v, original) =>
                    original instanceof MediaStreamTrack && original.readyState === 'live' &&
                    v instanceof HTMLVideoElement && v.srcObject instanceof MediaStream && v.srcObject.getVideoTracks()[0] === original, track))
            },
            async waitForStop() {
                await page.waitForFunction(item => item instanceof MediaStreamTrack && item.readyState === 'ended', track)
                await track.dispose()
            },
        }
    }

    return {context, page, toggle, button, click, video, status, look, cameraTrack}
}

export async function startCalibration(page, screens) {
    await page.getByRole('button', {name: /^(re)?calibrate$/i}).click()
    const dialog = page.getByRole('dialog', {name: 'Webcam Calibration'})
    if (screens) await dialog.getByRole('radio', {name: screens + ' screens', exact: true}).check()
    await dialog.getByRole('button', {name: 'Start calibration'}).click()
    return dialog
}

export async function finishEarly(dialog, action = 'Use calibration') {
    await dialog.getByRole('button', {name: 'Finish early'}).click()
    await dialog.getByRole('button', {name: 'Use calibration'}).waitFor()
    await dialog.getByRole('button', {name: action, exact: true}).click()
    await dialog.waitFor({state: 'hidden'})
}

// Use only the neutral pose for tests that exercise the default tracking thresholds.
export async function calibrateMainScreen(page) {
    await finishEarly(await startCalibration(page))
    await page.locator('.calibration-result').waitFor()
}
