import assert from 'node:assert/strict'
import test from 'node:test'
import {readPose} from '../../../../src/camera/tracking/pose.ts'
import {createTracker} from '../../../../src/camera/tracking/tracker.ts'
import {closed, face, left, missing} from '../fixtures.mjs'

const rest = face({up: .12})
const up = face({up: .91})
const blink = face({up: .05, blink: .92})

test('a blink or low reading on the reminder deadline waits for evidence that the glance continues', () => {
    for (const noise of [blink, rest]) {
        for (const next of [up, rest]) {
            const track = createTracker()
            for (let t = 0; t < 10_600; t += 200) assert.equal(track(up, t).notify, false)
            const pending = track(noise, 10_600)
            assert.equal(pending.status, 'Looking up')
            assert.equal(pending.notify, false)
            const result = track(next, 10_800)
            assert.equal(result.notify, next === up)
            assert.equal(result.status, next === up ? 'Looking up' : 'Facing screen')
            assert.equal(result.awaySeconds, next === up ? 10 : 0)
            assert.equal(track(rest, 11_000).notify, false)
            assert.equal(track(rest, 11_200).alert, undefined)
        }
    }
})

test('one or two blink frames every four seconds preserve a sustained look and its single reminder', () => {
    const side = face({eyes: left})
    const shut = face({eyes: closed})
    for (const [status, frameAt] of [
        ['Looking up', t => t % 4000 >= 3600 ? blink : up],
        ['Looking sideways', t => t > 0 && t % 4000 === 0 ? shut : side],
    ]) {
        const track = createTracker()
        for (let t = 0; t <= 30_000; t += 200) {
            const result = track(frameAt(t), t)
            if (t >= 600) assert.equal(result.status, status)
            assert.equal(result.notify, t === 10_600)
        }
        const returned = track(face(), 30_200)
        assert.equal(returned.status, 'Facing screen')
        assert.equal(returned.alert, undefined)
        assert.equal(returned.reminders, 1)
    }
})

test('a delayed frame, missing face, change of sensitivity or new calibration discards stale eye evidence', () => {
    for (const [frame, time, options] of [
        [up, 2351], [missing, 2200], [up, 2200, {sensitivity: 'relaxed', handwritten: false}],
        [up, 2200, {sensitivity: 'balanced', handwritten: false, baseline: readPose(rest)}],
    ]) {
        const track = createTracker()
        for (let t = 0; t < 2000; t += 200) track(up, t)
        assert.equal(track(rest, 2000).status, 'Looking up')
        assert.equal(track(frame, time, options).status, frame === missing ? 'No face detected' : 'Facing screen')
        assert.equal(track(up, time + 200, options).status, 'Facing screen')
    }
})
