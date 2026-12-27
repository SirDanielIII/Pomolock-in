import type {FaceLandmarkerResult} from '@mediapipe/tasks-vision'
import {readPose, type Pose, type Reference} from './pose.ts'
import {eyeDistance} from './reference.ts'
import {matchesMonitor} from './monitors.ts'

const limits = {
  relaxed:  {yaw: 50, down: 38, up: 40, offset: .25, dwell: 0},
  balanced: {yaw: 25, down: 20, up: 25, offset: .15, gaze: .38, blink: .65, dwell: 600},
  strict:   {yaw: 20, down: 14, up: 18, offset: .12, gaze: .27, blink: .55, dwell: 400},
}

export type Sensitivity = keyof typeof limits
export interface TrackingOptions {
  sensitivity: Sensitivity
  handwritten: boolean
  baseline?: Reference
}

const defaults: TrackingOptions = {sensitivity: 'balanced', handwritten: false}

function eyeDirection(pose: Pose, {sensitivity, baseline}: TrackingOptions, previous?: string) {
  if (sensitivity === 'relaxed') return
  const {gaze, blink} = limits[sensitivity]
  const tilt = pose.pitch - (baseline?.pitch ?? 0)
  const open = baseline ? Math.max(pose.leftOpen / baseline.leftOpen, pose.rightOpen / baseline.rightOpen) : NaN
  const closing = pose.closed - (baseline?.closed ?? 0)
  const closed = pose.closed >= blink && closing >= .12
  // A calibrated resting score can differ between eyes and camera angles.
  const strong = (key: 'left' | 'right' | 'down' | 'up') =>
    pose[key] >= gaze && pose[key] - (baseline?.[key] ?? 0) >= gaze * .65
  if (!closed && (strong('left') || strong('right'))) return 'Looking sideways'
  // Downward glances and closed eyes can have similar blink scores. When
  // tuned, compare them against each other and the user's natural opening.
  if (baseline?.eyes && Math.abs(tilt) < 13 && Math.abs(pose.yaw - baseline.yaw) < 16) {
    const neutral = eyeDistance(pose, baseline, baseline)
    const shut = eyeDistance(pose, baseline.eyes.closed, baseline)
    const down = eyeDistance(pose, baseline.eyes.down, baseline)
    if (neutral > Math.min(shut, down) && neutral > .12) {
      if (shut < down && (open < .85 || closing > .10)) return 'Eyes closed'
      if (pose.down > baseline.down + .035 ||
          (pose.leftIrisY > baseline.leftIrisY + .03 && pose.rightIrisY > baseline.rightIrisY + .03)) return 'Looking down'
    }
  }
  if (tilt < limits[sensitivity].down && (closed || open < .42 || (open < .60 && closing >= .15))) return 'Eyes closed'
  // Downward eye movements can produce much weaker scores than lateral ones.
  // Require a matching shift in BOTH irises before accepting a weaker score.
  const strict = sensitivity === 'strict'
  const holding = previous === 'Looking down'
  const narrowed = open < .85 && closing > .025
  const shift = holding ? .03 : strict ? .04 : .06
  const lower = (key: 'leftIrisY' | 'rightIrisY') => baseline
    ? pose[key] - baseline[key] >= shift
    : pose[key] >= (strict ? -.14 : -.12)
  const down = pose.down >= (strict || narrowed || holding ? .16 : .20) &&
    pose.down - (baseline?.down ?? 0) >= (holding ? .05 : strict || narrowed ? .07 : .10) &&
    lower('leftIrisY') && lower('rightIrisY')
  if (strong('down') || down) return 'Looking down'
  if (strong('up')) return 'Looking up'
}

type EyeDirection = ReturnType<typeof eyeDirection>

function direction(pose: Pose | undefined, eyes: EyeDirection, {sensitivity, baseline, handwritten}: TrackingOptions) {
  if (!pose) return 'No face detected'
  const limit = limits[sensitivity]
  const yaw = pose.yaw - (baseline?.yaw ?? 0)
  const pitch = pose.pitch - (baseline?.pitch ?? 0)
  const x = baseline?.x ?? .5
  const y = baseline?.y ?? .5
  // Rounding when subtracting the calibration angle can put an exact turn just below the cutoff.
  if (Math.abs(yaw) + 1e-9 >= limit.yaw || eyes === 'Looking sideways') return 'Looking sideways'
  if (pitch <= -limit.up) return 'Looking up'
  if (eyes === 'Eyes closed') return eyes
  if (pose.x < x - limit.offset || pose.x > x + limit.offset || pose.y < y - limit.offset) return 'Off center'
  if (pitch >= limit.down || eyes === 'Looking down') return handwritten ? 'Taking notes' : 'Looking down'
  if (eyes === 'Looking up') return eyes
  return pose.y > y + limit.offset ? 'Off center' : 'Facing screen'
}

