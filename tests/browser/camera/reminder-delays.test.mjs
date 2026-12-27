import assert from 'node:assert/strict'
import test from 'node:test'
import {openCamera} from '../fixtures/camera.mjs'

test('webcam delays persist across modes and reloads, alert once for a missing face and reset independently', {timeout: 40_000}, async t => {
    // Chromium's synthetic video contains no face. Run the bundled detector on it.
    const {context, page, button} = await openCamera(t)
    const tracking = button('Webcam tracking')
    const timer = () => page.evaluate(async () => (await chrome.storage.local.get('timer')).timer)
    const webcam = page.locator('#webcam')
    const timing = async () => {
        await button('Settings').click()
        await button('Reminders').click()
    }
    const away = page.getByRole('spinbutton', {name: /Looking Away/})
    const missing = page.getByRole('spinbutton', {name: /No Face Detected/})

    // The first paint can show defaults while Chrome reads the saved delays.
    async function expectDelays(awayValue, missingValue) {
        await page.waitForFunction(([a, b]) => {
            const inputs = document.querySelector('.camera-timing')?.getElementsByTagName('input')
            return inputs?.[0]?.value === a && inputs[1]?.value === b
        }, [awayValue, missingValue])
        assert.deepEqual(await Promise.all([away.inputValue(), missing.inputValue()]), [awayValue, missingValue])
    }

    const notes = webcam.getByRole('checkbox', {name: 'Handwritten Notes'})
    await timing()
    await expectDelays('10', '30')
    await away.fill('1')
    await away.press('Enter')
    await missing.fill('2')
    await missing.blur()
    await button('Close settings').click()
    await button('Relaxed').click()
    await timing()
    await expectDelays('1', '2')
    await page.reload()
    await button('Reminders').waitFor()
    await expectDelays('1', '2')
    await button('Close settings').click()
    await webcam.getByRole('button', {name: 'Relaxed', pressed: true}).waitFor()
    await button('Strict').click()
    await notes.check()
    await tracking.click()

    const popup = context.waitForEvent('page', {timeout: 25_000})
    await button('Start focus').click()
    await page.locator('.camera-status').getByText('No face detected', {exact: true}).waitFor()
    const reminder = await popup
    await reminder.waitForURL('**/reminder.html')
    await reminder.getByRole('heading', {name: 'No Face Detected', exact: true}).waitFor()
    await page.locator('.camera-reminder').filter({hasText: 'No face detected'}).waitFor()
    // Keep the camera running through another full alert interval after dismissal.
    await Promise.all([reminder.waitForEvent('close'), reminder.getByRole('button', {name: 'Dismiss'}).click()])
    await page.bringToFront()
    await button('Dismiss reminder').click()
    await page.locator('.camera-status').getByText(/(?:[4-9]|\d{2,})s away/).waitFor()
    assert.equal((await timer()).stats.away, 1)
    assert.equal(await page.locator('.camera-reminder').count(), 0)
    assert.equal(context.pages().filter(p => p.url().endsWith('/reminder.html')).length, 0)

    await tracking.click()
    await page.locator('video').waitFor({state: 'detached'})
    assert.equal((await timer()).timerRunning, true)

    await timing()
    await button('Reset to defaults').click()
    await expectDelays('10', '30')
    await page.reload()
    await button('Reminders').waitFor()
    await expectDelays('10', '30')
    await button('Close settings').click()
    await webcam.getByRole('button', {name: 'Strict', pressed: true}).waitFor()
    assert.equal(await notes.isChecked(), true)
    assert.equal((await timer()).timerRunning, true)
})
