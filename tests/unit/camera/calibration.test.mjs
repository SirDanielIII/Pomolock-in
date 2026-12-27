import assert from 'node:assert/strict'
import test from 'node:test'
import {readCalibration} from '../../../src/camera/tracking/calibration.ts'
import {createGuide} from '../../../src/camera/guide/guide.ts'
import {createCalibration, readPose} from '../../../src/camera/tracking/pose.ts'
import {createTracker} from '../../../src/camera/tracking/tracker.ts'
import {captureSample, closed, face, left, missing, right, sensitivities} from './fixtures.mjs'

const singleScreenModes = sensitivities.filter(mode => mode !== 'relaxed')

// A narrow gap between the eyelids makes downward and closed-eye samples similar.
const neutral = {gap: .095, blink: .24, down: .15}
const shutLids = {gap: .038, blink: .46, down: .32}
const lowered = {gap: .062, blink: .38, down: .28}

function capture(target, baseline, frame, closed) {
    return captureSample(target, baseline, frame, {closed, before: missing}).sample
}

function followGuide(guide, frames, rest) {
    let view
    for (let t = 0; t < 150_000; t += 200) {
        const frame = frames[view?.dot ?? view?.title] ?? rest
        view = guide.read(frame, t)
        if (view.kind === 'review') return view
        if (view.kind === 'retry' && view.canSkip && frame === missing) {
            guide.skipSideDot()
            continue
        }
        assert.equal(view.kind, 'running', view.message)
    }
    assert.fail('Guide did not reach review')
}

function failedChecks(scores) {
    return new Set(scores.filter(s => s.advice).map(s => s.title))
}

test('saved references round-trip through Chrome JSON, including unavailable iris signals', () => {
    const reference = {
        ...readPose(face(neutral)),
        eyes: {closed: readPose(face(shutLids)), down: readPose(face(lowered))},
        monitors: [readPose(face({yaw: -37})), readPose(face({yaw: 38}))],
    }
    const stored = JSON.parse(JSON.stringify({version: 1, ...reference}))
    assert.equal(stored.eyes.closed.leftIrisY, null)
    assert.deepEqual(readCalibration(stored), reference)
    for (const invalid of [null, {...stored, version: 2}, {...stored, yaw: '1'}, {...stored, x: 1},
        {...stored, eyes: {closed: stored.eyes.closed}}, {...stored, monitors: [null]},
        {...stored, monitors: [{...stored.monitors[0], pitch: Infinity}]},
        {...stored, monitors: [stored.monitors[0], stored.monitors[0]]}]) {
        assert.equal(readCalibration(invalid), undefined)
    }
})

test('guided eye tuning compensates for laptop tilt, checks fresh movements and leaves the original calibration alone', () => {
    const pitch = 22
    const rest = face({pitch, ...neutral})
    const shut = face({pitch, ...shutLids})
    const glance = face({pitch, ...lowered})
    const turn = face({pitch, yaw: 37})
    const dots = {
        top: face({pitch, up: .2}), bottom: face({pitch, gap: .09, blink: .26, down: .19}),
        topLeft: face({pitch, left: .32, up: .2}), topRight: face({pitch, right: .32, up: .2}),
        middleLeft: face({pitch, left: .32, down: .15}), middleRight: face({pitch, right: .32, down: .15}),
        bottomLeft: face({pitch, left: .32, down: .19}), bottomRight: face({pitch, right: .32, down: .19}),
    }
    const frames = {
        ...dots, 'Eyes closed': shut, 'Eyes down to the keyboard': glance,
        'Eyes above the screen': face({pitch, up: .36}), 'Eyes closed again': shut,
        'Eyes down again': glance, 'Eyes left': face({pitch, eyes: left}), 'Eyes right': face({pitch, eyes: right}),
        'Eyes up': face({pitch, eyes: {eyeLookUpLeft: .6, eyeLookUpRight: .5}}),
        'Turn your head': turn, 'Tilt your head to write': face({pitch: 49}), 'Move out of view': missing,
    }
    for (const sensitivity of singleScreenModes) {
        const options = {sensitivity, handwritten: sensitivity === 'strict', baseline: readPose(face())}
        const {reference, scores} = followGuide(createGuide(options, 1), frames, rest)
        assert.deepEqual(options.baseline, readPose(face()))
        for (const [dot, frame] of Object.entries(dots)) assert.deepEqual(reference.eyes[dot], readPose(frame), dot)
        assert.deepEqual(readCalibration(JSON.parse(JSON.stringify({version: 1, ...reference}))), reference)
        assert.ok(scores.length)
        assert.deepEqual(failedChecks(scores), new Set())
        assert.equal(createTracker()(rest, 0).status, 'Looking down')
        assert.equal(createTracker()(rest, 0, {...options, baseline: reference}).status, 'Facing screen')
    }

    // Skip a missing dot, then retry one wrong movement without resetting the others.
    const guide = createGuide({sensitivity: 'balanced', handwritten: false}, 1)
    const {reference, scores} = followGuide(guide, {
        ...frames, topLeft: missing, 'Eyes up': face({pitch: pitch - 32}),
        'Eyes right': frames['Eyes left'], 'Turn your head': frames['Eyes right'],
    }, rest)
    assert.equal(reference.eyes.topLeft, undefined)
    assert.ok(reference.eyes.topRight)
    assert.deepEqual(failedChecks(scores), new Set(['Eyes up', 'Eyes right', 'Turn your head']))
    const index = scores.findIndex(s => s.title === 'Eyes up')
    assert.match(scores[index].advice, /head moved/)
    guide.retryCheck(index)
    const retried = followGuide(guide, frames, rest)
    assert.equal(retried.early, false)
    assert.ok(retried.scores.find(s => s.title === 'Eyes up').matched)
    assert.deepEqual(failedChecks(retried.scores), new Set(['Eyes right', 'Turn your head']))
})

