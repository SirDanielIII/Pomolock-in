import assert from 'node:assert/strict'
import test from 'node:test'
import {readCalibration} from '../../src/camera/calibration.ts'
import {readPose, screenPoints} from '../../src/camera/pose.ts'
import {createSample} from '../../src/camera/reference.ts'
import {createTracker} from '../../src/camera/tracking.ts'

// Signed screen coordinates. Each edge is one unit from center, and two
// units represents a look past it. The two eyes shift differently on diagonals.
function camera(pitch) {
  return (x, y, {yaw = 0, closed = false, irisX = x, downNoise = 0} = {}) => {
    const a = pitch * Math.PI / 180, b = yaw * Math.PI / 180
    const {sin, cos} = Math
    const data = [
      cos(b), 0, -sin(b), 0, sin(a)*sin(b), cos(a), sin(a)*cos(b), 0,
      cos(a)*sin(b), -sin(a), cos(a)*cos(b), 0, 0, 0, -30, 1,
    ]
    const points = [{}, {x:.5, y:.5}]
    const categories = []
    const horizontal = x < 0 ? .52 : .62
    for (const [side, iris, start, end, direction] of [['Left',473,362,263,-1], ['Right',468,33,133,1]]) {
      const cx = .5 - direction * .07
      const offset = -.17 + pitch * .002 + y * .06 + x * direction * .022 + downNoise * .4
      points[start] = {x:cx - .04, y:.5}
      points[end] = {x:cx + .04, y:.5}
      points[iris] = {x:cx - irisX * .012, y:.5 + offset * .03}
      points[iris + 2] = {y:points[iris].y - .015}
      points[iris + 4] = {y:points[iris].y + .015}
      const scores = {
        eyeBlink:closed ? .94 : .1, eyeLookUp:.14 + Math.max(0, -y) * .09,
        eyeLookDown:.07 + Math.max(0, y) * .13 + downNoise,
        [x * direction > 0 ? 'eyeLookOut' : 'eyeLookIn']:Math.min(.9, Math.abs(x) * horizontal),
      }
      for (const [name, score] of Object.entries(scores)) categories.push({categoryName:name + side, score})
    }
    return {faceLandmarks:[points], facialTransformationMatrixes:[{data}], faceBlendshapes:[{categories}]}
  }
}

const targets = {
  top:[0,-1], up:[0,-2], bottom:[0,1], topLeft:[-1,-1], topRight:[1,-1],
  middleLeft:[-1,0], middleRight:[1,0], bottomLeft:[-1,1], bottomRight:[1,1],
}

function capture(target, baseline, frame) {
  const collect = createSample(target, baseline)
  for (let ms = 0; ms < 4000; ms += 200) collect(frame, ms)
  return collect(frame, 4000)
}

function profile(frame) {
  const eyes = {closed:readPose(frame(0, 0, {closed:true})), down:readPose(frame(0, 2))}
  const baseline = {...readPose(frame(0, 0)), eyes}
  for (const [target, coords] of Object.entries(targets)) {
    const {sample, message} = capture(target, baseline, frame(...coords))
    assert.ok(sample, target + ' — ' + message)
    eyes[target] = sample
  }
  return baseline
}

const restore = baseline => readCalibration(JSON.parse(JSON.stringify({version:1, ...baseline})))

function status(frame, baseline, sensitivity = 'balanced') {
  const track = createTracker()
  const options = {sensitivity, baseline, handwritten:false}
  for (let ms = 0; ms < 1600; ms += 200) track(frame, ms, options)
  return track(frame, 1600, options).status
}

test('edge samples reject reversed sides, head turns and a missing iris during capture and reload', () => {
  const frame = camera(0)
  const baseline = profile(frame)
  for (const target of ['middleLeft','middleRight','bottomLeft','bottomRight']) {
    const [x,y] = targets[target]
    const incomplete = frame(x, y)
    incomplete.faceLandmarks[0][473] = undefined
    for (const bad of [frame(-x, y), frame(x, y, {yaw:30}), incomplete]) {
      assert.equal(capture(target, baseline, bad).sample, undefined)
      assert.equal(restore({...baseline, eyes:{...baseline.eyes, [target]:readPose(bad)}}), undefined)
    }
  }
  baseline.eyes.middleLeft.irisX = 1.1
  assert.equal(restore(baseline), undefined)
})

