import assert from 'node:assert/strict'
import test from 'node:test'
import {readCalibration} from '../../src/camera/calibration.ts'
import {readPose} from '../../src/camera/pose.ts'
import {createSample} from '../../src/camera/reference.ts'
import {onScreenEdge} from '../../src/camera/edges.ts'
import {tunedVertical} from '../../src/camera/vertical.ts'

const center = {
  x:.5, y:.5, pitch:0, yaw:0, up:.15, down:.08, left:0, right:0, closed:.24,
  leftIrisY:-.17, rightIrisY:-.17, leftOpen:.095, rightOpen:.095,
}
const closed = {...center, closed:.46, down:.32, leftOpen:.038, rightOpen:.038}
const down = {...center, down:.28, leftIrisY:-.06, rightIrisY:-.05, closed:.38, leftOpen:.062, rightOpen:.062}
const bottom = {...center, down:.21, leftIrisY:-.10, rightIrisY:-.10}
const top = {...center, up:.22, leftIrisY:-.22, rightIrisY:-.21}
const up = {...center, up:.27, leftIrisY:-.23, rightIrisY:-.24}
const reference = {...center, eyes:{closed, down, top, up, bottom}}

test('small vertical movements beyond the calibrated edges count, reading either edge stays focused', () => {
  for (const strict of [false, true]) {
    for (const pose of [center, bottom, top]) {
      for (const previous of [undefined, 'Looking down', 'Looking up']) {
        assert.equal(tunedVertical(pose, reference, strict, previous), 'Facing screen')
      }
    }
    assert.equal(tunedVertical({...up, up:.25}, reference, strict), 'Looking up')
    assert.equal(tunedVertical(down, reference, strict), 'Looking down')
    assert.equal(tunedVertical({...top, leftIrisY:-.36}, reference, strict), 'Facing screen')
  }
  const near = {...top, up:.26} // Between the entry and release thresholds.
  assert.equal(tunedVertical(near, reference, false), 'Facing screen')
  assert.equal(tunedVertical(near, reference, false, 'Looking up'), 'Looking up')
  assert.equal(tunedVertical(near, reference, true), 'Looking up')
})

test('an early keyboard glance needs a central gaze and agreement from both irises and the downward score', () => {
  for (const [pitch, offset] of [[-13, -.06], [16, .04]]) {
    const shift = p => ({...p, pitch, leftIrisY:p.leftIrisY + offset, rightIrisY:p.rightIrisY + offset})
    const base = {...shift(center), eyes:{closed:shift(closed), down:shift(down), bottom:shift(bottom)}}
    const check = (p, strict = false, previous) => tunedVertical(shift(p), base, strict, previous)
    // 38% of the way from the bottom dot to the keyboard. All three signals agree.
    const keyboard = {...bottom, down:.237, leftIrisY:-.084, rightIrisY:-.08}
    const slight = {...bottom, down:.232, leftIrisY:-.087, rightIrisY:-.084}
    assert.equal(check(slight), 'Facing screen')
    assert.equal(check(slight, true), 'Looking down')
    for (const strict of [false, true]) {
      assert.equal(check(keyboard, strict), 'Looking down')
      assert.equal(check(slight, strict, 'Looking down'), 'Looking down')
      assert.equal(check(bottom, strict, 'Looking down'), 'Facing screen')
      for (const p of [
        {...keyboard, left:.51}, {...keyboard, right:.51},
        {...bottom, down:.266, rightIrisY:-.075}, {...bottom, down:.266, leftIrisY:-.075},
        {...bottom, leftIrisY:-.073, rightIrisY:-.073},
      ]) assert.equal(check(p, strict), 'Facing screen')
    }
  }
})

test('narrow or overlapping bottom and keyboard readings keep the neutral pose safe', () => {
  const nearby = {...bottom, down:.23, leftIrisY:-.09, rightIrisY:-.09}
  const base = {...reference, eyes:{...reference.eyes, down:nearby}}
  const overlap = {...reference, eyes:{...reference.eyes,
    bottom:{...center, down:.01, leftIrisY:-.20, rightIrisY:-.20},
    down:{...center, down:.15, leftIrisY:-.15, rightIrisY:-.15},
  }}
  for (const strict of [false, true]) {
    const noise = {...bottom, down:.2175, leftIrisY:-.09625, rightIrisY:-.09625}
    assert.equal(tunedVertical(noise, base, strict), 'Facing screen')
    assert.equal(tunedVertical(nearby, base, strict), 'Looking down')
    assert.equal(tunedVertical(center, overlap, strict), 'Facing screen')
    assert.equal(tunedVertical(overlap.eyes.down, overlap, strict), 'Looking down')
  }
})

