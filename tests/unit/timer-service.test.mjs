import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate } from 'node:timers/promises'
import { DEFAULT_TIMER } from '../../src/timer/model.ts'
import { registerTimer } from '../../src/background/timer.ts'

function event() {
  let listener
  return {
    addListener(callback) { listener = callback },
    fire(...args) { return listener(...args) },
  }
}

function fakeChrome(t, initial = {}) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 100_000 })
  const local = structuredClone(initial.local ?? {})
  const sync = structuredClone(initial.sync ?? {})
  const alarms = new Map()
  const notifications = []
  const cues = []
  const reminders = []
  const area = data => ({
    get: async keys => structuredClone(Object.fromEntries(
      [keys].flat().filter(key => key in data).map(key => [key, data[key]]),
    )),
    set: t.mock.fn(async values => { Object.assign(data, structuredClone(values)) }),
  })
  globalThis.chrome = {
    storage: { local: area(local), sync: area(sync), onChanged: event() },
    alarms: {
      onAlarm: event(),
      get: async name => alarms.get(name),
      clear: async name => alarms.delete(name),
      create: async (name, { when }) => { alarms.set(name, { name, scheduledTime: when }) },
    },
    runtime: { onInstalled: event(), onStartup: event(), onMessage: event() },
    notifications: { create: async (_, notification) => { notifications.push(notification) } },
  }
  t.after(() => { delete globalThis.chrome })
  registerTimer(cue => { cues.push(cue) }, (event, title, message, manual) => {
    reminders.push({ event, title, message, manual })
  })
  const send = (action, options) => new Promise(resolve => {
    const asyncResponse = chrome.runtime.onMessage.fire({ action, ...options }, {}, resolve)
    assert.equal(asyncResponse, true)
  })
  return { send, local, sync, alarms, notifications, cues, reminders }
}

const timerSettings = { workDuration: 60, breakDuration: 60, loops: 2 }

test('upgrade removes v1 polling, imports the in-progress session, syncs only preferences', async t => {
  const { local, sync, alarms } = fakeChrome(t, {
    sync: { ...timerSettings, loopsCurrent: 2, isWorkPhase: false, remainingTime: 12, timerRunning: true },
  })
  alarms.set('alarmGoBrrrr', { name: 'alarmGoBrrrr' })
  chrome.runtime.onInstalled.fire()
  await setImmediate()
  assert.deepEqual(sync.timerSettings, timerSettings)
  assert.equal(local.timer.loopsCurrent, 2)
  assert.equal(local.timer.isWorkPhase, false)
  assert.equal(local.timer.endsAt, 112_000)
  assert.equal(alarms.size, 1)
  assert.equal(alarms.get('phase-end').scheduledTime, 112_000)
})

test('alarms run without views, catch up after sleep, and clear after the last break', async t => {
  const { send, local, alarms, cues, notifications } = fakeChrome(t)
  await send('configure', timerSettings)
  await send('start')
  assert.equal(alarms.get('phase-end').scheduledTime, 160_000)
  t.mock.timers.tick(125_000)
  const missed = alarms.get('phase-end')
  alarms.delete('phase-end')
  chrome.alarms.onAlarm.fire(missed)
  await setImmediate()
  assert.equal(alarms.get('phase-end').scheduledTime, 280_000)
  assert.equal(local.timer.loopsCurrent, 2)
  assert.equal(local.timer.stats.completed, 1)
  assert.deepEqual(cues, ['work'])

  // Multiple wakeups can report the same deadline.
  t.mock.timers.tick(55_000)
  chrome.alarms.onAlarm.fire(alarms.get('phase-end'))
  chrome.alarms.onAlarm.fire(missed)
  await setImmediate()
  assert.deepEqual(cues, ['work', 'break'])
  assert.equal(local.timer.isWorkPhase, false)
  t.mock.timers.tick(60_000)
  chrome.alarms.onAlarm.fire(alarms.get('phase-end'))
  await setImmediate()
  assert.equal(alarms.size, 0)
  assert.equal(local.timer.timerRunning, false)
  assert.equal(local.timer.stats.finished, true)
  assert.deepEqual(cues, ['work', 'break', 'complete'])
  assert.equal(notifications.length, 4)
  assert.equal(chrome.storage.sync.set.mock.callCount(), 2)
})

test('worker restart recreates a lost alarm and a later browser startup catches up', async t => {
  const running = { ...DEFAULT_TIMER, timerRunning: true, endsAt: 104_000 }
  const { local, alarms, cues } = fakeChrome(t, { local: { timer: running } })
  await setImmediate()
  assert.equal(alarms.get('phase-end').scheduledTime, 104_000)
  alarms.clear()
  t.mock.timers.tick(10_000)
  chrome.runtime.onStartup.fire()
  await setImmediate()
  assert.equal(local.timer.isWorkPhase, false)
  assert.equal(alarms.get('phase-end').scheduledTime, 704_000)
  assert.deepEqual(cues, ['break'])
})

