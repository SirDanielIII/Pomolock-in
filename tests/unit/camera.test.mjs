import assert from 'node:assert/strict'
import {setImmediate as flush} from 'node:timers/promises'
import test from 'node:test'
import {readCalibration} from '../../src/camera/calibration.ts'
import {watchCamera, watchFace} from '../../src/camera/capture.ts'
import {createGuide} from '../../src/camera/guide.ts'
import {createCalibration, readPose} from '../../src/camera/pose.ts'
import {createSample} from '../../src/camera/reference.ts'
import {createTracker} from '../../src/camera/tracking.ts'

const missing = {faceLandmarks: [], facialTransformationMatrixes: [], faceBlendshapes: []}
function face({x = .5, y = .5, yaw = 0, pitch = 0, eyes = {}} = {}) {
  const [a, b] = [yaw, pitch].map(value => value * Math.PI / 180)
  const {cos, sin} = Math
  const data = [
    cos(a), 0, -sin(a), 0,
    sin(a)*sin(b), cos(b), cos(a)*sin(b), 0,
    sin(a)*cos(b), -sin(b), cos(a)*cos(b), 0,
    0, 0, -30, 1,
  ]
  const categories = Object.entries(eyes).map(([categoryName, score]) => ({categoryName, score}))
  return {faceLandmarks: [[{}, {x, y}]], facialTransformationMatrixes: [{data}], faceBlendshapes: [{categories}]}
}

test('camera position uses the nose in both axes and distinguishes a missing face', () => {
  const sample = createTracker()
  assert.equal(sample(missing, 0).status, 'No face detected')
  assert.equal(sample(face({x:.35, y:.65}), 200).status, 'Facing screen')
  assert.equal(sample(face({x:.349}), 400).status, 'Off center')
  assert.equal(sample(face({y:.651}), 600).status, 'Off center')
  assert.equal(sample(face(), 800).percent, 25)
})

test('all modes require 30 seconds without a face or 10 seconds visibly looking away', () => {
  for (const sensitivity of ['relaxed', 'balanced', 'strict']) {
    const track = createTracker()
    const sample = (frame, t) => track(frame, t * 1000, {sensitivity, handwritten:false})
    const away = face({x:.9})
    for (let t = 0; t < 10; t++) assert.equal(sample(away, t).notify, false)
    for (let t = 10; t <= 45; t++) {
      const frame = sample(missing, t)
      assert.equal(frame.awaySeconds, t - 10)
      assert.equal(frame.notify, t === 40)
      assert.equal(frame.alert, t >= 40 ? 'missing' : undefined)
    }
    // The same uninterrupted absence only sends one popup, even as the face reappears.
    for (let t = 46; t <= 58; t++) assert.equal(sample(away, t).reminders, 1)
    assert.equal(sample(face(), 59).alert, undefined)
    for (let t = 60; t < 89; t++) assert.equal(sample(missing, t).notify, false)
    for (let t = 89; t <= 101; t++) {
      const frame = sample(away, t)
      assert.equal(frame.awaySeconds, t - 89)
      assert.equal(frame.notify, t === 99)
      assert.equal(frame.alert, t >= 99 ? 'away' : undefined)
    }
    assert.equal(sample(face(), 102).reminders, 2)
  }
})

test('brief glances and missing time during sleep do not trigger reminders', () => {
  const sample = createTracker()
  for (let i = 0; i < 9000; i += 1000) sample(missing, i)
  sample(face(), 9000)
  sample(missing, 10_000)
  assert.equal(sample(missing, 11_000).notify, false)
  const wake = sample(missing, 120_000)
  assert.equal(wake.percent, 9)
  assert.equal(wake.notify, false)
})

test('a centered nose cannot override a head turn, even with a high historical percentage', () => {
  for (const [pose, status] of [
    [{yaw: 34}, 'Looking sideways'], [{yaw: -85}, 'Looking sideways'],
    [{pitch: 23}, 'Looking down'], [{pitch: -28}, 'Looking up'],
  ]) {
    const sample = createTracker()
    sample(face(), 0)
    const turn = sample(face(pose), 1000)
    assert.equal(turn.status, status)
    assert.equal(turn.percent, 100)
    for (let t = 2; t <= 12; t++) {
      const result = sample(face(pose), t * 1000)
      assert.equal(result.notify, t === 11)
      assert.equal(result.awaySeconds, t - 1)
    }
    const back = sample(face(), 13_000)
    assert.equal(back.percent, 8)
    assert.equal(back.status, 'Facing screen')
    assert.equal(back.awaySeconds, 0)
  }
})

