import assert from 'node:assert/strict'
import test from 'node:test'
import {isDistinctMonitor, matchesMonitor} from '../../src/camera/monitors.ts'

const main = {x:.5, y:.5, yaw:4, pitch:2, left:.04, right:.06, down:0, up:0, closed:0,
  leftIrisY:0, rightIrisY:0, leftOpen:.2, rightOpen:.2}
const side = {...main, yaw:35, x:.61, right:.32}

test('adding a screen requires a new head orientation relative to every calibrated screen', () => {
  assert.equal(isDistinctMonitor(side, []), false)
  assert.equal(isDistinctMonitor({...main, x:.7, left:.9}, [main]), false)
  assert.equal(isDistinctMonitor(side, [main]), true)
  assert.equal(isDistinctMonitor({...side, yaw:42, right:.01}, [main, side]), false)
  assert.equal(isDistinctMonitor({...main, yaw:-35}, [main, side]), true)
  assert.equal(isDistinctMonitor({...main, pitch:-23}, [main, side]), true)
})

test('only the calibrated direction, pitch, framing and horizontal gaze match a screen', () => {
  for (const yaw of [-35, 35]) {
    const monitor = {...side, yaw}
    assert.equal(matchesMonitor({...monitor, yaw:yaw + 10, pitch:6, x:.56, right:.4}, monitor), true)
    for (const change of [
      {yaw:-yaw}, {yaw:yaw + 11}, {yaw:yaw - 11}, {pitch:-12}, {pitch:16},
      {x:.75}, {y:.34}, {left:.6}, {right:.7},
    ]) assert.equal(matchesMonitor({...monitor, ...change}, monitor), false, JSON.stringify(change))
  }
  const above = {...main, pitch:-25}
  assert.equal(matchesMonitor({...main, pitch:-29}, above), true)
  assert.equal(matchesMonitor({...main, pitch:25}, above), false)
})

test('missing or invalid face information never enables a monitor exception', () => {
  for (const pose of [undefined, {}, {...side, yaw:NaN}, {...side, pitch:Infinity},
    {...side, right:NaN}, {...side, x:1.1}]) {
    assert.equal(isDistinctMonitor(pose, [main]), false)
    assert.equal(isDistinctMonitor(side, [pose]), false)
    assert.equal(matchesMonitor(pose, side), false)
    assert.equal(matchesMonitor(side, pose), false)
  }
})
