import assert from 'node:assert/strict'
import test from 'node:test'
import {readCalibration} from '../../src/camera/calibration.ts'
import {createGuide} from '../../src/camera/guide.ts'
import {createCalibration, readPose} from '../../src/camera/pose.ts'
import {createTracker} from '../../src/camera/tracking.ts'
import {captureSample, closed, face, left, missing, right} from './camera-fixtures.mjs'

// A small natural eye opening makes downward and closed-eye samples similar.
const neutral = {gap:.095, blink:.24, down:.15}
const shutLids = {gap:.038, blink:.46, down:.32}
const lowered = {gap:.062, blink:.38, down:.28}

function capture(target, baseline, frame, closed) {
  return captureSample(target, baseline, frame, {closed, before:missing}).sample
}

function followGuide(guide, frames, rest, {skip, dots} = {}) {
  let view
  for (let t = 0; t < 150_000; t += 200) {
    view = guide.read(frames[view?.title] ?? rest, t)
    if (view.kind === 'review') return view
    if (view.dot) dots?.add(view.dot)
    if (view.kind === 'retry' && view.title === skip) {
      assert.equal(view.canSkip, true)
      guide.skipSideDot()
      continue
    }
    assert.equal(view.kind, 'running', view.message)
  }
  assert.fail('Guide did not reach review')
}

test('saved references round-trip through Chrome JSON, including unavailable iris signals', () => {
  const reference = {
    ...readPose(face(neutral)),
    eyes:{closed:readPose(face(shutLids)), down:readPose(face(lowered))},
    monitors:[readPose(face({yaw:-37})), readPose(face({yaw:38}))],
  }
  const stored = JSON.parse(JSON.stringify({version:1, ...reference}))
  assert.equal(stored.eyes.closed.leftIrisY, null)
  assert.deepEqual(readCalibration(stored), reference)
  for (const invalid of [null, [], {}, {...stored, version:2}, {...stored, yaw:'1'}, {...stored, x:1},
    {...stored, eyes:{closed:stored.eyes.closed}}, {...stored, monitors:[null]},
    {...stored, monitors:[stored.monitors[0], stored.monitors[0]]}]) {
    assert.equal(readCalibration(invalid), undefined)
  }
})

