import assert from 'node:assert/strict'
import test from 'node:test'
import {createTracker} from '../../../../src/camera/tracking/tracker.ts'
import {closed, down, face, left, missing, right, sensitivities} from '../fixtures.mjs'

test('all modes require 30 seconds without a face or 10 seconds visibly looking away', () => {
    for (const sensitivity of sensitivities) {
        const track = createTracker()
        const sample = (frame, t) => track(frame, t * 1000, {sensitivity, handwritten: false})
        const away = face({x: .9})
        assert.equal(sample(away, 0).status, 'Off center')
        for (let t = 1; t < 10; t++) assert.equal(sample(away, t).notify, false)
        for (let t = 10; t <= 45; t++) {
            const frame = sample(missing, t)
            assert.equal(frame.status, 'No face detected')
            assert.equal(frame.awaySeconds, t - 10)
            assert.equal(frame.notify, t === 40)
            assert.equal(frame.alert, t >= 40 ? 'missing' : undefined)
        }
        // The same uninterrupted absence only sends one popup, even as the face reappears.
        for (let t = 46; t <= 58; t++) assert.equal(sample(away, t).reminders, 1)
        assert.equal(sample(face(), 59).alert, undefined)
        for (let t = 60; t < 89; t++) assert.equal(sample(missing, t).notify, false)
        for (let t = 89; t <= 101; t++) {
            const frame = sample(away, t)
            assert.equal(frame.awaySeconds, t - 89)
            assert.equal(frame.notify, t === 99)
            assert.equal(frame.alert, t >= 99 ? 'away' : undefined)
        }
        assert.equal(sample(face(), 102).reminders, 2)
    }
})

test('custom delays work independently during tracking and ignore camera gaps', () => {
    const options = {sensitivity: 'strict', handwritten: false, reminderDelays: {away: 1.5, missing: 3}}
    const track = createTracker()
    const turn = face({yaw: 45})
    track(turn, 0, options)
    assert.equal(track(turn, 1499, options).notify, false)
    const glance = track(turn, 1500, options)
    assert.equal(glance.notify, true)
    assert.equal(glance.alertAfter, 1.5)
    options.reminderDelays = {away: 10, missing: 3}
    assert.equal(track(turn, 1600, options).alertAfter, 1.5)
    assert.equal(track(face(), 1800, options).alert, undefined)
    track(missing, 2000, options)
    // A suspended feed starts a fresh interval when frames resume.
    assert.equal(track(missing, 6000, options).notify, false)
    assert.equal(track(missing, 8000, options).notify, false)
    assert.equal(track(missing, 9000, options).notify, true)
})

test('after a camera gap, head turns count immediately but eye movements need a sustained look', () => {
    for (const [pose, status] of [
        [{yaw: 34}, 'Looking sideways'], [{yaw: -85}, 'Looking sideways'],
        [{pitch: 23}, 'Looking down'], [{pitch: -28}, 'Looking up'],
        [{eyes: left}, 'Looking sideways'], [{eyes: right}, 'Looking sideways'],
        [{eyes: down}, 'Looking down'], [{eyes: closed}, 'Eyes closed'],
        [{eyes: {eyeLookUpLeft: .8, eyeLookUpRight: .6}}, 'Looking up'],
    ]) {
        const sample = createTracker()
        const look = face(pose)
        const dwell = pose.eyes ? 600 : 0
        sample(face(), 0)
        assert.equal(sample(look, 1000).percent, 100)
        // Resume after a four-second gap. Only time observed after resuming counts.
        for (let elapsed = 0; elapsed <= 11_000; elapsed += 200) {
            const result = sample(look, 5000 + elapsed)
            assert.equal(result.status, elapsed < dwell ? 'Facing screen' : status, status)
            assert.equal(result.notify, elapsed === dwell + 10_000, status)
        }
        const back = sample(face(), 16_200)
        assert.ok(back.percent < 15)
        assert.equal(back.status, 'Facing screen')
        assert.equal(back.awaySeconds, 0)
    }

    // Both eyes must agree, even when one eye gives a strong signal.
    const sample = createTracker()
    const oneEye = face({eyes: {eyeBlinkRight: .95, eyeLookDownLeft: .9, eyeLookInLeft: .8}})
    for (let t = 0; t <= 1200; t += 200) assert.equal(sample(oneEye, t).status, 'Facing screen')
})

test('sensitivity sets head and eye thresholds and how long a glance or eye closure must last', () => {
    const defaults = createTracker()
    assert.equal(defaults(face({yaw: 22}), 0).status, 'Facing screen')
    assert.equal(defaults(face({yaw: 32}), 200).status, 'Looking sideways')

    const thresholds = {
        strict: [21, 15, .29, .57, 400],
        balanced: [26, 21, .40, .67, 600],
        relaxed: [48, 36, .80, .85, 4000],
    }
    for (const sensitivity of sensitivities) {
        const [yaw, pitch, gaze, blink, dwell] = thresholds[sensitivity]
        const options = {sensitivity, handwritten: false}
        const head = createTracker()
        assert.equal(head(face({yaw: yaw - 1, pitch: pitch - 1}), 0, options).status, 'Facing screen', sensitivity)
        assert.equal(head(face({yaw}), 200, options).status, 'Looking sideways', sensitivity)
        assert.equal(head(face({pitch: pitch + 1}), 400, options).status, 'Looking down', sensitivity)

        for (const [signal, threshold, status] of [['left', gaze, 'Looking sideways'], ['blink', blink, 'Eyes closed']]) {
            const sample = createTracker()
            const weak = face({[signal]: threshold - .01})
            const strong = face({[signal]: threshold})
            const start = dwell + 200
            for (let t = 0; t < start; t += 200) assert.equal(sample(weak, t, options).status, 'Facing screen', sensitivity)
            for (let t = 0; t <= dwell; t += 200) {
                assert.equal(sample(strong, start + t, options).status, t === dwell ? status : 'Facing screen', sensitivity)
            }
        }
    }
})
