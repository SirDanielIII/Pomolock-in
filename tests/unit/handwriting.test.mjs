import assert from 'node:assert/strict'
import test from 'node:test'
import {readPose} from '../../src/camera/pose.ts'
import {createTracker} from '../../src/camera/tracking.ts'
import {closed, down, face, left, missing} from './camera-fixtures.mjs'

const notes = {sensitivity:'balanced', handwritten:true}

test('writing does not extend the missing-face deadline in any mode', () => {
  for (const sensitivity of ['relaxed','balanced','strict']) {
    for (const delay of [30, 5]) {
      const options = {...notes, sensitivity}
      if (delay === 5) options.reminderDelays = {away:10, missing:delay}
      const sample = createTracker()
      assert.equal(sample(face({pitch:45}), 0, options).status, 'Taking notes')
      const deadline = 200 + delay * 1000
      for (let t = 200; t <= deadline + 2000; t += 200) {
        const frame = sample(missing, t, options)
        const writing = sensitivity !== 'strict' && t < Math.min(15_000, deadline)
        assert.equal(frame.status, writing ? 'Taking notes' : 'No face detected')
        assert.equal(frame.awaySeconds, writing ? 0 : Math.floor((t - 200) / 1000))
        assert.equal(frame.notify, t === deadline)
        assert.equal(frame.percent, 0)
      }
      assert.equal(sample(face(), deadline + 2200, options).reminders, 1)
    }
  }
})

test('one frame of a partial tilt with a nose drop can precede losing the face to the desk', () => {
  const sample = createTracker()
  const options = {...notes, baseline:readPose(face({pitch:8, y:.59}))}
  sample(face({pitch:8, y:.59}), 0, options)
  sample(face({pitch:20, y:.68}), 200, options)
  assert.equal(sample(missing, 400, options).status, 'Taking notes')
  assert.equal(sample(face({pitch:8, y:.59}), 600, options).status, 'Facing screen')
  assert.equal(sample(missing, 800, options).status, 'No face detected')
})

test('sideways departures, eye-only glances and ordinary face loss never get writing grace', () => {
  for (const last of [face(), face({pitch:12}), face({y:.68}), face({pitch:32, y:.65, yaw:39}), face({pitch:32, y:.65, x:.82}),
    face({down:.8})]) {
    const sample = createTracker()
    sample(face({pitch:32}), 0, notes)
    sample(last, 200, notes)
    sample(last, 1000, notes)
    assert.equal(sample(missing, 1200, notes).status, 'No face detected')
    for (let t = 1400; t < 31_200; t += 200) assert.equal(sample(missing, t, notes).notify, false)
    assert.equal(sample(missing, 31_200, notes).notify, true)
  }
})

test('turning notes off, changing settings, recalibration and a suspended camera clear the grace period', () => {
  for (const [t, options] of [
    [400, {...notes, handwritten:false}], [400, {...notes, sensitivity:'strict'}],
    [400, {...notes, baseline:readPose(face())}], [4000, notes],
  ]) {
    const sample = createTracker()
    sample(face({pitch:32}), 0, notes)
    assert.equal(sample(missing, 200, notes).status, 'Taking notes')
    assert.equal(sample(missing, t, options).status, 'No face detected')
    assert.equal(sample(missing, t + 200, notes).status, 'No face detected')
  }
})

test('handwritten notes allow downward head or eye movement without counting it as screen time', () => {
  for (const pose of [{pitch: 35, y: .76}, {eyes: down}]) {
    const sample = createTracker()
    for (let t = 0; t <= 15_000; t += 200) {
      const result = sample(face(pose), t, notes)
      if (t >= 600) assert.equal(result.status, 'Taking notes')
      assert.equal(result.reminders, 0)
      assert.equal(result.awaySeconds, 0)
    }
    assert.ok(sample(face(), 15_200, notes).percent < 5)
  }
  for (const frame of [face({pitch:32, yaw:42}), face({eyes: left}), face({eyes: closed})]) {
    const sample = createTracker()
    for (let t = 0; t <= 11_000; t += 200) sample(frame, t, notes)
    assert.equal(sample(frame, 11_200, notes).reminders, 1)
  }
})
