import assert from 'node:assert/strict'
import test from 'node:test'
import {readPose} from '../../src/camera/pose.ts'
import {createTracker} from '../../src/camera/tracking.ts'

// Vary camera pitch and resting eye position while preserving the same
// movements relative to the screen. The head is still within each run.
function camera(pitch, scoreOffset, irisOffset) {
  const angle = pitch * Math.PI / 180
  const data = [1,0,0,0,0,Math.cos(angle),Math.sin(angle),0,0,-Math.sin(angle),Math.cos(angle),0,0,0,0,1]
  function frame(up, left, right) {
    const points = [{}, {x:.5, y:.5}]
    const categories = []
    for (const [side, iris, a, b, x, shift] of [
      ['Left',473,362,263,.56,left], ['Right',468,33,133,.44,right],
    ]) {
      const y = .45 + .03 * (shift + irisOffset)
      points[a] = {x:x - .04, y:.45}
      points[b] = {x:x + .04, y:.45}
      points[iris] = {x, y}
      points[iris + 2] = {x, y:y - .015}
      points[iris + 4] = {x, y:y + .015}
      categories.push({categoryName:'eyeLookUp' + side, score:up + scoreOffset})
    }
    return {faceLandmarks:[points], facialTransformationMatrixes:[{data}], faceBlendshapes:[{categories}]}
  }
  const center = frame(.17, -.19, -.18)
  const top = frame(.22, -.22, -.21)
  const dip = frame(.24, -.22, -.22)
  const above = frame(.30, -.24, -.25)
  const rest = readPose(center)
  const baseline = {...rest, eyes:{
    closed:{...rest, closed:.9}, down:{...rest, down:.4}, top:readPose(top), up:readPose(above),
  }}
  return {baseline, center, top, dip, above}
}

test('without calibration, a modest rise at the screen edge is distinct from a clear upward glance', () => {
  const {dip, above} = camera(0, 0, 0)
  for (const sensitivity of ['balanced', 'strict']) {
    const track = createTracker()
    const options = {sensitivity, handwritten:false}
    for (let t = 0; t < 25_000; t += 200) {
      const result = track(t < 12_000 ? dip : above, t, options)
      if (t < 12_000) assert.equal(result.status, 'Facing screen')
      if (t >= 13_000) assert.equal(result.status, 'Looking up')
      if (t >= 23_000) assert.equal(result.reminders, 1)
    }
  }
})

for (const [height, profile] of [['high', camera(16, 0, 0)], ['low', camera(-13, .13, -.06)]]) {
  const {baseline, center, top, dip, above} = profile
  for (const sensitivity of ['balanced', 'strict']) {
    const options = {sensitivity, baseline, handwritten:false}
    test(`${height} camera, ${sensitivity} keeps the top edge focused and cancels a pending reminder on return`, () => {
      for (const [start, target] of [[top, top], [dip, top], [above, center], [above, top]]) {
        const track = createTracker()
        for (let t = 0; t <= 23_000; t += 200) {
          const frame = t < 10_200 ? start : target
          const result = track(frame, t, options)
          assert.equal(result.reminders, 0)
          if (start !== above || t >= 11_200) assert.equal(result.status, 'Facing screen')
        }
      }
    })

    test(`${height} camera, ${sensitivity} alerts once for a sustained upward look with a short noisy burst`, () => {
      for (const burst of [5000, 10_200]) {
        const track = createTracker()
        const alerts = []
        for (let t = 0; t <= 15_000; t += 200) {
          const noisy = t >= burst && t < burst + 1000
          const result = track(noisy ? dip : above, t, options)
          if (result.notify) {
            assert.ok(!noisy, 'Wait for fresh above-screen evidence before notifying')
            alerts.push(t)
          }
        }
        assert.equal(alerts.length, 1)
        assert.ok(alerts[0] >= 10_000)
      }
    })

    test(`${height} camera, ${sensitivity} counts consecutive on-screen readings separately from borderline ones`, () => {
      const track = createTracker()
      for (let t = 0; t <= 14_000; t += 200) {
        const interrupted = t >= 9600 && t < 10_600
        const result = track(interrupted ? (t < 10_200 ? dip : center) : above, t, options)
        if (interrupted) assert.equal(result.notify, false)
        if (t >= 11_000) assert.equal(result.reminders, 1)
      }
    })
  }
}
