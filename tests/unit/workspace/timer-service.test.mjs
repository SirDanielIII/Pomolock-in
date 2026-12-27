import {test} from 'node:test'
import assert from 'node:assert/strict'
import {setImmediate} from 'node:timers/promises'
import {DEFAULT_TIMER} from '../../../src/timer/model.ts'
import {registerTimer} from '../../../src/background/timer.ts'

function event() {
    let listener
    return {
        addListener(callback) {
            listener = callback
        },
        fire(...args) {
            return listener(...args)
        },
    }
}

function fakeChrome(t, initial = {}) {
    t.mock.timers.enable({apis: ['Date', 'setTimeout'], now: 100_000})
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
        set: async values => {
            Object.assign(data, structuredClone(values))
        },
    })
    const runtime = {onInstalled: event(), onStartup: event(), onMessage: event()}
    const onAlarm = event()
    const onChanged = event()
    globalThis.chrome = {
        storage: {local: area(local), sync: area(sync), onChanged},
        alarms: /** @type {typeof chrome.alarms} */ ({
            onAlarm,
            get: async name => alarms.get(name),
            clear: async name => alarms.delete(name),
            create: async (name, {when}) => {
                alarms.set(name, {name, scheduledTime: when})
            },
        }),
        runtime,
        notifications: {
            create: async (_, notification) => {
                notifications.push(notification)
            }
        },
    }
    t.after(() => {
        delete globalThis.chrome
    })
    registerTimer(cue => {
        cues.push(cue)
    }, (event, title, message, manual) => {
        reminders.push({event, title, message, manual})
    })
    /** @returns {Promise<import('../../../src/timer/model.ts').TimerState>} */
    const send = (action, options = {}) => new Promise((resolve, reject) => {
        const asyncResponse = runtime.onMessage.fire({action, ...options}, {}, ({timer, error}) => {
            if (error !== undefined) reject(new Error(error))
            else resolve(timer)
        })
        assert.equal(asyncResponse, true)
    })
    return {send, local, sync, alarms, notifications, cues, reminders, runtime, onAlarm, onChanged}
}

const timerSettings = {workDuration: 60, breakDuration: 60, loops: 2}

test('upgrade removes v1 polling, imports the in-progress session, syncs only preferences', async t => {
    const {local, sync, alarms, runtime} = fakeChrome(t, {
        sync: {...timerSettings, loopsCurrent: 2, isWorkPhase: false, remainingTime: 12, timerRunning: true},
    })
    alarms.set('alarmGoBrrrr', {name: 'alarmGoBrrrr'})
    runtime.onInstalled.fire()
    await setImmediate()
    assert.deepEqual(sync.timerSettings, timerSettings)
    assert.equal(local.timer.loopsCurrent, 2)
    assert.equal(local.timer.isWorkPhase, false)
    assert.equal(local.timer.endsAt, 112_000)
    assert.equal(alarms.size, 1)
    assert.equal(alarms.get('phase-end').scheduledTime, 112_000)
})

test('worker restart restores missing alarms, catches up after sleep and clears the final deadline', async t => {
    const running = {...DEFAULT_TIMER, ...timerSettings, remainingTime: 60, timerRunning: true, endsAt: 160_000}
    const {local, alarms, cues, notifications, runtime, onAlarm} = fakeChrome(t, {local: {timer: running}})
    await setImmediate()
    assert.equal(alarms.get('phase-end').scheduledTime, 160_000)
    const missed = alarms.get('phase-end')
    alarms.clear()
    t.mock.timers.tick(125_000)
    runtime.onStartup.fire()
    await setImmediate()
    assert.equal(alarms.get('phase-end').scheduledTime, 280_000)
    assert.equal(local.timer.loopsCurrent, 2)
    assert.equal(local.timer.stats.completed, 1)
    assert.deepEqual(cues, ['work'])

    // Multiple wakeups can report the same deadline.
    t.mock.timers.tick(55_000)
    onAlarm.fire(alarms.get('phase-end'))
    onAlarm.fire(missed)
    await setImmediate()
    assert.deepEqual(cues, ['work', 'break'])
    assert.equal(local.timer.isWorkPhase, false)
    t.mock.timers.tick(60_000)
    onAlarm.fire(alarms.get('phase-end'))
    await setImmediate()
    assert.equal(alarms.size, 0)
    assert.equal(local.timer.timerRunning, false)
    assert.equal(local.timer.stats.finished, true)
    assert.deepEqual(cues, ['work', 'break', 'complete'])
    assert.equal(notifications.length, 3)
})

