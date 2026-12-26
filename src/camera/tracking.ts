import type {FaceLandmarkerResult} from '@mediapipe/tasks-vision'
import {readPose, type Pose} from './pose.ts'

const limits = {
  relaxed:  {yaw: 50, down: 38, up: 40, offset: .25, dwell: 0},
  balanced: {yaw: 25, down: 20, up: 25, offset: .15, gaze: .38, blink: .65, dwell: 600},
  strict:   {yaw: 20, down: 14, up: 18, offset: .12, gaze: .27, blink: .55, dwell: 400},
}

export type Sensitivity = keyof typeof limits
export interface TrackingOptions {
  sensitivity: Sensitivity
  handwritten: boolean
  baseline?: Pose
}

const defaults: TrackingOptions = {sensitivity: 'balanced', handwritten: false}

function eyeDirection(pose: Pose, {sensitivity, baseline}: TrackingOptions) {
  if (sensitivity === 'relaxed') return
  const {gaze, blink} = limits[sensitivity]
  if (pose.closed >= blink) return 'Eyes closed'
  // A calibrated resting score can differ between eyes and camera angles.
  const strong = (key: 'left' | 'right' | 'down' | 'up') =>
    pose[key] >= gaze && pose[key] - (baseline?.[key] ?? 0) >= gaze * .65
  if (strong('left') || strong('right')) return 'Looking sideways'
  // Downward eye movements can produce much weaker scores than lateral ones.
  // Require a matching shift in BOTH irises before accepting a weaker score.
  const strict = sensitivity === 'strict'
  const lower = (key: 'leftIrisY' | 'rightIrisY') => baseline
    ? pose[key] - baseline[key] >= (strict ? .04 : .06)
    : pose[key] >= (strict ? -.14 : -.12)
  const down = pose.down >= (strict ? .16 : .20) &&
    pose.down - (baseline?.down ?? 0) >= (strict ? .07 : .10) &&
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
  awaySeconds: number
}

export function createTracker() {
  let previousTime: number | undefined
  let previousFacing = false
  let eyeSignal: EyeDirection
  let eyes: EyeDirection
  let eyeSince = 0
  let awaySince: number | undefined
  let alerted = false
  let reminders = 0
  let facingMs = 0
  let observedMs = 0

  return (result: FaceLandmarkerResult, now: number, options = defaults): Observation => {
    const elapsed = previousTime === undefined ? 0 : now - previousTime
    // Ignore time lost to sleep or a suspended camera.
    if (elapsed > 2500) {
      awaySince = undefined
      eyeSignal = undefined
      eyes = undefined
    } else {
      observedMs += elapsed
      if (previousFacing) facingMs += elapsed
    }
    previousTime = now

    const pose = readPose(result)
    const signal = pose && eyeDirection(pose, options)
    if (signal !== eyeSignal) {
      eyeSignal = signal
      eyeSince = now
    }
    // Keep an established direction through a short blink. Returning to a
    // neutral gaze clears it immediately, as does losing the face.
    if (!signal || now - eyeSince >= limits[options.sensitivity].dwell) eyes = signal
    const status = direction(pose, eyes, options)
    previousFacing = status === 'Facing screen'
    if (previousFacing || status === 'Taking notes') {
      awaySince = undefined
      alerted = false
    } else {
      awaySince ??= now
    }
    const awaySeconds = awaySince === undefined ? 0 : Math.floor((now - awaySince) / 1000)
    const notify = !alerted && awaySeconds >= 10
    if (notify) {
      alerted = true
      reminders++
    }
    const percent = observedMs ? Math.round(100 * facingMs / observedMs) : null
    return {status, percent, reminders, notify, awaySeconds}
  }
}