const down = {eyeLookDownLeft:.7, eyeLookDownRight:.65}
const closed = {eyeBlinkLeft:.85, eyeBlinkRight:.9}
const left = {eyeLookOutLeft:.5, eyeLookInRight:.6}
const right = {eyeLookInLeft:.6, eyeLookOutRight:.5}

function eyelids(gap, blink, down, yaw = 0) {
  const result = face({yaw, eyes:{eyeBlinkLeft:blink, eyeBlinkRight:blink, eyeLookDownLeft:down, eyeLookDownRight:down}})
  const points = result.faceLandmarks[0]
  for (const [start, end, top, bottom] of [[362,263,[385,386,387],[380,374,373]], [33,133,[158,159,160],[153,145,144]]]) {
    points[start] = {x:.3, y:.5}
    points[end] = {x:.5, y:.5}
    for (const i of top) points[i] = {x:.4, y:.5-gap/10}
    for (const i of bottom) points[i] = {x:.4, y:.5+gap/10}
  }
  return result
}

// Horizontal position is a fraction of the visible eye width. Different
// cameras need not measure the center at exactly half an eye.
function eyesAt(x, {left = 0, right = 0, gap = .12, blink = .1, down = .09, height = -.16, up = 0} = {}) {
  const result = eyelids(gap, blink, down)
  const points = result.faceLandmarks[0]
  for (const i of [473,468]) {
    points[i] = {x:.3 + .2*x, y:.5 + .08*height}
    points[i+2] = {y:points[i].y - .04}
    points[i+4] = {y:points[i].y + .04}
  }
  const scores = {eyeLookOutLeft:left, eyeLookInRight:left, eyeLookOutRight:right, eyeLookInLeft:right,
    eyeLookUpLeft:up, eyeLookUpRight:up}
  for (const [categoryName, score] of Object.entries(scores)) {
    result.faceBlendshapes[0].categories.push({categoryName, score})
  }
  return result
}

test('default tracking distinguishes a strong level glance from reading either upper corner', () => {
  for (const sensitivity of ['balanced','strict']) {
    for (const sign of [-1,1]) {
      const track = createTracker()
      const options = {sensitivity, handwritten:false}
      const center = eyesAt(.48, {up:.1})
      const side = {[sign > 0 ? 'left' : 'right']:.75}
      const corner = eyesAt(.48 + sign*.14, {...side, up:.21, height:-.2})
      const beyond = eyesAt(.48 + sign*.14, {...side, up:.11})
      const pastCorner = eyesAt(.48 + sign*.18, {...side, up:.22, height:-.2})
      for (let t = 0; t < 50_000; t += 200) {
        const frame = t < 2000 ? center : t < 14_000 ? corner : t < 26_000 ? beyond : t < 38_000 ? corner : pastCorner
        const result = track(frame, t, options)
        const delay = sensitivity === 'balanced' ? 600 : 400
        assert.equal(result.notify, t === 24_000 + delay || t === 48_000 + delay)
        if (t % 12_000 >= 3000) assert.equal(result.status,
          frame === beyond || frame === pastCorner ? 'Looking sideways' : 'Facing screen')
      }
    }
  }
})

test('a low upward score needs wider lids and both irises raised to clear the top edge', () => {
  const rest = eyesAt(.5, {up:.1})
  const top = eyesAt(.5, {up:.21, gap:.13, height:-.22})
  const above = eyesAt(.5, {up:.21, gap:.16, height:-.22})
  const noisy = eyesAt(.5, {up:.21, gap:.16, height:-.22})
  for (const index of [468,470,472]) noisy.faceLandmarks[0][index].y += .004
  for (const sensitivity of ['balanced','strict']) {
    const track = createTracker()
    let time = 0
    for (const frame of [rest,top,noisy,above,top]) {
      let result
      for (let i = 0; i < 10; i++) result = track(frame, time += 200, {sensitivity,handwritten:false})
      assert.equal(result.status, frame === above ? 'Looking up' : 'Facing screen')
    }
  }
})