test('short phases advance without alarm delivery and pause cancels the pending wakeup', async t => {
    const {send, local, sync, alarms, cues, onAlarm} = fakeChrome(t)
    const prefs = {workDuration: 0.8, breakDuration: 0.125, loops: 1}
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
    onAlarm.fire(stale)
    await setImmediate()
    t.mock.timers.tick(125)
    await setImmediate()
    assert.equal(local.timer.stats.finished, true)
    assert.equal(alarms.size, 0)
    assert.deepEqual(cues, ['break', 'complete'])
})

test('reminders distinguish manual skips from transitions already due', async t => {
    const {send, reminders, notifications} = fakeChrome(t)
    await send('configure', timerSettings)
    await send('start')
    assert.equal((await send('skip')).manualTransition, 'skip')
    assert.equal((await send('get')).manualTransition, 'skip')
    t.mock.timers.tick(60_000)
    assert.equal((await send('skip')).manualTransition, undefined)
    assert.deepEqual(reminders.map(({event, manual}) => [event, manual]), [
        ['start', false], ['break', true], ['work', false],
    ])
    assert.equal(reminders[2].title, notifications[2].title)
    assert.equal(reminders[2].message, notifications[2].message)
    assert.equal((await send('stop')).manualTransition, 'stop')
    assert.equal((await send('start')).manualTransition, undefined)
    assert.equal((await send('pause')).manualTransition, undefined)
})

test('concurrent controls serialize, invalid commands recover and stale alarms cannot restart a pause', async t => {
    const {send, local, alarms, cues, runtime, onAlarm} = fakeChrome(t, {local: {goals: ['keep me']}})
    assert.equal(runtime.onMessage.fire({target: 'audio'}), false)
    const [start, , away, paused] = await Promise.all([
        send('start'), assert.rejects(send('configure', timerSettings), /Pause/), send('away'), send('distracted'),
    ])
    assert.equal(start.timerRunning, true)
    assert.equal(away.stats.away, 1)
    assert.equal(paused.stats.distractions, 1)
    assert.equal(paused.stats.away, 1)
    assert.equal(alarms.size, 0)
    t.mock.timers.tick(3_600_000)
    onAlarm.fire({name: 'phase-end'})
    await setImmediate()
    assert.deepEqual(local.timer, paused)
    await send('start')
    await send('skip')
    assert.equal(alarms.get('phase-end').scheduledTime, Date.now() + 600_000)
    await send('reset')
    assert.deepEqual(cues, ['away', 'distracted', 'break', 'reset'])
    assert.deepEqual(local.timer, DEFAULT_TIMER)
    assert.deepEqual(local.goals, ['keep me'])
    assert.equal(alarms.size, 0)
})

test('synced preferences preserve the running alarm and final summary until a fresh session', async t => {
    const {send, sync, local, alarms, onChanged} = fakeChrome(t)
    await send('start')
    const original = alarms.get('phase-end')
    sync.timerSettings = timerSettings
    onChanged.fire({timerSettings: {newValue: timerSettings}}, 'sync')
    t.mock.timers.tick(1_000)
    const result = await send('get')
    assert.equal(result.workDuration, DEFAULT_TIMER.workDuration)
    assert.equal(alarms.get('phase-end'), original)
    await send('stop')
    assert.equal(local.timer.workDuration, timerSettings.workDuration)

    // After completion, opening the popup should still show the previous session's summary.
    await send('start')
    sync.timerSettings = {...timerSettings, loops: 5}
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
    const {send, alarms, cues} = fakeChrome(t)
    t.mock.method(console, 'warn', () => {
    })
    chrome.notifications.create = async () => {
        throw new Error('Permission denied')
    }
    await send('start')
    await send('skip')
    assert.deepEqual(cues, ['break'])
    assert.equal(alarms.size, 1)
    assert.equal((await send('pause')).timerRunning, false)
    assert.equal(alarms.size, 0)
})