test('short phases advance without alarm delivery and pause cancels the pending wakeup', async t => {
  const { send, local, sync, alarms, cues } = fakeChrome(t)
  const prefs = { workDuration: 0.8, breakDuration: 0.125, loops: 1 }
  await send('configure', prefs)
  assert.deepEqual(sync.timerSettings, prefs)
  await send('start')
  const stale = alarms.get('phase-end')
  assert.equal(stale.scheduledTime, 100_800)
  t.mock.timers.tick(273)
  await send('pause')
  t.mock.timers.tick(1_000)
  await setImmediate()
  assert.equal(local.timer.remainingTime, 0.527)
  assert.equal(alarms.size, 0)
  assert.deepEqual(cues, [])

  await send('start')
  t.mock.timers.tick(527)
  await setImmediate()
  assert.equal(local.timer.isWorkPhase, false)
  assert.equal(local.timer.endsAt, 101_925)
  assert.equal(alarms.get('phase-end').scheduledTime, 101_925)
  chrome.alarms.onAlarm.fire(stale)
  await setImmediate()
  t.mock.timers.tick(125)
  await setImmediate()
  assert.equal(local.timer.stats.finished, true)
  assert.equal(alarms.size, 0)
  assert.deepEqual(cues, ['break', 'complete'])
})

test('reminders distinguish manual skips from transitions already due', async t => {
  const { send, reminders, notifications } = fakeChrome(t)
  await send('configure', timerSettings)
  await send('start')
  assert.equal((await send('skip')).timer.manualTransition, 'skip')
  assert.equal((await send('get')).timer.manualTransition, 'skip')
  t.mock.timers.tick(60_000)
  assert.equal((await send('skip')).timer.manualTransition, undefined)
  assert.deepEqual(reminders.map(({ event, manual }) => [event, manual]), [
    ['start', false], ['break', true], ['work', false],
  ])
  assert.equal(reminders[2].title, notifications[2].title)
  assert.equal(reminders[2].message, notifications[2].message)
  assert.equal((await send('stop')).timer.manualTransition, 'stop')
  assert.equal((await send('start')).timer.manualTransition, undefined)
  assert.equal((await send('pause')).timer.manualTransition, undefined)
})

test('concurrent controls serialize, invalid commands recover and stale alarms cannot restart a pause', async t => {
  const { send, local, alarms, cues } = fakeChrome(t, { local: { goals: ['keep me'] } })
  assert.equal(chrome.runtime.onMessage.fire({ target: 'audio' }), false)
  const [start, rejected, away, paused] = await Promise.all([
    send('start'), send('configure', timerSettings), send('away'), send('distracted'),
  ])
  assert.equal(start.timer.timerRunning, true)
  assert.match(rejected.error, /Pause/)
  assert.equal(away.timer.stats.away, 1)
  assert.equal(paused.timer.stats.distractions, 1)
  assert.equal(paused.timer.stats.away, 1)
  assert.equal(alarms.size, 0)
  t.mock.timers.tick(3_600_000)
  chrome.alarms.onAlarm.fire({ name: 'phase-end' })
  await setImmediate()
  assert.deepEqual(local.timer, paused.timer)
  await send('start')
  await send('skip')
  assert.equal(alarms.get('phase-end').scheduledTime, Date.now() + 600_000)
  await send('reset')
  assert.deepEqual(cues, ['away', 'distracted', 'break', 'reset'])
  assert.deepEqual(local.timer, DEFAULT_TIMER)
  assert.deepEqual(local.goals, ['keep me'])
  assert.equal(alarms.size, 0)
})

test('synced preferences wait until idle and opening the popup never resets a running alarm', async t => {
  const { send, sync, local, alarms } = fakeChrome(t)
  await send('start')
  const original = alarms.get('phase-end')
  sync.timerSettings = timerSettings
  chrome.storage.onChanged.fire({ timerSettings: { newValue: timerSettings } }, 'sync')
  t.mock.timers.tick(1_000)
  const result = await send('get')
  assert.equal(result.timer.workDuration, DEFAULT_TIMER.workDuration)
  assert.equal(alarms.get('phase-end'), original)
  assert.equal(chrome.storage.local.set.mock.callCount(), 2)
  await send('stop')
  assert.equal(local.timer.workDuration, timerSettings.workDuration)
})

test('synced changes preserve the final summary until the next session', async t => {
  const { send, local, sync } = fakeChrome(t, { sync: { timerSettings } })
  await send('start')
  sync.timerSettings = { ...timerSettings, loops: 5 }
  t.mock.timers.tick(240_000)
  await send('get')
  await send('get')
  assert.equal(local.timer.stats.completed, 2)
  assert.equal(local.timer.loops, 2)
  await send('start')
  assert.equal(local.timer.loops, 5)
  assert.equal(local.timer.stats.completed, 0)
})

test('denied desktop notifications do not interfere with phase transitions or controls', async t => {
  const { send, alarms, cues } = fakeChrome(t)
  const warn = t.mock.method(console, 'warn', () => {})
  chrome.notifications.create = async () => { throw new Error('Permission denied') }
  await send('start')
  await send('skip')
  assert.deepEqual(cues, ['break'])
  assert.equal(alarms.size, 1)
  assert.equal((await send('pause')).timer.timerRunning, false)
  assert.equal(alarms.size, 0)
  assert.equal(warn.mock.callCount(), 3)
})