test('JSON accepts previous, partial and complete profiles and rejects unusable pairs', () => {
  const saved = eyes => readCalibration(JSON.parse(JSON.stringify({...center, eyes, version:1})))
  const legacy = saved({closed, down})
  assert.deepEqual(saved(reference.eyes), reference)
  assert.deepEqual(saved({closed, down, top}), {...center, eyes:{closed, down, top}})
  assert.equal(tunedVertical(down, legacy, false), undefined)
  const partial = saved({closed, down, top, up})
  assert.equal(tunedVertical(up, partial, false), 'Looking up')
  assert.equal(tunedVertical(down, partial, false), undefined)
  assert.equal(tunedVertical({...up, rightIrisY:NaN}, reference, true), undefined)
  assert.equal(tunedVertical({...down, pitch:16}, reference, true), undefined)
  for (const invalid of [{top:null}, {top:undefined}, {up:top}, {up:{...up, pitch:-14}}, {bottom:down}]) {
    assert.equal(saved({...reference.eyes, ...invalid}), undefined)
  }
})

test('each top corner only protects a matching diagonal on its own side', () => {
  const topLeft = {...top, left:.59, right:0, leftIrisY:-.17, rightIrisY:-.24}
  const saved = corner => readCalibration(JSON.parse(JSON.stringify({
    version:1, ...reference, eyes:{...reference.eyes, topLeft:corner},
  })))
  const base = saved(topLeft)
  assert.deepEqual(base.eyes.topLeft, topLeft)
  assert.ok(onScreenEdge(topLeft, base))
  assert.ok(onScreenEdge({...topLeft, left:.4, leftIrisY:-.19, rightIrisY:-.23}, base))
  assert.equal(onScreenEdge(topLeft, reference), false)
  for (const change of [{left:0, right:.59}, {left:.8}, {yaw:24}, {up:.08}, {rightIrisY:-.11}]) {
    assert.equal(onScreenEdge({...topLeft, ...change}, base), false)
  }
  assert.equal(saved({...topLeft, left:0, right:.7}), undefined)
  assert.equal(saved({...topLeft, leftIrisY:null}), undefined)
  // The horizontal scores overlap. Both irises drop slightly together
  // and the upward score decreases when the gaze moves past the screen.
  const pastLeft = {...topLeft, left:.63, up:.18, leftIrisY:-.13, rightIrisY:-.21}
  assert.equal(onScreenEdge(pastLeft, base), false)
})

// A second fixture models frames with blendshape scores but no iris landmarks.
function frame({up, down, closed, pitch}, span = .2) {
  const points = []
  points[1] = {x:.5, y:.5}
  points[33] = {x:.4}
  points[263] = {x:.4 + span}
  const categories = []
  for (const side of ['Left', 'Right']) {
    for (const [name, score] of Object.entries({eyeLookUp:up, eyeLookDown:down, eyeBlink:closed})) {
      categories.push({categoryName:name + side, score})
    }
  }
  const angle = pitch * Math.PI / 180
  const data = [1,0,0,0,0,1,0,0,0,-Math.sin(angle),Math.cos(angle),0,0,0,0,1]
  return {faceLandmarks:[points], facialTransformationMatrixes:[{data}], faceBlendshapes:[{categories}]}
}

test('four-second eye prompts collect distinct readings, explain poor samples and support score-only cameras', () => {
  const base = readPose(frame(center))
  function collect(target, pose, span) {
    const sample = createSample(target, base, readPose(frame(closed)))
    for (let ms = 0; ms < 4000; ms += 200) {
      const result = sample(frame(ms < 1600 ? center : pose, span), ms)
      assert.match(result.message, /^Eyes /)
      assert.equal(result.done, undefined)
    }
    const result = sample(frame(pose, span), 4000)
    assert.ok(result.done)
    return result
  }
  base.eyes = {closed:collect('closed', closed).sample, down:collect('down', down).sample}
  assert.ok(base.eyes.closed && base.eyes.down)
  base.eyes.top = collect('top', top).sample
  assert.match(collect('up', top).message, /^Eyes .*above/)
  assert.match(collect('up', {...up, pitch:-15}).message, /head/)
  assert.match(collect('up', up, .05).message, /closer/)
  assert.match(collect('bottom', down).message, /^Eyes .*bottom/)
  assert.match(collect('down', closed).message, /^Eyes open/)
  base.eyes.up = collect('up', up).sample
  base.eyes.bottom = collect('bottom', bottom).sample
  assert.ok(base.eyes.up && base.eyes.bottom)
  assert.equal(tunedVertical(base.eyes.bottom, base, true), 'Facing screen')
  assert.equal(tunedVertical(base.eyes.up, base, false), 'Looking up')
})
