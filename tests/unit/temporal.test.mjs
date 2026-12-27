import assert from 'node:assert/strict'
import test from 'node:test'
import {readPose} from '../../src/camera/pose.ts'
import {createTracker} from '../../src/camera/tracking.ts'
import {closed, face, left, missing} from './camera-fixtures.mjs'

const rest = face({up:.12})
const up = face({up:.91})
const blink = face({up:.05, blink:.92})

test('one low reading every three or five seconds preserves a sustained look and sends one reminder', () => {
  for (const [sensitivity, dwell] of [['balanced', 600], ['strict', 400], ['relaxed', 4000]]) {
    for (const baseline of [undefined, readPose(rest)]) {
      for (const interval of [3000, 5000]) {
        const track = createTracker()
        const options = {sensitivity, baseline, handwritten:false}
        // A low sample during Relaxed acquisition contributes no dwell.
        const confirmed = dwell > interval ? dwell + 200 : dwell
        for (let t = 0; t <= 30_000; t += 200) {
          const frame = t && t % interval === 0 ? rest : up
          const result = track(frame, t, options)
          assert.equal(result.status, t < confirmed ? 'Facing screen' : 'Looking up')
          assert.equal(result.notify, t === confirmed + 10_000)
          assert.equal(result.reminders, Number(t >= confirmed + 10_000))
        }
      }
    }
  }
})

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

test('alternating low readings and brief glances cannot accumulate a reminder', () => {
  const track = createTracker()
  for (let t = 0; t <= 30_000; t += 200) {
    const result = track(t % 600 ? up : rest, t)
    assert.equal(result.status, 'Facing screen')
    assert.equal(result.reminders, 0)
  }
})

test('a recent majority rejects a competing direction without giving it dwell, and the release threshold is lower', () => {
  const track = createTracker()
  const side = face({left:.7})
  for (const t of [0, 200, 400]) assert.equal(track(up, t).status, 'Facing screen')
  assert.equal(track(side, 600).status, 'Facing screen')
  assert.equal(track(up, 800).status, 'Looking up')
  for (const t of [1000, 1200, 1400]) assert.equal(track(face({up:.38}), t).status, 'Looking up')
  track(rest, 1600)
  assert.equal(track(rest, 1800).status, 'Facing screen')
  for (let t = 2000; t <= 3000; t += 200) assert.equal(track(face({up:.38}), t).status, 'Facing screen')
  const stale = createTracker()
  stale(up, 0)
  stale(up, 400)
  stale(side, 600)
  assert.equal(stale(up, 800).status, 'Facing screen')
})

test('a calibrated upward look survives brief edge noise but an edge or center return cannot trigger a reminder', () => {
  const edge = face({up:.22})
  const above = face({up:.32})
  const baseline = {...readPose(rest), eyes:{
    closed:readPose(blink), down:{...readPose(rest), down:.4}, top:readPose(edge), up:readPose(above),
  }}
  for (const [sensitivity, deadline] of [['balanced', 10600], ['strict', 10400]]) {
    for (const next of [above, edge, rest]) {
      const track = createTracker()
      const options = {sensitivity, baseline, handwritten:false}
      for (let t = 0; t < deadline; t += 200) assert.equal(track(above, t, options).notify, false)
      for (const t of [deadline, deadline + 200]) {
        const result = track(edge, t, options)
        assert.equal(result.status, 'Looking up')
        assert.equal(result.notify, false)
      }
      const result = track(next, deadline + 400, options)
      assert.equal(result.notify, next === above)
      if (next === above) continue
      const returned = track(next, deadline + 600, options)
      assert.equal(returned.status, 'Facing screen')
      assert.equal(returned.reminders, 0)
      for (let t = deadline + 800; t < 24000; t += 200) {
        assert.equal(track(edge, t, options).status, 'Facing screen')
      }
    }
  }
})

test('one or two blink frames every four seconds preserve a sustained look and its single reminder', () => {
  const side = face({eyes:left})
  const shut = face({eyes:closed})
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
    [up, 2351], [missing, 2200], [up, 2200, {sensitivity:'relaxed', handwritten:false}],
    [up, 2200, {sensitivity:'balanced', handwritten:false, baseline:readPose(rest)}],
  ]) {
    const track = createTracker()
    for (let t = 0; t < 2000; t += 200) track(up, t)
    assert.equal(track(rest, 2000).status, 'Looking up')
    assert.equal(track(frame, time, options).status, frame === missing ? 'No face detected' : 'Facing screen')
    assert.equal(track(up, time + 200, options).status, 'Facing screen')
  }
})
