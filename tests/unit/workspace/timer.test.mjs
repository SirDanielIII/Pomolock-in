import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DEFAULT_TIMER, durationMinutes, migrateTimer, remainingSeconds, transition} from '../../../src/timer/model.ts'

const settings = {workDuration: 120, breakDuration: 60, loops: 3}
const idle = transition(DEFAULT_TIMER, {action: 'configure', ...settings}, 0).timer
const running = transition(idle, {action: 'start'}, 0).timer

test('delayed wake catches up from original deadlines and notifies only the current phase', () => {
    const {timer, event} = transition(running, {action: 'get'}, 370_000)
    assert.equal(event, 'work')
    assert.equal(timer.stats.completed, 2)
    assert.equal(timer.loopsCurrent, 3)
    assert.equal(timer.endsAt, 480_000)
    assert.equal(remainingSeconds(timer, 370_000), 110)
    assert.equal(remainingSeconds(timer, 500_000), 0)

    const finalBreak = transition(timer, {action: 'get'}, 480_000)
    assert.equal(finalBreak.event, 'break')
    assert.equal(finalBreak.timer.stats.completed, 3)
    assert.equal(finalBreak.timer.endsAt, 540_000)
    const completed = transition(finalBreak.timer, {action: 'get'}, 540_000)
    assert.equal(completed.event, 'complete')
    assert.equal(completed.timer.timerRunning, false)
    assert.equal(completed.timer.endsAt, null)
    assert.equal(completed.timer.stats.finished, true)
    assert.deepEqual(transition(running, {action: 'get'}, 86_400_000), completed)
    assert.deepEqual(transition(completed.timer, {action: 'start'}, 0).timer, running)
})

test('decimal minutes survive sync and a paused break resumes on the exact millisecond', () => {
    const prefs = {workDuration: 0.03 * 60, breakDuration: 0.0075 * 60, loops: 2}
    const configured = transition(idle, {action: 'configure', ...prefs}).timer
    assert.deepEqual(migrateTimer(prefs), configured)
    assert.equal(durationMinutes(configured.workDuration), 0.03)
    assert.equal(durationMinutes(configured.breakDuration), 0.0075)
    assert.equal(remainingSeconds(configured), 2)
    const started = transition(configured, {action: 'start'}, 1_000).timer
    assert.equal(started.endsAt, 2_800)
    const rest = transition(started, {action: 'get'}, 2_827)
    assert.equal(rest.event, 'break')
    assert.equal(rest.timer.endsAt, 3_250)
    assert.equal(remainingSeconds(rest.timer, 3_249), 1)
    const paused = transition(rest.timer, {action: 'pause'}, 2_827).timer
    assert.equal(paused.isWorkPhase, false)
    assert.equal(paused.remainingTime, 0.423)
    assert.equal(remainingSeconds(paused, 9_000), 1)
    assert.equal(paused.endsAt, null)
    assert.equal(transition(paused, {action: 'skip'}, 9_000).timer, paused)
    const resumed = transition(paused, {action: 'start'}, 10_000).timer
    assert.equal(resumed.endsAt, 10_423)
    assert.equal(transition(resumed, {action: 'start'}, 10_100).timer, resumed)
    const second = transition(resumed, {action: 'get'}, 10_423)
    assert.equal(second.event, 'work')
    assert.equal(second.timer.loopsCurrent, 2)
    assert.equal(second.timer.endsAt, 12_223)
    const done = transition(started, {action: 'get'}, 5_500)
    assert.equal(done.event, 'complete')
    assert.equal(done.timer.stats.completed, 2)
})

test('skip moves immediately, excludes unfinished blocks, and respects the final break', () => {
    const skip = {action: 'skip'}
    const skippedWork = transition(running, skip, 10_000)
    assert.equal(skippedWork.event, 'break')
    assert.equal(skippedWork.timer.endsAt, 70_000)
    assert.equal(skippedWork.timer.stats.completed, 0)
    const skippedBreak = transition(skippedWork.timer, skip, 13_000)
    assert.equal(skippedBreak.timer.loopsCurrent, 2)
    assert.equal(skippedBreak.timer.endsAt, 133_000)
    const last = transition(skippedBreak.timer, {action: 'get'}, 313_000)
    assert.equal(last.timer.stats.completed, 2)
    assert.equal(transition(last.timer, skip, 314_000).event, 'complete')
    assert.equal(transition(running, skip, 120_000).event, 'break')
})

test('camera alerts count only in focus, site distractions pause once, and stop preserves settings', () => {
    const away = transition(running, {action: 'away'}, 5_000)
    assert.equal(away.event, 'away')
    assert.equal(away.timer.stats.away, 1)
    assert.equal(away.timer.endsAt, running.endsAt)
    const distracted = transition(away.timer, {action: 'distracted'}, 6_000)
    assert.equal(distracted.event, 'distracted')
    assert.equal(distracted.timer.stats.distractions, 1)
    assert.equal(distracted.timer.remainingTime, 114)
    assert.equal(distracted.timer.timerRunning, false)
    const onBreak = transition(running, {action: 'get'}, 121_000).timer
    for (const timer of [idle, distracted.timer, onBreak]) {
        assert.deepEqual(transition(timer, {action: 'away'}, 122_000), {timer, event: undefined})
        assert.deepEqual(transition(timer, {action: 'distracted'}, 122_000), {timer, event: undefined})
    }
    assert.deepEqual(transition(distracted.timer, {action: 'stop'}).timer, idle)
    assert.deepEqual(transition(onBreak, {action: 'reset'}, 123_000).timer, DEFAULT_TIMER)
})

test('invalid settings never produce a non-advancing deadline or modify a running session', () => {
    const configure = {action: 'configure', ...settings}
    assert.throws(() => transition(running, configure, 5_000), /Pause/)
    for (const key of ['workDuration', 'breakDuration']) {
        for (const value of [0, -0.1, '60', NaN, Infinity]) {
            assert.throws(() => transition(idle, {...configure, [key]: value}), /greater than zero/)
        }
    }
    for (const loops of [-1, 0, 0.5, 1.25, Infinity]) {
        assert.throws(() => transition(idle, {...configure, loops}), /whole/)
    }
    assert.deepEqual(migrateTimer({loops: 0, workDuration: -1, remainingTime: NaN}), DEFAULT_TIMER)
})

test('migration resumes a legacy paused break or pending skip on its original cycle', () => {
    const old = {...settings, loopsCurrent: 2, isWorkPhase: false, remainingTime: 45, timerRunning: false}
    const paused = migrateTimer(old, 1_000)
    assert.equal(paused.endsAt, null)
    assert.equal(paused.remainingTime, 45)
    assert.equal(paused.isWorkPhase, false)
    assert.equal(paused.loopsCurrent, 2)

    const skipping = migrateTimer({...old, remainingTime: 0, timerRunning: true}, 1_000)
    const next = transition(skipping, {action: 'get'}, 1_000)
    assert.equal(next.timer.loopsCurrent, 3)
    assert.equal(next.timer.endsAt, 121_000)
})