export interface Observation {
  status: ReturnType<typeof direction>
  percent: number | null
  reminders: number
  notify: boolean
  alert?: 'missing' | 'away'
  awaySeconds: number
}

const writingGraceMs = 15_000

// A low desk can hide the face before the full downward tilt is visible.
// A partial tilt needs a nose drop too. An eye-only glance is not enough.
function writingPose(pose: Pose, status: Observation['status'], {handwritten, sensitivity, baseline}: TrackingOptions) {
  if (!handwritten || sensitivity === 'strict' ||
      (status !== 'Taking notes' && status !== 'Facing screen' && status !== 'Off center')) return false
  const limit = limits[sensitivity]
  if (Math.abs(pose.x - (baseline?.x ?? .5)) > limit.offset ||
      Math.abs(pose.yaw - (baseline?.yaw ?? 0)) >= limit.yaw) return false
  const tilt = pose.pitch - (baseline?.pitch ?? 0)
  const drop = pose.y - (baseline?.y ?? .5)
  return (status === 'Taking notes' && tilt >= limit.down) || (tilt >= 10 && drop >= .06)
}

export function createTracker() {
  let previousTime: number | undefined
  let previousFacing = false
  let eyeSignal: EyeDirection
  let eyes: EyeDirection
  let eyeSince = 0
  let reference: Pose | undefined
  let writing: {until:number; baseline?:Pose; sensitivity:Sensitivity} | undefined
  let awaySince: number | undefined
  let missingSince: number | undefined
  let alert: Observation['alert']
  let reminders = 0
  let facingMs = 0
  let observedMs = 0

  return (result: FaceLandmarkerResult, now: number, options = defaults): Observation => {
    const elapsed = previousTime === undefined ? 0 : now - previousTime
    // Ignore time lost to sleep or a suspended camera.
    if (elapsed > 2500) {
      awaySince = undefined
      missingSince = undefined
      alert = undefined
      writing = undefined
      eyeSignal = undefined
      eyes = undefined
    } else {
      observedMs += elapsed
      if (previousFacing) facingMs += elapsed
    }
    previousTime = now

    const pose = readPose(result)
    const monitor = options.sensitivity === 'relaxed' && pose &&
      options.baseline?.monitors?.find(screen => matchesMonitor(pose, screen))
    const current = monitor ? {...options, baseline:monitor} : options
    if (current.baseline !== reference) {
      reference = current.baseline
      eyeSignal = eyes = undefined
    }
    const signal = pose && eyeDirection(pose, current, eyes)
    if (signal !== eyeSignal) {
      eyeSignal = signal
      eyeSince = now
    }
    // Keep an established direction through a short blink. Returning to a
    // neutral gaze clears it immediately, as does losing the face.
    if (!signal || now - eyeSince >= limits[options.sensitivity].dwell) eyes = signal
    let status: Observation['status'] = direction(pose, eyes, current)
    if (pose && writingPose(pose, status, options)) {
      writing = {until:now + writingGraceMs, baseline:options.baseline, sensitivity:options.sensitivity}
    } else if (!pose && writing && options.handwritten && now < writing.until &&
      options.baseline === writing.baseline && options.sensitivity === writing.sensitivity) {
      // Only visible evidence of writing can renew the grace period.
      status = 'Taking notes'
    } else {
      writing = undefined
    }
    previousFacing = status === 'Facing screen'
    if (previousFacing || status === 'Taking notes') {
      awaySince = undefined
      alert = undefined
    } else {
      awaySince ??= now
    }
    const awaySeconds = awaySince === undefined ? 0 : Math.floor((now - awaySince) / 1000)
    // Time without a face separately. A glance followed by a single dropped
    // frame shouldn't trigger the accelerated Strict alert.
    if (!pose && options.sensitivity === 'strict') missingSince ??= now
    else missingSince = undefined
    const missing = missingSince !== undefined && now - missingSince >= 3000
    const notify = !alert && (missing || awaySeconds >= 10)
    if (notify) {
      alert = missing ? 'missing' : 'away'
      reminders++
    }
    const percent = observedMs ? Math.round(100 * facingMs / observedMs) : null
    return {status, percent, reminders, notify, alert, awaySeconds}
  }
}