test('guided setup lets the user retry bad framing and an unclear eye sample without losing completed steps', () => {
    const guide = createGuide({sensitivity: 'balanced', handwritten: false}, 1)
    const rest = face(neutral)
    guide.read(missing, 0)
    assert.equal(guide.read(face({pitch: 42}), 16_200).kind, 'retry')
    guide.retry()
    let view
    for (let t = 17_000; t <= 24_000; t += 200) view = guide.read(rest, t)
    assert.equal(view.kind, 'retry')
    assert.equal(view.canSkip, false)
    assert.match(view.message, /No clear eye movement/)
    guide.retry()
    for (let t = 25_000; t <= 29_000; t += 200) view = guide.read(face(shutLids), t)
    assert.equal(view.phase, 'Return')
    assert.equal(guide.read(rest, 31_600).title, 'Eyes down to the keyboard')
})

test('the guide checks each monitor separately and only Relaxed accepts all three as focused', () => {
    const options = {sensitivity: 'relaxed', handwritten: false}
    const side = face({yaw: 34})
    const {reference, scores} = followGuide(createGuide(options, 3), {
        'Face screen 2': side, 'Face screen 3': face({yaw: -36}), 'Face the main screen again': side,
        'Turn to screen 2': side, 'Turn to screen 3': side, 'Move out of view': missing,
    }, face())
    assert.equal(reference.monitors.length, 2)
    assert.deepEqual(failedChecks(scores), new Set(['Face the main screen again', 'Turn to screen 3']))
    const track = createTracker()
    const calibrated = {...options, baseline: reference}
    for (const [i, yaw] of [0, -35, 38].entries()) {
        assert.equal(track(face({yaw}), i * 200, calibrated).status, 'Facing screen')
    }
    assert.equal(track(face({yaw: 60}), 600, calibrated).status, 'Looking sideways')
    assert.equal(track(missing, 800, calibrated).status, 'No face detected')
    for (const sensitivity of singleScreenModes) {
        assert.equal(createTracker()(side, 0, {...calibrated, sensitivity}).status, 'Looking sideways')
    }
    assert.equal(capture('monitor', reference, side), undefined)
    assert.equal(capture('monitor', readPose(face()), face({left: .8})), undefined)
})

test('tuning distinguishes closed lids from downward gaze with a small natural opening and low blink scores', () => {
    const rest = face(neutral)
    const shut = face(shutLids)
    const glance = face(lowered)
    const baseline = readPose(rest)
    const closed = capture('closed', baseline, shut)
    const down = capture('down', baseline, glance, closed)
    assert.ok(closed && down)
    const options = {sensitivity: 'balanced', handwritten: false, baseline: {...baseline, eyes: {closed, down}}}
    const track = createTracker()
    const sample = (frame, now, status) => assert.equal(track(frame, now, options).status, status)
    sample(rest, 0, 'Facing screen')
    sample(shut, 200, 'Facing screen')
    sample(rest, 400, 'Facing screen')
    sample(shut, 600, 'Facing screen')
    sample(shut, 1200, 'Eyes closed')
    sample(rest, 1400, 'Facing screen')
    sample(glance, 1600, 'Facing screen')
    sample(glance, 2200, 'Looking down')
    sample(face({gap: .065, blink: .36, down: .229}), 2400, 'Looking down')
    sample(rest, 2600, 'Facing screen')
    assert.equal(capture('closed', baseline, rest), undefined)
    assert.equal(capture('down', baseline, shut, closed), undefined)
    assert.equal(capture('down', baseline, missing, closed), undefined)
})

test('calibration needs three steady seconds and adjusts framing, head and eye offsets', () => {
    const calibrate = createCalibration()
    const natural = face({x: .68, pitch: 21, yaw: 13, eyes: {eyeLookDownLeft: .4, eyeLookDownRight: .43}})
    for (const interruption of [missing, face({pitch: 45}), face({yaw: -55}), face()]) {
        for (let t = 0; t < 3000; t += 200) assert.ok(!calibrate(natural, t).baseline)
        assert.ok(!calibrate(interruption, 3000).baseline)
    }
    for (let t = 5000; t < 8000; t += 200) {
        assert.ok(!calibrate(t === 5600 ? face({x: .68, pitch: 20, yaw: 12, eyes: closed}) : natural, t).baseline)
    }
    const {baseline} = calibrate(natural, 8000)
    assert.ok(baseline)
    const options = {sensitivity: 'balanced', handwritten: false, baseline}
    const sample = createTracker()
    assert.equal(sample(natural, 0, options).status, 'Facing screen')
    assert.equal(sample(natural, 1000, options).status, 'Facing screen')
    assert.equal(sample(face({x: .68, pitch: 45}), 1200, options).status, 'Looking down')
    assert.equal(sample(face({x: .68, yaw: 47}), 1400, options).status, 'Looking sideways')
    for (let t = 0; t <= 3000; t += 200) assert.ok(!calibrate(face({eyes: closed}), t).baseline)
})
