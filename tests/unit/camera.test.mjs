import assert from 'node:assert/strict'
import test from 'node:test'
import {readPose} from '../../src/camera/pose.ts'
import {createTracker} from '../../src/camera/tracking.ts'
import {closed, down, face, left, missing, right, setIris} from './camera-fixtures.mjs'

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

// Horizontal position is a fraction of the visible eye width. Different
// cameras need not measure the center at exactly half an eye.
function eyesAt(x, {gap = .12, blink = .1, down = .09, height = -.16, ...gaze} = {}) {
  const result = face({gap, blink, down, ...gaze})
  for (const i of [473,468]) setIris(result.faceLandmarks[0], i, .3 + .2*x, .5 + .08*height, .04)
  return result
}

// Run each sequence on a single tracker. A new tracker would lose the
// resting pose, the eye filter's history and the reminder count.
function holdGaze(sensitivity, baseline) {
  const track = createTracker()
  const options = {sensitivity, baseline, handwritten:false}
  let now = 0
  return (frame, status, duration = 2000) => {
    let result
    for (let i = 0; i < duration; i += 200) result = track(frame, now += 200, options)
    assert.equal(result.status, status)
    return result.reminders
  }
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
    const hold = holdGaze(sensitivity)
    for (const frame of [rest,top,noisy,above,top]) {
      hold(frame, frame === above ? 'Looking up' : 'Facing screen')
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
      const hold = holdGaze(sensitivity)
      assert.equal(hold(eyesAt(center), 'Facing screen', 1800), 0)
      assert.equal(hold(gaze(.13), 'Facing screen', 12_000), 0)
      assert.equal(hold(gaze(.19), 'Looking sideways', 12_000), 1)
      assert.equal(hold(gaze(.13), 'Facing screen', 12_000), 1)
      assert.equal(hold(gaze(.12,.88), 'Looking sideways', 12_000), 2)
      hold(gaze(-.12), 'Looking sideways', 1600)
      const missingIris = gaze(.13)
      missingIris.faceLandmarks[0][473] = undefined
      hold(eyesAt(center), 'Facing screen', 1600)
      hold(missingIris, 'Looking sideways', 1600)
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
    const hold = holdGaze(sensitivity)
    hold(eyesAt(.48), 'Facing screen')
    const bottom = eyesAt(.48,{gap:.085,blink:.24,down:.21,height:-.095})
    hold(bottom, 'Facing screen')
    hold(eyesAt(.48,{gap:.043,blink:.4,down:.42,height:-.03}), 'Looking down')
    hold(bottom, 'Facing screen')
    hold(eyesAt(.48,{gap:.037,blink:.62,down:.42,height:-.04}), 'Eyes closed')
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
    setIris(points, center, .5, .5 + offset * .1, .05)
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
      const hold = holdGaze(sensitivity, baseline)
      for (const [frame, expected] of [
        [neutral, 'Facing screen'], [edge, 'Facing screen'],
        [gaze(.27, -.25, -.17), 'Facing screen'], [gaze(.27, -.16, -.25), 'Facing screen'],
        [gaze(.27, -.24, -.25, left), 'Looking up'],
        [edge, 'Facing screen'], [above, 'Looking up'], [neutral, 'Facing screen'],
        [gaze(.27, -.24, -.25, {eyeLookOutLeft:.9, eyeLookInRight:.85}), 'Looking sideways'],
      ]) {
        hold(frame, expected, 1200)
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
