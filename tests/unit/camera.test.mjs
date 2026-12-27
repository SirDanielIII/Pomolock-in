import assert from 'node:assert/strict'
import {setImmediate as flush} from 'node:timers/promises'
import test from 'node:test'
import {watchCamera, watchFace} from '../../src/camera/capture.ts'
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

test('one reminder per continuous ten-second absence, reset after returning', () => {
  const sample = createTracker()
  const away = face({x:.9})
  for (let i = 0; i < 10_000; i += 1000) assert.equal(sample(missing, i).notify, false)
  assert.equal(sample(away, 10_000).notify, true)
  assert.equal(sample(missing, 11_000).notify, false)
  assert.equal(sample(missing, 12_000).awaySeconds, 12)
  assert.equal(sample(face(), 13_000).awaySeconds, 0)
  for (let i = 14_000; i < 24_000; i += 1000) assert.equal(sample(away, i).notify, false)
  const second = sample(away, 24_000)
  assert.equal(second.notify, true)
  assert.equal(second.reminders, 2)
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

function capture(target, baseline, frame, closed) {
  const measure = createSample(target, baseline, closed)
  for (let t = 0; t < 4000; t += 200) assert.ok(!measure(t < 1500 ? missing : frame, t).done)
  const result = measure(frame, 4000)
  assert.ok(result.done)
  return result.sample
}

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

test('Strict alerts once after three continuous missing seconds, even when writing, without counting glances or gaps', () => {
  const options = {sensitivity:'strict', handwritten:true}
  const track = createTracker()
  assert.equal(track(face({pitch:30}), 0, options).status, 'Taking notes')
  assert.equal(track(missing, 200, options).status, 'No face detected')
  assert.equal(track(missing, 2000, options).notify, false)
  track(face(), 2200, options)
  for (let t = 2400; t < 6000; t += 200) assert.equal(track(face({yaw:45}), t, options).notify, false)
  for (let t = 6000; t <= 17_000; t += 200) {
    const result = track(missing, t, options)
    assert.equal(result.notify, t === 9000)
    assert.equal(result.alert, t >= 9000 ? 'missing' : undefined)
  }
  assert.equal(track(face(), 17_200, options).alert, undefined)
  track(missing, 17_400, options)
  assert.equal(track(missing, 22_000, options).notify, false)
  track(missing, 24_000, options)
  assert.equal(track(missing, 25_000, options).reminders, 2)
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

test('a weak downward score needs both irises to move below their resting positions', () => {
  function gaze(score, left, right) {
    const frame = face({eyes:{eyeLookDownLeft:score, eyeLookDownRight:score}})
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

test('Balanced detects turns in both directions starting at 25 degrees from the neutral pose', () => {
  for (const sign of [-1, 1]) {
    const sample = createTracker()
    assert.equal(sample(face({yaw:sign * 24.9}), 0).status, 'Facing screen')
    assert.equal(sample(face({yaw:sign * 25}), 200).status, 'Looking sideways')
    assert.equal(sample(face({yaw:sign * 26}), 400).status, 'Looking sideways')
    assert.equal(sample(face(), 600).status, 'Facing screen')
    const options = {sensitivity:'balanced', handwritten:true, baseline:readPose(face({yaw:sign * 5}))}
    assert.equal(sample(face({yaw:sign * 29.9}), 800, options).status, 'Facing screen')
    assert.equal(sample(face({yaw:sign * 30}), 1000, options).status, 'Looking sideways')
    assert.equal(sample(face({yaw:sign * -20}), 1200, options).status, 'Looking sideways')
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
  for (const frame of [missing, face({pitch:32, yaw:42}), face({eyes: left}), face({eyes: closed})]) {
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
