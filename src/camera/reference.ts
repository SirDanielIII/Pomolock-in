import type {FaceLandmarkerResult} from '@mediapipe/tasks-vision'
import {isDistinctMonitor} from './monitors.ts'
import {medianPose, readPose, type Pose, type Reference} from './pose.ts'

export type Target = 'closed' | 'down' | 'monitor'

const instructions = {
  closed:'Close both eyes',
  down:'Look down with just your eyes',
  monitor:'Face the other monitor',
}

// Compare relative lid movement and both eyes' model scores. Iris positions
// become unreliable behind closed lids, so they get less weight here.
export function eyeDistance(a: Pose, b: Pose, neutral: Pose) {
  const delta = (key: keyof Pose) => Number.isFinite(a[key] - b[key]) ? a[key] - b[key] : 0
  const lid = (key: 'leftOpen' | 'rightOpen') => delta(key) / Math.max(neutral[key], .04)
  return Math.hypot(lid('leftOpen'), lid('rightOpen'), 1.5 * delta('closed'), delta('down'),
    .6 * delta('leftIrisY'), .6 * delta('rightIrisY'))
}

function validate(target: Target, pose: Pose, base: Reference, closed?: Pose) {
  if (target === 'monitor') {
    if (!isDistinctMonitor(pose, [base, ...base.monitors ?? []])) return 'Turn your head toward a different screen and try again.'
    if (pose.closed > .65) return 'Keep both eyes open and try again.'
    return
  }
  if (Math.abs(pose.yaw - base.yaw) > 12 || Math.abs(pose.pitch - base.pitch) > 12) {
    return 'Keep your head facing the main screen and try again.'
  }
  const change = eyeDistance(pose, base, base)
  if (!Number.isFinite(change) || change < .15) return 'No clear eye movement. Try again in better light.'
  if (target === 'closed') {
    if (pose.closed < base.closed + .08 &&
        (pose.leftOpen > base.leftOpen * .85 || pose.rightOpen > base.rightOpen * .85)) {
      return 'Close both eyes for the full countdown and try again.'
    }
  } else if (!closed || eyeDistance(pose, closed, base) < .10 ||
    (pose.down < base.down + .04 && !(pose.leftIrisY > base.leftIrisY + .03 && pose.rightIrisY > base.rightIrisY + .03))) {
    return 'Keep your eyes open and look down toward the keyboard. Try again.'
  }
}

// Allow time to move, then sample a steady pose. Finish even when no face
// is visible so the user is never left waiting with their eyes closed.
export function createSample(target: Target, baseline: Reference, closed?: Pose) {
  let start: number | undefined
  const poses: Pose[] = []
  return (frame: FaceLandmarkerResult, now: number): {message:string; done?:boolean; sample?:Pose} => {
    start ??= now
    const elapsed = now - start
    if (elapsed >= 1600) {
      const pose = readPose(frame)
      if (pose) poses.push(pose)
    }
    if (elapsed < 4000) return {message:instructions[target] + ' · ' + Math.ceil((4000 - elapsed) / 1000) + 's'}
    if (poses.length < 5) return {done:true, message:'Keep your face visible and try again.'}
    const sample = medianPose(poses)
    const steady = poses.filter(p => Math.abs(p.pitch - sample.pitch) < 7 && Math.abs(p.yaw - sample.yaw) < 7)
    if (steady.length < poses.length * .7) return {done:true, message:'Hold your head steady and try again.'}
    const error = validate(target, sample, baseline, closed)
    if (error) return {done:true, message:error}
    return {done:true, sample, message:target === 'monitor' ? 'Monitor added' : target === 'closed' ? 'Now calibrate downward gaze' : 'Eyes tuned'}
  }
}
