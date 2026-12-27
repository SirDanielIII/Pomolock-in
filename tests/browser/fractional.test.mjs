import test from 'node:test'
import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'
import {launchExtension} from './fixtures/extension.mjs'

async function openPopup(t) {
  const {worker, open} = await launchExtension(t, {timeout:6_000})
  const popup = await open('index.html')
  const click = name => popup.getByRole('button', {name, exact:true}).click()
  const focus = popup.getByLabel('Focus (min)')
  const rest = popup.getByLabel('Break (min)')
  const rounds = popup.getByLabel('Rounds')
  await click('Customize')
  return {worker, popup, click, focus, rest, rounds}
}

test('durations over a day and more than 1000 rounds survive start and reload', {timeout:30000}, async t => {
  const {popup, click, focus, rest, rounds} = await openPopup(t)
  await focus.fill('1440.5')
  await rest.fill('1500.25')
  await rounds.fill('1001')
  await click('Save settings')
  await popup.getByText('24:00:30').waitFor()
  assert.deepEqual(await popup.evaluate(async () => (await chrome.storage.sync.get('timerSettings')).timerSettings),
    {workDuration:1440.5 * 60, breakDuration:1500.25 * 60, loops:1001})
  await click('Start focus')
  const pause = popup.getByRole('button', {name:'Pause', exact:true})
  await pause.waitFor()
  const deadline = () => popup.evaluate(async () => (await chrome.storage.local.get('timer')).timer.endsAt)
  const endsAt = await deadline()
  assert.ok(endsAt > Date.now() + 86_400_000)
  await popup.reload()
  await pause.waitFor()
  assert.equal(await deadline(), endsAt)
  await popup.getByText('Round 1 of 1001', {exact:true}).waitFor()
  await click('Customize')
  assert.equal(await focus.inputValue(), '1440.5')
  assert.equal(await rest.inputValue(), '1500.25')
  assert.equal(await rounds.inputValue(), '1001')
})

test('decimal minutes persist and a short session finishes with the popup closed', {timeout:30000}, async t => {
  const {worker, popup, click, focus, rest, rounds} = await openPopup(t)
  for (const input of [focus, rest]) {
    for (const value of ['0', '-0.1']) {
      await input.fill(value)
      assert.equal(await input.evaluate(el => el.checkValidity()), false)
    }
  }
  await focus.fill('0.03')
  await rest.fill('0.01')
  await rounds.fill('1.5')
  await click('Save settings')
  assert.ok(await popup.getByRole('dialog').isVisible())
  await rounds.fill('1')
  await click('Save settings')
  await popup.getByText('00:02').waitFor()
  await popup.reload()
  await popup.getByText('00:02').waitFor()
  await click('Customize')
  assert.equal(await focus.inputValue(), '0.03')
  assert.equal(await rest.inputValue(), '0.01')
  await click('Close settings')
  await click('Start focus')
  await popup.getByRole('button', {name:'Pause', exact:true}).waitFor()
  const deadline = await popup.evaluate(async () => (await chrome.storage.local.get('timer')).timer.endsAt)
  await popup.close()

  // The 1.8 s focus and 0.6 s break must advance without a UI refresh.
  await wait(Math.max(0, deadline + 600 + 1500 - Date.now()))
  const {timer, alarm} = await worker.evaluate(async () => ({
    timer:(await chrome.storage.local.get('timer')).timer,
    alarm:await chrome.alarms.get('phase-end'),
  }))
  assert.equal(timer.timerRunning, false)
  assert.equal(timer.stats.finished, true)
  assert.equal(timer.stats.completed, 1)
  assert.equal(alarm, undefined)
})