test('skipping one side leaves the opposite side usable without silently extending its protection', () => {
  const frame = camera(0)
  const baseline = profile(frame)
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
    assert.equal(status(frame(2*x, -1), legacy), 'Looking sideways')
  }
})

test('a small iris overshoot past a saturated sideways score triggers one reminder', () => {
  const frame = camera(0)
  const baseline = profile(frame)
  for (const x of [-1, 1]) {
    const track = createTracker()
    const options = {sensitivity:'balanced', baseline, handwritten:false}
    const edge = frame(x, 0, {irisX:x * 1.1})
    const beyond = frame(x, 0, {irisX:x * 1.2})
    for (let t = 0; t <= 36_000; t += 200) {
      const away = t >= 12_000 && t < 24_000
      const result = track(away ? beyond : edge, t, options)
      if (t % 12_000 >= 1000) assert.equal(result.status, away ? 'Looking sideways' : 'Facing screen')
      assert.equal(result.notify, t === 22_600)
      assert.equal(result.reminders, t >= 22_600 ? 1 : 0)
    }
  }
})

test('the sideways boundary follows the measured slope between the middle and corner', () => {
  const frame = camera(0)
  for (const x of [-1, 1]) {
    const baseline = profile(frame)
    const key = x < 0 ? 'bottomLeft' : 'bottomRight'
    baseline.eyes[key] = capture(key, baseline, frame(x * 1.25, 1)).sample
    const saved = restore(baseline)
    assert.ok(saved?.eyes[key])
    const half = x * 1.125
    assert.equal(status(frame(half, .5), saved), 'Facing screen')
    assert.equal(status(frame(half, .5, {irisX:x * 1.35}), saved), 'Looking sideways')
    assert.equal(status(frame(x * 1.3, .5), saved), 'Looking sideways')
  }
})

test('a lower corner can sit below bottom center without excusing a look past it', () => {
  const frame = camera(0)
  for (const x of [-1, 1]) {
    const baseline = profile(frame)
    const key = x < 0 ? 'bottomLeft' : 'bottomRight'
    baseline.eyes[key] = capture(key, baseline, frame(x, 1.75)).sample
    const saved = restore(baseline)
    assert.ok(saved?.eyes[key])
    for (const mode of ['balanced','strict']) {
      assert.equal(status(frame(x, 1.75), saved, mode), 'Facing screen')
      assert.notEqual(status(frame(x, 2), saved, mode), 'Facing screen')
      assert.notEqual(status(frame(x, -2), saved, mode), 'Facing screen')
      assert.equal(status(frame(0, 2), saved, mode), 'Looking down')
    }
  }
})

for (const pitch of [-13, 16]) {
  test('the saved grid follows a camera at ' + pitch + '° without hiding distractions', () => {
    const frame = camera(pitch)
    const baseline = profile(frame)
    const saved = restore(baseline)
    assert.deepEqual(saved, baseline)
    assert.equal(screenPoints(saved), 9)
    for (const sensitivity of ['balanced','strict']) {
      const check = (x, y, expected, options) => assert.equal(
        status(frame(x, y, options), saved, sensitivity), expected, sensitivity + ' at ' + [x,y])
      for (const x of [-1,0,1]) {
        for (const y of [-1,0,1]) check(x, y, 'Facing screen')
      }
      check(-1, 1, 'Looking sideways', {yaw:-35})
      check(1, 0, 'Eyes closed', {closed:true})
      check(0, 2, 'Looking down')
      check(0, -2, 'Looking up')
      for (const x of [-1,1]) {
        check(x, 1, 'Facing screen', {downNoise:.04})
        check(x, 1, 'Looking sideways', {downNoise:.04, irisX:1.2*x})
        check(2*x, 0, 'Looking sideways')
        // The sideways score can saturate before the iris reaches its limit.
        check(x, 0, 'Looking sideways', {irisX:2*x})
        for (const y of [-.5,.5]) check(x, y, 'Facing screen')
      }
    }
  })
}
