import assert from 'node:assert/strict'
import test from 'node:test'
import {readPose} from '../../src/camera/pose.ts'
import {createTracker} from '../../src/camera/tracking.ts'

const missing = {faceLandmarks:[], facialTransformationMatrixes:[], faceBlendshapes:[]}
const notes = {sensitivity:'balanced', handwritten:true}

function face(pitch, y = .5, yaw = 0, x = .5, down = 0) {
  const data = new Float64Array(16)
  const tilt = pitch * Math.PI / 180
  const turn = yaw * Math.PI / 180
  data[8] = Math.sin(turn) * Math.cos(tilt)
  data[9] = -Math.sin(tilt)
  data[10] = Math.cos(turn) * Math.cos(tilt)
  const categories = ['eyeLookDownLeft','eyeLookDownRight'].map(categoryName => ({categoryName, score:down}))
  return {faceLandmarks:[[{}, {x,y}]], facialTransformationMatrixes:[{data}], faceBlendshapes:[{categories}]}
}

test('a downward head tilt before losing the face allows 15 seconds of writing, then the usual reminder', () => {
  const sample = createTracker()
  assert.equal(sample(face(32), 0, notes).status, 'Taking notes')
  for (let t = 200; t < 15_000; t += 200) {
    const frame = sample(missing, t, notes)
    assert.equal(frame.status, 'Taking notes')
    assert.equal(frame.awaySeconds, 0)
    assert.equal(frame.percent, 0)
  }
  for (let t = 15_000; t <= 27_000; t += 200) {
    const frame = sample(missing, t, notes)
    assert.equal(frame.status, 'No face detected')
    assert.equal(frame.notify, t === 25_000)
  }
  assert.equal(sample(face(0), 27_200, notes).reminders, 1)
})

test('one frame of a partial tilt with a nose drop can precede losing the face to the desk', () => {
  const sample = createTracker()
  const options = {...notes, baseline:readPose(face(8, .59))}
  sample(face(8, .59), 0, options)
  sample(face(20, .68), 200, options)
  assert.equal(sample(missing, 400, options).status, 'Taking notes')
  assert.equal(sample(face(8, .59), 600, options).status, 'Facing screen')
  assert.equal(sample(missing, 800, options).status, 'No face detected')
})

test('sideways departures, eye-only glances and ordinary face loss never get writing grace', () => {
  for (const last of [face(0), face(12), face(0, .68), face(32, .65, 39), face(32, .65, 0, .82),
    face(0, .5, 0, .5, .8)]) {
    const sample = createTracker()
    sample(face(32), 0, notes)
    sample(last, 200, notes)
    sample(last, 1000, notes)
    assert.equal(sample(missing, 1200, notes).status, 'No face detected')
    for (let t = 1400; t <= 11_200; t += 200) sample(missing, t, notes)
    assert.equal(sample(missing, 11_400, notes).reminders, 1)
  }
})

test('turning notes off, changing settings, recalibration and a suspended camera clear the grace period', () => {
  for (const [t, options] of [
    [400, {...notes, handwritten:false}], [400, {...notes, sensitivity:'strict'}],
    [400, {...notes, baseline:readPose(face(0))}], [4000, notes],
  ]) {
    const sample = createTracker()
    sample(face(32), 0, notes)
    assert.equal(sample(missing, 200, notes).status, 'Taking notes')
    assert.equal(sample(missing, t, options).status, 'No face detected')
    assert.equal(sample(missing, t + 200, notes).status, 'No face detected')
  }
})