test('a blink and reopening frame delay reminders until the same gaze resumes', () => {
  const center = eyesAt(.5, {up:.1})
  const blink = eyesAt(.5, {gap:.035, blink:.55, down:.4, height:-.04})
  const above = eyesAt(.5, {up:.21, gap:.16, height:-.22})
  const side = eyesAt(.65, {left:.76, up:.1})
  for (const [sensitivity, delay] of [['balanced',600], ['strict',400]]) {
    for (const away of [above,side]) {
      for (const next of [center,away,blink]) {
        const track = createTracker()
        const read = (frame,t) => track(frame, t, {sensitivity,handwritten:false})
        const deadline = 12_000 + delay
        for (let t = 0; t < deadline; t += 200) assert.equal(read(t < 2000 ? center : away,t).notify,false)
        assert.equal(read(blink,deadline).notify,false)
        assert.equal(read(center,deadline+200).notify,false)
        const result = read(next,deadline+400)
        assert.equal(result.notify, next === away)
        if (next !== away) assert.equal(result.awaySeconds,0)
      }
    }
  }
})

test('blink recovery never counts a gap toward dwell or bridges delayed readings', () => {
  const center = eyesAt(.5)
  const side = eyesAt(.65, {left:.75})
  const blink = eyesAt(.5, {gap:.035, blink:.55, down:.4, height:-.04})
  for (const resume of [2800,3000,3200]) {
    const track = createTracker()
    for (let t = 0; t < 2600; t += 200) track(t < 2000 ? center : side,t)
    assert.equal(track(blink,2600).status,'Facing screen')
    if (resume >= 3000) assert.equal(track(center,2800).status,'Facing screen')
    assert.equal(track(side,resume).status,resume <= 3000 ? 'Looking sideways' : 'Facing screen')
    assert.equal(track(side,resume+600).status,'Looking sideways')
  }
})

test('default tracking learns a steady center once and still detects sustained sideways looks', () => {
  for (const sensitivity of ['balanced','strict']) {
    for (const sign of [-1, 1]) {
      const center = .5 - sign * .05
      const gaze = (delta, score = .65) => eyesAt(center+sign*delta, {[sign > 0 ? 'left' : 'right']:score})
      const options = {sensitivity, handwritten:false}
      const track = createTracker()
      let now = 0
      function hold(frame, duration, status) {
        let result
        for (let i = 0; i < duration; i += 200) result = track(frame, now += 200, options)
        assert.equal(result.status, status)
        return result.reminders
      }
      assert.equal(hold(eyesAt(center), 1800, 'Facing screen'), 0)
      assert.equal(hold(gaze(.13), 12_000, 'Facing screen'), 0)
      assert.equal(hold(gaze(.19), 12_000, 'Looking sideways'), 1)
      assert.equal(hold(gaze(.13), 12_000, 'Facing screen'), 1)
      assert.equal(hold(gaze(.12,.88), 12_000, 'Looking sideways'), 2)
      hold(gaze(-.12), 1600, 'Looking sideways')
      const missingIris = gaze(.13)
      missingIris.faceLandmarks[0][473] = undefined
      hold(eyesAt(center), 1600, 'Facing screen')
      hold(missingIris, 1600, 'Looking sideways')
    }
  }
})

test('starting off-screen, missing frames or a mode change cannot create a stale center', () => {
  const center = eyesAt(.46)
  const side = eyesAt(.59, {left:.6})
  const standard = {sensitivity:'balanced', handwritten:false}
  for (const reset of ['start','gap','missing','mode','calibration']) {
    const track = createTracker()
    let now = 0
    if (reset !== 'start') {
      for (let i=0;i<10;i++) track(center, now+=200)
      if (reset === 'gap') now+=3000
      if (reset === 'missing') track(missing, now+=200)
      if (reset === 'mode') track(center, now+=200, {...standard, sensitivity:'strict'})
      if (reset === 'calibration') track(center, now+=200, {...standard, baseline:readPose(center)})
    }
    for (let i=0;i<70;i++) track(side, now+=200)
    assert.equal(track(side, now+=200).reminders, 1, reset)
  }
})

