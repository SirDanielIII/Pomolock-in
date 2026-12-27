import test from 'node:test'
import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'
import {launchExtension} from './fixtures/extension.mjs'

test('real one-minute alarm advances focus and final break with no extension UI open', {timeout:160000}, async t => {
  const {open} = await launchExtension(t, {timeout:30_000})
  const popup = await open('index.html')
  const started = await popup.evaluate(async () => {
    await chrome.runtime.sendMessage({action:'configure', workDuration:60, breakDuration:60, loops:1})
    return (await chrome.runtime.sendMessage({action:'start'})).timer
  })
  assert.equal(started.timerRunning, true)
  await popup.close()
  // Inspect storage from a script-free page before any UI can refresh an overdue timer.
  async function inspect(deadline) {
    await wait(Math.max(0, deadline - Date.now() + 3500))
    const probe = await open('manifest.json')
    const state = await probe.evaluate(async () => ({
      timer:(await chrome.storage.local.get('timer')).timer,
      alarm:await chrome.alarms.get('phase-end'),
      audio:(await chrome.runtime.getContexts({contextTypes:['OFFSCREEN_DOCUMENT']})).length,
    }))
    await probe.close()
    return state
  }
  const rest = await inspect(started.endsAt)
  assert.equal(rest.timer.isWorkPhase, false)
  assert.equal(rest.timer.stats.completed, 1)
  assert.equal(rest.timer.endsAt, started.endsAt + 60000)
  assert.equal(rest.alarm.scheduledTime, rest.timer.endsAt)
  assert.equal(rest.audio, 1)
  const done = await inspect(rest.timer.endsAt)
  assert.equal(done.timer.timerRunning, false)
  assert.equal(done.timer.stats.finished, true)
  assert.equal(done.timer.stats.completed, 1)
  assert.equal(done.alarm, undefined)
})