test('guided eye tuning compensates for laptop tilt, checks fresh movements and leaves the original calibration alone', () => {
  const pitch = 22
  const rest = face({pitch, ...neutral})
  const shut = face({pitch, ...shutLids})
  const glance = face({pitch, ...lowered})
  const turn = face({pitch, yaw:37})
  const edgeLeft = {eyeLookOutLeft:.32, eyeLookInRight:.34}
  const edgeRight = {eyeLookInLeft:.34, eyeLookOutRight:.32}
  const sideDots = [
    ['topLeft', 'Eyes on the top left dot', face({pitch, eyes:edgeLeft, up:.2})],
    ['topRight', 'Eyes on the top right dot', face({pitch, eyes:edgeRight, up:.2})],
    ['middleLeft', 'Eyes on the left dot', face({pitch, eyes:edgeLeft, down:.15})],
    ['middleRight', 'Eyes on the right dot', face({pitch, eyes:edgeRight, down:.15})],
    ['bottomLeft', 'Eyes on the bottom left dot', face({pitch, eyes:edgeLeft, down:.19})],
    ['bottomRight', 'Eyes on the bottom right dot', face({pitch, eyes:edgeRight, down:.19})],
  ]
  const prompts = [
    ['closed', 'Eyes closed', shut], ['down', 'Eyes down to the keyboard', glance],
    ['top', 'Eyes on the top dot', face({pitch, up:.2})],
    ['up', 'Eyes above the screen', face({pitch, up:.36})],
    ['bottom', 'Eyes on the bottom dot', face({pitch, gap:.09, blink:.26, down:.19})],
    ...sideDots,
  ]
  const expectedEyes = Object.fromEntries(prompts.map(([key,,frame]) => [key, readPose(frame)]))
  const frames = {
    ...Object.fromEntries(prompts.map(([,title,frame]) => [title, frame])),
    'Eyes closed again':shut,
    'Eyes down again':glance, 'Eyes left':face({pitch, eyes:left}), 'Eyes right':face({pitch, eyes:right}),
    'Eyes up':face({pitch, eyes:{eyeLookUpLeft:.6, eyeLookUpRight:.5}}),
    'Turn your head':turn, 'Tilt your head to write':face({pitch:49}), 'Move out of view':missing,
  }
  for (const sensitivity of ['balanced','strict']) {
    const options = {sensitivity, handwritten:sensitivity === 'strict', baseline:readPose(face())}
    const guide = createGuide(options, 1)
    const dots = new Set()
    const review = followGuide(guide, frames, rest, {dots})
    assert.deepEqual([...dots], ['center', 'top', 'bottom', 'topLeft', 'topRight', 'middleLeft', 'middleRight', 'bottomLeft', 'bottomRight'])
    assert.deepEqual(options.baseline, readPose(face()))
    assert.ok(Math.abs(review.reference.pitch - pitch) < .001)
    assert.deepEqual(review.reference.eyes, expectedEyes)
    assert.deepEqual(readCalibration(JSON.parse(JSON.stringify({version:1, ...review.reference}))), review.reference)
    assert.equal(review.scores.length, options.handwritten ? 9 : 8)
    for (const {title, matched, total} of review.scores) {
      assert.ok(total >= 4)
      assert.equal(matched, total, title)
    }
    assert.equal(createTracker()(rest, 0).status, 'Looking down')
    assert.equal(createTracker()(rest, 0, {...options, baseline:review.reference}).status, 'Facing screen')
  }
  for (const [key, skip] of sideDots) {
    const partial = createGuide({sensitivity:'balanced', handwritten:false}, 1)
    const review = followGuide(partial, {...frames, [skip]:missing}, rest, {skip})
    const expected = {...expectedEyes}
    delete expected[key]
    assert.deepEqual(review.reference.eyes, expected)
    assert.deepEqual(readCalibration(JSON.parse(JSON.stringify({version:1, ...review.reference}))), review.reference)
    assert.equal(review.scores.length, 8)
    assert.equal(review.early, false)
  }
  // The live label alone cannot distinguish tilting the head from moving the eyes.
  const guide = createGuide({sensitivity:'balanced', handwritten:false}, 1)
  const mistakes = {...frames, 'Eyes up':face({pitch:pitch - 32}), 'Eyes left':turn,
    'Eyes right':frames['Eyes left'], 'Turn your head':frames['Eyes right']}
  const {scores} = followGuide(guide, mistakes, rest)
  assert.deepEqual(scores.filter(s => !s.matched).map(s => s.title), ['Eyes up', 'Eyes left', 'Eyes right', 'Turn your head'])
  const index = scores.findIndex(s => s.title === 'Eyes up')
  assert.match(scores[index].advice, /head moved/)
  const previous = structuredClone(scores)
  guide.retryCheck(index)
  const retried = followGuide(guide, frames, rest)
  assert.equal(retried.early, false)
  assert.equal(retried.scores[index].matched, retried.scores[index].total)
  assert.equal(retried.scores[index].advice, undefined)
  previous[index] = retried.scores[index]
  assert.deepEqual(retried.scores, previous)
})

test('guided setup lets the user retry bad framing and an unclear eye sample without losing completed steps', () => {
  const guide = createGuide({sensitivity:'balanced', handwritten:false}, 1)
  const rest = face(neutral)
  guide.read(missing, 0)
  assert.equal(guide.read(face({pitch:42}), 16_200).kind, 'retry')
  guide.retry()
  let view
  for (let t = 17_000; t <= 24_000; t += 200) view = guide.read(rest, t)
  assert.equal(view.kind, 'retry')
  assert.equal(view.canSkip, false)
  assert.match(view.message, /No clear eye movement/)
  guide.retry()
  for (let t = 25_000; t <= 29_000; t += 200) view = guide.read(face(shutLids), t)
  assert.equal(view.phase, 'Return')
  assert.equal(guide.read(rest, 31_600).title, 'Eyes down to the keyboard')
})

test('Relaxed verifies the requested screen even when all three monitors count as focused', () => {
  const guide = createGuide({sensitivity:'relaxed', handwritten:false}, 3)
  const side = face({yaw:34})
  const dots = new Set()
  const {reference, scores} = followGuide(guide, {
    'Face screen 2':side, 'Face screen 3':face({yaw:-36}), 'Face the main screen again':side,
    'Turn to screen 2':side, 'Turn to screen 3':side, 'Move out of view':missing,
  }, face(), {dots})
  assert.equal(dots.size, 0)
  assert.equal(reference.monitors.length, 2)
  assert.deepEqual(scores.filter(s => !s.matched).map(s => s.title), ['Face the main screen again', 'Turn to screen 3'])
})