test('default tracking separates lowered lids from closed eyes after a steady center', () => {
  for (const sensitivity of ['balanced','strict']) {
    const track = createTracker()
    let now = 0
    const hold = frame => {
      let result
      for (let i = 0; i < 10; i++) result = track(frame, now+=200, {sensitivity,handwritten:false})
      return result.status
    }
    hold(eyesAt(.48))
    const bottom = eyesAt(.48,{gap:.085,blink:.24,down:.21,height:-.095})
    assert.equal(hold(bottom), 'Facing screen')
    assert.equal(hold(eyesAt(.48,{gap:.043,blink:.4,down:.42,height:-.03})), 'Looking down')
    assert.equal(hold(bottom), 'Facing screen')
    assert.equal(hold(eyesAt(.48,{gap:.037,blink:.62,down:.42,height:-.04})), 'Eyes closed')
  }
})

test('a measured head dip needs both pitch and nose drop before overriding narrowed eyelids', () => {
  const baseline = readPose(eyesAt(.48))
  for (const handwritten of [false,true]) {
    const track = createTracker()
    const options = {baseline,sensitivity:'balanced',handwritten}
    const shut = face({eyes:closed})
    for (let t=0;t<=1200;t+=200) track(shut, t, options)
    for (const [i,pose] of [{pitch:17},{y:.58},{pitch:17,y:.58}].entries()) {
      const result = track(face({...pose,eyes:closed}), 1400+200*i, options)
      assert.equal(result.status, i < 2 ? 'Eyes closed' : handwritten ? 'Taking notes' : 'Looking down')
    }
  }
})

