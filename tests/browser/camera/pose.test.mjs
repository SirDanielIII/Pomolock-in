import assert from 'node:assert/strict'
import test from 'node:test'
import {openCamera, calibrateMainScreen} from '../fixtures/camera.mjs'
import {usePortrait} from '../fixtures/portrait.mjs'

test('workspace shows live head turns and reminds for sideways looks while allowing notes', async t => {
    const {page, context, click, look} = await openCamera(t)
    await usePortrait(page, true)
    await click('Start preview')
    await calibrateMainScreen(page)
    await look(1, 'Looking down')
    await look(3, 'Looking sideways')
    await look(0, 'Facing screen')
    await page.getByRole('switch', {name: 'Camera tracking'}).click()
    await click('Start focus')
    await page.locator('.camera-stats').waitFor()
    await page.getByText('Calibrated', {exact: true}).waitFor()
    await look(1, 'Looking down')
    await page.getByText('1s away', {exact: true}).waitFor()
    await page.getByRole('checkbox', {name: 'Handwritten Notes'}).check()
    await page.getByText('Taking notes', {exact: true}).waitFor()
    const count = () => page.evaluate(async () => (await chrome.storage.local.get('timer')).timer.stats.away)
    assert.equal(await count(), 0)
    // Apply the new delay during focus without restarting the camera or session.
    await click('Settings')
    await click('Reminders')
    const away = page.getByRole('spinbutton', {name: /Looking Away/})
    await away.fill('3')
    await away.blur()
    await click('Close settings')
    const popup = context.waitForEvent('page', {timeout: 25_000})
    const start = performance.now()
    await look(2, 'Looking sideways')
    const reminder = await popup
    const elapsed = performance.now() - start
    assert.ok(elapsed >= 2800 && elapsed < 9000, 'Expected a 3s sideways-look alert, got ' + elapsed + ' ms')
    await reminder.getByRole('heading', {name: 'Still There?'}).waitFor()
    assert.equal(await count(), 1)
    await page.bringToFront()
    await page.locator('.camera-reminder').filter({hasText: 'Away for 3 seconds.'}).waitFor()
    await look(0, 'Facing screen')
    await page.locator('.camera-reminder').waitFor({state: 'detached'})
    await click('Stop session')
})
