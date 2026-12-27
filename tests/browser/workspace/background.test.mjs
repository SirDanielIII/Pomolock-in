import test from 'node:test'
import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'
import {launchExtension} from '../fixtures/extension.mjs'

test('a Chrome alarm and a short break finish a custom session with the popup closed', {timeout: 90000}, async t => {
    const {open} = await launchExtension(t, {timeout: 30_000})
    const popup = await open('index.html')
    const click = name => popup.getByRole('button', {name, exact: true}).click()
    // Exercise both paths. Chrome can suspend the worker after 30 seconds.
    await click('Customize')
    await popup.getByLabel('Focus (min)').fill('0.75')
    await popup.getByLabel('Break (min)').fill('0.2')
    await popup.getByLabel('Rounds').fill('1')
    await click('Save settings')
    await popup.getByText('00:45').waitFor()
    await popup.reload()
    await popup.getByText('00:45').waitFor()
    await click('Start focus')
    await popup.getByRole('button', {name: 'Pause', exact: true}).waitFor()
    const deadline = await popup.evaluate(async () => (await chrome.storage.local.get('timer')).timer.endsAt)
    await popup.close()

    // Inspect storage from a script-free page before any UI can refresh an overdue timer.
    async function inspect(deadline) {
        await wait(Math.max(0, deadline - Date.now() + 3500))
        const probe = await open('manifest.json')
        const state = await probe.evaluate(async () => ({
            timer: (await chrome.storage.local.get('timer')).timer,
            alarm: await chrome.alarms.get('phase-end'),
            audio: (await chrome.runtime.getContexts({})).filter(doc => doc.contextType === 'OFFSCREEN_DOCUMENT').length,
        }))
        await probe.close()
        return state
    }

    const rest = await inspect(deadline)
    assert.equal(rest.timer.isWorkPhase, false)
    assert.equal(rest.timer.stats.completed, 1)
    assert.equal(rest.timer.endsAt, deadline + 12_000)
    assert.equal(rest.alarm.scheduledTime, rest.timer.endsAt)
    assert.equal(rest.audio, 1)
    const done = await inspect(rest.timer.endsAt)
    assert.equal(done.timer.timerRunning, false)
    assert.equal(done.timer.stats.finished, true)
    assert.equal(done.timer.stats.completed, 1)
    assert.equal(done.alarm, undefined)
})