function capture(target, baseline, frame, closed) {
  const measure = createSample(target, baseline, closed)
  for (let t = 0; t < 4000; t += 200) assert.ok(!measure(t < 1500 ? missing : frame, t).done)
  const result = measure(frame, 4000)
  assert.ok(result.done)
  return result.sample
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
    ...readPose(eyelids(.095, .24, .15)),
    eyes:{closed:readPose(eyelids(.038, .46, .32)), down:readPose(eyelids(.062, .38, .28))},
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
  const tilted = frame => ({...frame, facialTransformationMatrixes:face({pitch}).facialTransformationMatrixes})
  const rest = tilted(eyelids(.095, .24, .15))
  const shut = tilted(eyelids(.038, .46, .32))
  const glance = tilted(eyelids(.062, .38, .28))
  const turn = face({pitch, yaw:37})
  const top = face({pitch, eyes:{eyeLookUpLeft:.2, eyeLookUpRight:.2}})
  const edgeLeft = {eyeLookOutLeft:.32, eyeLookInRight:.34}
  const edgeRight = {eyeLookInLeft:.34, eyeLookOutRight:.32}
  const topLeft = face({pitch, eyes:{...edgeLeft, eyeLookUpLeft:.2, eyeLookUpRight:.2}})
  const topRight = face({pitch, eyes:{...edgeRight, eyeLookUpLeft:.2, eyeLookUpRight:.2}})
  const middleLeft = face({pitch, eyes:{...edgeLeft, eyeLookDownLeft:.15, eyeLookDownRight:.15}})
  const middleRight = face({pitch, eyes:{...edgeRight, eyeLookDownLeft:.15, eyeLookDownRight:.15}})
  const bottomLeft = face({pitch, eyes:{...edgeLeft, eyeLookDownLeft:.19, eyeLookDownRight:.19}})
  const bottomRight = face({pitch, eyes:{...edgeRight, eyeLookDownLeft:.19, eyeLookDownRight:.19}})
  const up = face({pitch, eyes:{eyeLookUpLeft:.36, eyeLookUpRight:.36}})
  const bottom = tilted(eyelids(.09, .26, .19))
  const expectedEyes = {
    closed:readPose(shut), down:readPose(glance), top:readPose(top), up:readPose(up), bottom:readPose(bottom),
    topLeft:readPose(topLeft), topRight:readPose(topRight),
    middleLeft:readPose(middleLeft), middleRight:readPose(middleRight),
    bottomLeft:readPose(bottomLeft), bottomRight:readPose(bottomRight),
  }
  const frames = {
    'Eyes closed':shut, 'Eyes down to the keyboard':glance, 'Eyes closed again':shut,
    'Eyes on the top dot':top, 'Eyes above the screen':up, 'Eyes on the bottom dot':bottom,
    'Eyes on the top left dot':topLeft, 'Eyes on the top right dot':topRight,
    'Eyes on the left dot':middleLeft, 'Eyes on the right dot':middleRight,
    'Eyes on the bottom left dot':bottomLeft, 'Eyes on the bottom right dot':bottomRight,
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
  for (const [side, key] of [
    ['top left','topLeft'], ['top right','topRight'], ['left','middleLeft'], ['right','middleRight'],
    ['bottom left','bottomLeft'], ['bottom right','bottomRight'],
  ]) {
    const partial = createGuide({sensitivity:'balanced', handwritten:false}, 1)
    const skip = 'Eyes on the ' + side + ' dot'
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
  const rest = eyelids(.095, .24, .15)
  guide.read(missing, 0)
  assert.equal(guide.read(face({pitch:42}), 16_200).kind, 'retry')
  guide.retry()
  let view
  for (let t = 17_000; t <= 24_000; t += 200) view = guide.read(rest, t)
  assert.equal(view.kind, 'retry')
  assert.equal(view.canSkip, false)
  assert.match(view.message, /No clear eye movement/)
  guide.retry()
  for (let t = 25_000; t <= 29_000; t += 200) view = guide.read(eyelids(.038, .46, .32), t)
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
  const rest = eyelids(.095, .24, .15)
  const shut = eyelids(.038, .46, .32)
  const glance = eyelids(.062, .38, .28)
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
  sample(eyelids(.065, .36, .229), 2400, 'Looking down')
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

test('custom delays work independently during tracking and ignore camera gaps', () => {
  const options = {sensitivity:'strict', handwritten:true, reminderDelays:{away:1.5, missing:3}}
  const track = createTracker()
  assert.equal(track(face({pitch:30}), 0, options).status, 'Taking notes')
  assert.equal(track(missing, 200, options).status, 'No face detected')
  assert.equal(track(missing, 2000, options).notify, false)
  track(face(), 2200, options)
  const turn = face({yaw:45})
  assert.equal(track(turn, 2400, options).notify, false)
  assert.equal(track(turn, 3899, options).notify, false)
  const glance = track(turn, 3900, options)
  assert.equal(glance.notify, true)
  assert.equal(glance.alertAfter, 1.5)
  options.reminderDelays = {away:10, missing:3}
  assert.equal(track(turn, 4000, options).alertAfter, 1.5)
  assert.equal(track(face(), 4200, options).alert, undefined)
  for (let t = 6000; t <= 17_000; t += 200) {
    const result = track(missing, t, options)
    assert.equal(result.notify, t === 9000)
    assert.equal(result.alert, t >= 9000 ? 'missing' : undefined)
  }
  assert.equal(track(face(), 17_200, options).alert, undefined)
  track(missing, 17_400, options)
  assert.equal(track(missing, 22_000, options).notify, false)
  track(missing, 24_000, options)
  assert.equal(track(missing, 25_000, options).reminders, 3)
})

test('eye-only signals require both eyes and a sustained direction, ignoring blinks and camera gaps', () => {
  for (const [eyes, status] of [
    [left, 'Looking sideways'], [right, 'Looking sideways'], [down, 'Looking down'],
    [{eyeLookUpLeft:.8, eyeLookUpRight:.6}, 'Looking up'], [closed, 'Eyes closed'],
  ]) {
    const sample = createTracker()
    const look = face({eyes})
    assert.equal(sample(look, 0).status, 'Facing screen')
    assert.equal(sample(look, 400).status, 'Facing screen')
    assert.equal(sample(face(), 600).status, 'Facing screen')
    assert.equal(sample(look, 800).status, 'Facing screen')
    assert.equal(sample(look, 5000).status, 'Facing screen')
    assert.equal(sample(look, 5600).status, status)
    for (let t = 6600; t < 15600; t += 1000) assert.equal(sample(look, t).notify, false)
    assert.equal(sample(look, 15600).notify, true)
    assert.equal(sample(face(), 15800).awaySeconds, 0)
  }
  const sample = createTracker()
  for (let t = 0; t <= 12000; t += 200) {
    const oneEye = face({eyes:{eyeBlinkRight:.95, eyeLookDownLeft:.9, eyeLookInLeft:.8}})
    assert.equal(sample(oneEye, t).status, 'Facing screen')
  }
})

function verticalGaze(eyes, left, right) {
  const frame = face({eyes})
  const points = frame.faceLandmarks[0]
  for (const [center, a, b, offset] of [[473, 362, 263, left], [468, 33, 133, right]]) {
    points[a] = {x:.25, y:.4}
    points[b] = {x:.75, y:.6}
    points[center] = {x:.5, y:.5 + offset * .1}
    points[center+2] = {y:points[center].y - .05}
    points[center+4] = {y:points[center].y + .05}
  }
  return frame
}

test('moderate upward scores require two raised irises and return to neutral at the screen edge', () => {
  const gaze = (score, l, r, extra) => verticalGaze({eyeLookUpLeft:score, eyeLookUpRight:score, ...extra}, l, r)
  const neutral = gaze(.14, -.17, -.16)
  const edge = gaze(.20, -.21, -.20)
  const above = gaze(.27, -.24, -.25, {eyeLookOutLeft:.42, eyeLookInRight:.44})
  for (const baseline of [undefined, readPose(neutral)]) {
    for (const sensitivity of ['balanced','strict']) {
      const tracker = createTracker()
      const options = {sensitivity, baseline, handwritten:false}
      let t = 0
      for (const [frame, expected] of [
        [neutral, 'Facing screen'], [edge, 'Facing screen'],
        [gaze(.27, -.25, -.17), 'Facing screen'], [gaze(.27, -.16, -.25), 'Facing screen'],
        [gaze(.27, -.24, -.25, left), 'Looking up'],
        [edge, 'Facing screen'], [above, 'Looking up'], [neutral, 'Facing screen'],
        [gaze(.27, -.24, -.25, {eyeLookOutLeft:.9, eyeLookInRight:.85}), 'Looking sideways'],
      ]) {
        let sample
        for (let i = 0; i < 6; i++) sample = tracker(frame, t += 200, options)
        assert.equal(sample.status, expected)
      }
    }
  }
})

test('a weak downward score needs both irises to move below their resting positions', () => {
  const gaze = (score, l, r) => verticalGaze({eyeLookDownLeft:score, eyeLookDownRight:score}, l, r)
  const check = (frame, baseline) => {
    const track = createTracker()
    const options = {sensitivity:'balanced', handwritten:false, baseline}
    track(frame, 0, options)
    return track(frame, 800, options).status
  }
  const normal = gaze(.28, -.15, -.14)
  assert.equal(check(normal), 'Facing screen')
  assert.equal(check(gaze(.3, -.03, -.14)), 'Facing screen')
  assert.equal(check(gaze(.3, -.03, -.05)), 'Looking down')
  assert.equal(check(gaze(.1, -.03, -.05)), 'Facing screen')
  assert.equal(check(face({eyes:{eyeLookDownLeft:.3, eyeLookDownRight:.3}})), 'Facing screen')

  const baseline = readPose(gaze(.12, -.25, -.23))
  assert.equal(check(normal, baseline), 'Looking down')
  assert.equal(check(gaze(.28, -.15, -.21), baseline), 'Facing screen')
  assert.equal(check(gaze(.19, -.05, -.05), baseline), 'Facing screen')
  assert.equal(check(gaze(.3, -.03, -.05), readPose(normal)), 'Facing screen')
})

test('a short blink every four seconds does not reset a sustained sideways look', () => {
  const sample = createTracker()
  for (let t = 0; t <= 30_000; t += 200) {
    const blink = t > 0 && t % 4000 === 0
    const result = sample(face({eyes:blink ? closed : left}), t)
    if (t >= 600) assert.equal(result.status, 'Looking sideways')
    assert.equal(result.notify, t === 10_600)
  }
  assert.equal(sample(face(), 30_200).reminders, 1)
})

test('sensitivity adjusts head and eye thresholds, with Balanced as the default', () => {
  const check = (pose, sensitivity) => {
    const sample = createTracker()
    const options = sensitivity && {sensitivity, handwritten:false}
    sample(face(pose), 0, options)
    return sample(face(pose), 800, options).status
  }
  for (const pose of [{pitch: 22}, {yaw: 32}, {eyes: left}, {eyes: closed}]) {
    assert.equal(check(pose, 'relaxed'), 'Facing screen')
    assert.notEqual(check(pose), 'Facing screen')
    assert.equal(check(pose), check(pose, 'balanced'))
  }
  for (const pose of [{pitch: 16}, {yaw: 22}, {eyes: {eyeLookInLeft:.3, eyeLookOutRight:.32}}]) {
    assert.equal(check(pose), 'Facing screen')
    assert.notEqual(check(pose, 'strict'), 'Facing screen')
  }
  assert.equal(check({yaw: -65}, 'relaxed'), 'Looking sideways')
  assert.equal(check({pitch: 47}, 'relaxed'), 'Looking down')
})

test('eye sensitivity allows smaller glances and requires a prolonged strong signal in Relaxed', () => {
  for (const [sensitivity, gaze, blink, dwell] of [
    ['balanced', .40, .67, 600], ['strict', .29, .57, 400], ['relaxed', .80, .85, 4000],
  ]) {
    const options = {sensitivity, handwritten:false}
    for (const [threshold, eyes, status] of [
      [gaze, n => ({eyeLookOutLeft:n, eyeLookInRight:n}), 'Looking sideways'],
      [blink, n => ({eyeBlinkLeft:n, eyeBlinkRight:n}), 'Eyes closed'],
    ]) {
      const sample = createTracker()
      const look = (score, time) => sample(face({eyes:eyes(score)}), time, options).status
      for (let t = 0; t <= dwell; t += 200) assert.equal(look(threshold - .01, t), 'Facing screen')
      for (let t = 0; t < dwell; t += 200) assert.equal(look(threshold, dwell + 200 + t), 'Facing screen')
      assert.equal(look(threshold, 2 * dwell + 200), status)
    }
  }
})

test('sensitivity modes detect turns in both directions from the neutral pose', () => {
  for (const [sensitivity, limit] of [['balanced', 26], ['strict', 21], ['relaxed', 48]]) {
    for (const sign of [-1, 1]) {
      const sample = createTracker()
      const options = {sensitivity, handwritten:true}
      const turn = (degrees, time) => sample(face({yaw:sign * degrees}), time, options).status
      assert.equal(turn(limit - .1, 0), 'Facing screen')
      assert.equal(turn(limit, 200), 'Looking sideways')
      assert.equal(turn(limit + 1, 400), 'Looking sideways')
      assert.equal(turn(0, 600), 'Facing screen')
      options.baseline = readPose(face({yaw:sign * 5}))
      assert.equal(turn(5 + limit - .1, 800), 'Facing screen')
      assert.equal(turn(5 + limit, 1000), 'Looking sideways')
      assert.equal(turn(5 - limit, 1200), 'Looking sideways')
    }
  }
})

test('handwritten notes allow downward head or eye movement without counting it as screen time', () => {
  const notes = {sensitivity:'balanced', handwritten:true}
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

function setup(t, {permission, model, deviceId = '', preview = false} = {}) {
  const track = new EventTarget()
  track.stop = t.mock.fn()
  track.getSettings = () => ({deviceId})
  const stream = {getTracks: () => [track], getVideoTracks: () => [track]}
  const getUserMedia = t.mock.fn(async () => permission ?? stream)
  navigator.mediaDevices = {getUserMedia}
  t.after(() => { delete navigator.mediaDevices })
  const video = {play: async () => {}, readyState: 4, currentTime: 1}
  const detector = {detectForVideo: () => face(), close: t.mock.fn()}
  const createDetector = t.mock.fn(async () => model ?? detector)
  const onFrame = t.mock.fn()
  let stopFace
  const onReady = t.mock.fn(() => {
    if (!preview) stopFace = watchFace(video, {onFrame, onError, createDetector})
  })
  const onError = t.mock.fn(() => stop())
  const stopCamera = watchCamera(video, {deviceId, onReady, onError})
  function stop() {
    stopCamera()
    stopFace?.()
  }
  t.after(stop)
  return {video, track, stream, detector, createDetector, getUserMedia, onFrame, onReady, onError, stop}
}

test('manual preview opens only the selected video device and never loads the detector', async t => {
  const {video, stream, track, getUserMedia, createDetector, onReady, stop} = setup(t, {
    preview: true, deviceId: 'external',
  })
  await flush()
  const [constraints] = getUserMedia.mock.calls[0].arguments
  assert.equal(constraints.audio, false)
  assert.deepEqual(constraints.video.deviceId, {exact: 'external'})
  assert.equal(video.srcObject, stream)
  assert.equal(onReady.mock.callCount(), 1)
  assert.equal(createDetector.mock.callCount(), 0)
  stop()
  assert.equal(video.srcObject, null)
  assert.equal(track.stop.mock.callCount(), 1)
})

test('a missing selected camera never silently opens the default camera', async t => {
  const permission = Promise.withResolvers()
  const {onReady, onError, getUserMedia} = setup(t, {deviceId: 'missing', permission: permission.promise})
  await flush()
  permission.reject(new DOMException('Device missing', 'OverconstrainedError'))
  await flush()
  assert.equal(onReady.mock.callCount(), 0)
  assert.equal(getUserMedia.mock.callCount(), 1)
  assert.match(onError.mock.calls[0].arguments[0], /choose another camera/)
})

test('camera samples video only and releases both stream and model on pause', async t => {
  const {video, stream, track, detector, getUserMedia, onFrame, onError, stop} = setup(t)
  await flush()
  assert.equal(getUserMedia.mock.calls[0].arguments[0].audio, false)
  assert.equal(video.srcObject, stream)
  assert.deepEqual(onFrame.mock.calls[0].arguments[0], face())
  stop()
  stop()
  assert.equal(video.srcObject, null)
  assert.equal(track.stop.mock.callCount(), 1)
  assert.equal(detector.close.mock.callCount(), 1)
  assert.equal(onError.mock.callCount(), 0)
})

test('permission denied gives recovery instructions and skips model loading', async t => {
  const permission = Promise.withResolvers()
  const {onError, createDetector} = setup(t, {permission: permission.promise})
  await flush()
  permission.reject(new DOMException('Denied', 'NotAllowedError'))
  await flush()
  assert.match(onError.mock.calls[0].arguments[0], /Camera blocked/)
  assert.equal(createDetector.mock.callCount(), 0)
})

test('permission granted after pause immediately releases the late camera stream', async t => {
  const permission = Promise.withResolvers()
  const {stop, stream, track, createDetector, video} = setup(t, {permission: permission.promise})
  await flush()
  stop()
  permission.resolve(stream)
  await flush()
  assert.equal(track.stop.mock.callCount(), 1)
  assert.equal(video.srcObject, null)
  assert.equal(createDetector.mock.callCount(), 0)
})

test('a model resolving after a break starts is closed without processing frames', async t => {
  const model = Promise.withResolvers()
  const {stop, track, detector, onFrame} = setup(t, {model: model.promise})
  await flush()
  stop()
  assert.equal(track.stop.mock.callCount(), 1)
  model.resolve(detector)
  await flush()
  assert.equal(detector.close.mock.callCount(), 1)
  assert.equal(onFrame.mock.callCount(), 0)
})

test('model load failure releases the camera', async t => {
  const model = Promise.withResolvers()
  const {track, onError} = setup(t, {model: model.promise})
  await flush()
  model.reject(new Error('WASM unavailable'))
  await flush()
  assert.equal(track.stop.mock.callCount(), 1)
  assert.equal(onError.mock.callCount(), 1)
})

test('unplugging the camera clears its preview and closes the detector', async t => {
  const {track, detector, video, onError} = setup(t)
  await flush()
  track.dispatchEvent(new Event('ended'))
  assert.equal(video.srcObject, null)
  assert.equal(detector.close.mock.callCount(), 1)
  assert.match(onError.mock.calls[0].arguments[0], /disconnected/)
})
