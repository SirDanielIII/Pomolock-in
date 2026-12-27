import assert from 'node:assert/strict'
import test from 'node:test'
import {readCalibration} from '../../../../src/camera/tracking/calibration.ts'
import {readPose, screenPoints} from '../../../../src/camera/tracking/pose.ts'
import {createTracker} from '../../../../src/camera/tracking/tracker.ts'
import {captureSample, face, landmark, setIris} from '../fixtures.mjs'

// Signed screen coordinates. Each edge is one unit from center, and two
// units represents a look past it. The two eyes shift differently on diagonals.
function frame(x, y, {yaw = 0, closed = false} = {}) {
    const sample = face({
        yaw, blink: closed ? .94 : .1,
        up: .14 + Math.max(0, -y) * .09,
        down: .07 + Math.max(0, y) * .13,
        left: Math.min(.9, Math.max(0, -x) * .52),
        right: Math.min(.9, Math.max(0, x) * .62),
    })
    const points = sample.faceLandmarks[0]
    for (const [iris, start, end, direction] of [[473, 362, 263, -1], [468, 33, 133, 1]]) {
        const cx = .5 - direction * .07
        const offset = -.17 + y * .06 + x * direction * .022
        points[start] = landmark(cx - .04, .5)
        points[end] = landmark(cx + .04, .5)
        setIris(points, iris, cx - x * .012, .5 + offset * .03, .015)
    }
    return sample
}

const targets = {
    top: [0, -1], up: [0, -2], bottom: [0, 1], topLeft: [-1, -1], topRight: [1, -1],
    middleLeft: [-1, 0], middleRight: [1, 0], bottomLeft: [-1, 1], bottomRight: [1, 1],
}

function profile() {
    const eyes = {closed: readPose(frame(0, 0, {closed: true})), down: readPose(frame(0, 2))}
    const baseline = {...readPose(frame(0, 0)), eyes}
    for (const [target, coords] of Object.entries(targets)) {
        const {sample, message} = captureSample(target, baseline, frame(...coords))
        assert.ok(sample, target + ' — ' + message)
        eyes[target] = sample
    }
    return baseline
}

const restore = baseline => readCalibration(JSON.parse(JSON.stringify({version: 1, ...baseline})))

function status(frame, baseline) {
    const track = createTracker()
    const options = {sensitivity: 'balanced', baseline, handwritten: false}
    for (let ms = 0; ms < 1600; ms += 200) track(frame, ms, options)
    return track(frame, 1600, options).status
}

test('edge samples reject reversed sides, head turns and a missing iris during capture and reload', () => {
    const baseline = profile()
    for (const target of ['middleLeft', 'middleRight', 'bottomLeft', 'bottomRight']) {
        const [x, y] = targets[target]
        const incomplete = frame(x, y)
        incomplete.faceLandmarks[0][473] = undefined
        for (const bad of [frame(-x, y), frame(x, y, {yaw: 30}), incomplete]) {
            assert.equal(captureSample(target, baseline, bad).sample, undefined)
            assert.equal(restore({...baseline, eyes: {...baseline.eyes, [target]: readPose(bad)}}), undefined)
        }
    }
    baseline.eyes.middleLeft.irisX = 1.1
    assert.equal(restore(baseline), undefined)
})

test('skipping one side leaves the opposite side usable without silently extending its protection', () => {
    const baseline = profile()
    delete baseline.eyes.middleRight
    delete baseline.eyes.bottomRight
    const saved = restore(baseline)
    assert.deepEqual(saved, baseline)
    assert.equal(screenPoints(saved), 7)
    assert.equal(status(frame(-1, 0), saved), 'Facing screen')
    assert.equal(status(frame(1, 0), saved), 'Looking sideways')
    // Older profiles lack horizontal iris measurements and the four new dots.
    delete baseline.eyes.middleLeft
    delete baseline.eyes.bottomLeft
    delete baseline.irisX
    for (const sample of Object.values(baseline.eyes)) delete sample.irisX
    const legacy = restore(baseline)
    assert.deepEqual(legacy, baseline)
    assert.equal(screenPoints(legacy), 5)
    for (const x of [-1, 1]) {
        assert.equal(status(frame(x, -1), legacy), 'Facing screen')
        assert.equal(status(frame(x, 0), legacy), 'Looking sideways')
        assert.equal(status(frame(2 * x, -1), legacy), 'Looking sideways')
    }
})
