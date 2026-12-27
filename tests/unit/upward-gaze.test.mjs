import assert from 'node:assert/strict'
import test from 'node:test'
import {readPose} from '../../src/camera/pose.ts'
import {createTracker} from '../../src/camera/tracking.ts'
import {face, setIris} from './camera-fixtures.mjs'

test('raising the chin can counter a downward eye score without reversing keyboard glances', () => {
  for (const pitch of [-10, 9]) {
    const center = face({pitch, y:.56, gap:.3, down:.12})
    const keyboard = face({pitch, y:.56, gap:.18, down:.43})
    const baseline = {...readPose(center), eyes:{
      closed:readPose(face({pitch, blink:.85})), down:readPose(keyboard),
      bottom:readPose(face({pitch, gap:.24, down:.20})),
    }}
    for (const sensitivity of ['balanced','strict']) {
      const track = createTracker()
      const options = {sensitivity, baseline, handwritten:false}
      let t = 0
      function hold(frame, expected) {
        for (let i = 0; i < 8; i++) track(frame, t += 200, options)
        assert.equal(track(frame, t += 200, options).status, expected)
      }
      const raised = {pitch:pitch - 8, y:.50, gap:.37, down:.38}
      hold(center, 'Facing screen')
      hold(face(raised), 'Looking up')
      hold(face({...raised, pitch:pitch - 16, down:.12, gap:.3}), 'Looking up')
      hold(center, 'Facing screen')
      hold(keyboard, 'Looking down')
      hold(face({...raised, gap:.2}), 'Looking down')
      hold(face({...raised, pitch}), 'Looking down')
      hold(face({...raised, y:.56}), 'Looking down')
      hold(face({...raised, yaw:32}), 'Looking sideways')
      hold(face({...raised, gap:.04, blink:.9}), 'Eyes closed')
      hold(center, 'Facing screen')
    }
  }
})

// Vary camera pitch and resting eye position while preserving the same
// movements relative to the screen. The head is still within each run.
function camera(pitch, scoreOffset, irisOffset) {
  function frame(up, left, right) {
    const result = face({pitch, up:up + scoreOffset})
    const points = result.faceLandmarks[0]
    for (const [iris, a, b, x, shift] of [[473,362,263,.56,left], [468,33,133,.44,right]]) {
      points[a] = {x:x - .04, y:.45}
      points[b] = {x:x + .04, y:.45}
      setIris(points, iris, x, .45 + .03 * (shift + irisOffset), .015)
    }
    return result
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