test('tuning distinguishes closed lids from downward gaze with a small natural opening and low blink scores', () => {
  const rest = face(neutral)
  const shut = face(shutLids)
  const glance = face(lowered)
  const baseline = readPose(rest)
  const closed = capture('closed', baseline, shut)
  const down = capture('down', baseline, glance, closed)
  assert.ok(closed && down)
  const options = {sensitivity:'balanced', handwritten:false, baseline:{...baseline, eyes:{closed, down}}}
  const track = createTracker()
  const sample = (frame, now, status) => assert.equal(track(frame, now, options).status, status)
  sample(rest, 0, 'Facing screen')
  sample(shut, 200, 'Facing screen')
  sample(rest, 400, 'Facing screen')
  sample(shut, 600, 'Facing screen')
  sample(shut, 1200, 'Eyes closed')
  sample(rest, 1400, 'Facing screen')
  sample(glance, 1600, 'Facing screen')
  sample(glance, 2200, 'Looking down')
  sample(face({gap:.065, blink:.36, down:.229}), 2400, 'Looking down')
  sample(rest, 2600, 'Facing screen')
  assert.equal(capture('closed', baseline, rest), undefined)
  assert.equal(capture('down', baseline, shut, closed), undefined)
  assert.equal(capture('down', baseline, missing, closed), undefined)
})

test('only Relaxed uses the side screen calibrations and still flags looking past them or leaving', () => {
  const main = readPose(face())
  const left = capture('monitor', main, face({yaw:-32}))
  const right = capture('monitor', main, face({yaw:36}))
  assert.ok(left && right)
  const baseline = {...main, monitors:[left, right]}
  const options = {sensitivity:'relaxed', handwritten:false, baseline}
  const track = createTracker()
  for (const [i,yaw] of [0,-35,31,0,38].entries()) {
    assert.equal(track(face({yaw}), i*200, options).status, 'Facing screen')
  }
  assert.equal(track(face({yaw:60}), 1000, options).status, 'Looking sideways')
  for (const [i, sensitivity] of ['balanced','strict'].entries()) {
    assert.equal(track(face({yaw:-35}), 1200+i*200, {...options, sensitivity}).status, 'Looking sideways')
  }
  assert.equal(track(face({yaw:-35}), 2000, options).status, 'Facing screen')
  assert.equal(track(missing, 2200, options).status, 'No face detected')
  assert.equal(capture('monitor', baseline, face({yaw:-32})), undefined)
  assert.equal(capture('monitor', main, face({eyes:{eyeLookOutLeft:.8, eyeLookInRight:.8}})), undefined)
})

test('calibration needs three steady seconds and adjusts framing, head and eye offsets', () => {
  const calibrate = createCalibration()
  const natural = face({x:.68, pitch:21, yaw:13, eyes:{eyeLookDownLeft:.4, eyeLookDownRight:.43}})
  for (const interruption of [missing, face({pitch: 45}), face({yaw: -55}), face()]) {
    for (let t = 0; t < 3000; t += 200) assert.ok(!calibrate(natural, t).baseline)
    assert.ok(!calibrate(interruption, 3000).baseline)
  }
  for (let t = 5000; t < 8000; t += 200) {
    assert.ok(!calibrate(t === 5600 ? face({x:.68, pitch:20, yaw:12, eyes:closed}) : natural, t).baseline)
  }
  const {baseline} = calibrate(natural, 8000)
  assert.ok(baseline)
  const options = {sensitivity:'balanced', handwritten:false, baseline}
  const sample = createTracker()
  assert.equal(sample(natural, 0, options).status, 'Facing screen')
  assert.equal(sample(natural, 1000, options).status, 'Facing screen')
  assert.equal(sample(face({x:.68, pitch:45}), 1200, options).status, 'Looking down')
  assert.equal(sample(face({x:.68, yaw:47}), 1400, options).status, 'Looking sideways')
  for (let t = 0; t <= 3000; t += 200) assert.ok(!calibrate(face({eyes:closed}), t).baseline)
})
