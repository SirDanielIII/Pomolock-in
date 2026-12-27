import assert from 'node:assert/strict'
import test from 'node:test'
import {readPose} from '../../src/camera/pose.ts'
import {createPoseTracker, createTracker} from '../../src/camera/tracking.ts'
import {face, setIris} from './camera-fixtures.mjs'

test('a raised chin stays up through small changes in tilt and never flashes down on return', () => {
  function frame(pitch, y, gap, down, height) {
    const result = face({pitch, y, gap, down})
    for (const iris of [473, 468]) setIris(result.faceLandmarks[0], iris, .4, .5 + .06 * height, .03)
    return result
  }
  const center = frame(6, .54, .35, .12, -.17)
  const baseline = readPose(center)
  const raised = frame(-4, .48, .40, .35, -.06)
  const slight = frame(-2, .49, .37, .30, -.06)
  const shallow = frame(1, .51, .38, .30, -.06)
  const openAtRest = frame(1, .505, .34, .32, -.06)
  const easing = frame(1, .51, .35, .31, -.07)
  const keyboard = frame(6, .54, .21, .45, -.02)
  for (const sensitivity of ['balanced', 'strict']) {
    for (const handwritten of [false, true]) {
      const options = {sensitivity, handwritten, baseline}
      for (const start of [raised, slight, shallow, openAtRest]) {
        const track = createTracker()
        let now = 0
        const sample = image => track(image, now += 200, options).status
        assert.equal(sample(center), 'Facing screen')
        for (let i = 0; i < 8; i++) sample(start)
        for (const image of [start, slight, easing, slight, raised, easing]) {
          assert.equal(sample(image), 'Looking up')
        }
        // The filter may bridge one weak frame, but never as a keyboard look.
        assert.ok(['Looking up', 'Facing screen'].includes(sample(center)))
        assert.equal(sample(center), 'Facing screen')
        for (let i = 0; i < 8; i++) sample(keyboard)
        assert.equal(sample(keyboard), handwritten ? 'Taking notes' : 'Looking down')
      }
    }
  }
})

test('a clear chin lift tolerates small position changes and releases on center or a camera gap', () => {
  const baseline = readPose(face({pitch:9, y:.54, gap:.35}))
  const options = {sensitivity:'balanced', handwritten:false, baseline}
  const lifted = {...baseline, pitch:-4, y:.505}
  const borderline = {...baseline, pitch:-2, y:.512}
  const track = createPoseTracker()
  assert.equal(track(borderline, 0, options).status, 'Facing screen')
  for (let t = 200; t <= 2000; t += 200) {
    assert.equal(track(t % 400 ? lifted : borderline, t, options).status, 'Looking up')
  }
  assert.equal(track(baseline, 2200, options).status, 'Facing screen')
  assert.equal(track(borderline, 2400, options).status, 'Facing screen')
  assert.equal(track(lifted, 2600, options).status, 'Looking up')
  assert.equal(track(borderline, 6000, options).status, 'Facing screen')
})

test('Strict ignores weak lateral noise during a clear lift but respects real sideways movement', () => {
  const baseline = {...readPose(face({pitch:9, y:.54, gap:.35})), irisX:.5}
  const options = {sensitivity:'strict', handwritten:false, baseline}
  const raised = {...baseline, pitch:-6, y:.47, left:.34, irisX:.53}
  for (const [changes, expected] of [
    [{}, 'Looking up'], [{pitch:1, down:.32}, 'Looking up'],
    [{irisX:.68}, 'Looking sideways'], [{yaw:15}, 'Looking sideways'],
    [{left:.6}, 'Looking sideways'], [{irisX:undefined}, 'Looking sideways'],
  ]) {
    const track = createPoseTracker()
    const pose = {...raised, ...changes}
    for (let t = 0; t < 1600; t += 200) track(pose, t, options)
    assert.equal(track(pose, 1600, options).status, expected)
  }
})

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
      hold(face({...raised, pitch:pitch - 5, gap:.3, down:.6}), 'Looking down')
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
