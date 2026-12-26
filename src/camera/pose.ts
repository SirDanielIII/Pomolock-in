import type {FaceLandmarkerResult, NormalizedLandmark} from '@mediapipe/tasks-vision'

export interface Pose {
  x: number
  y: number
  yaw: number
  pitch: number
  down: number
  up: number
  left: number
  right: number
  closed: number
  leftIrisY: number
  rightIrisY: number
}

// Measure the iris below the line joining the two eye corners in units of
// iris diameter. The corners stay steadier than the lids during a downward look.
function irisY(points: NormalizedLandmark[], center: number, start: number, end: number) {
  const iris = points[center]
  const a = points[start]
  const b = points[end]
  const diameter = points[center + 4]?.y - points[center + 2]?.y
  if (!iris || !a || !b || b.x <= a.x || !(diameter > 0)) return NaN
  const fraction = (iris.x - a.x) / (b.x - a.x)
  if (fraction < 0 || fraction > 1) return NaN
  return (iris.y - a.y - fraction * (b.y - a.y)) / diameter
}

export function readPose(result: FaceLandmarkerResult): Pose | undefined {
  const points = result.faceLandmarks[0]
  const nose = points?.[1]
  const m = result.facialTransformationMatrixes[0]?.data
  if (!nose || !m || m.length !== 16 || !Math.hypot(m[8], m[9], m[10])) return

  // The third column of MediaPipe's transform is the forward axis of the face.
  // Camera coordinates have positive Y up. A downward tilt gives positive pitch.
  const degrees = 180 / Math.PI
  const scores = new Map(result.faceBlendshapes[0]?.categories.map(c => [c.categoryName, c.score]))
  // Both eyes must agree. Looking to one side turns one eye in and the other out.
  const pair = (left: string, right = left) =>
    Math.min(scores.get(left + 'Left') ?? 0, scores.get(right + 'Right') ?? 0)
  return {
    x: nose.x, y: nose.y,
    yaw: Math.atan2(m[8], m[10]) * degrees,
    pitch: Math.atan2(-m[9], Math.hypot(m[8], m[10])) * degrees,
    down: pair('eyeLookDown'),
    up: pair('eyeLookUp'),
    left: pair('eyeLookOut', 'eyeLookIn'),
    right: pair('eyeLookIn', 'eyeLookOut'),
    closed: pair('eyeBlink'),
    leftIrisY: irisY(points, 473, 362, 263),
    rightIrisY: irisY(points, 468, 33, 133),
  }
}

// Keep just the neutral values for this camera in memory. A median keeps a
// single blink or a noisy frame from shifting the reference for the session.
export function createCalibration() {
  const poses: Pose[] = []
  let start = 0
  let last = 0
  return (result: FaceLandmarkerResult, now: number): {message: string; baseline?: Pose} => {
    const pose = readPose(result)
    if (!pose || Math.abs(pose.x - .5) > .25 || Math.abs(pose.y - .5) > .25 ||
        Math.abs(pose.yaw) > 22 || Math.abs(pose.pitch) > 25) {
      poses.length = 0
      return {message: pose ? 'Face the screen to calibrate' : 'Move into view to calibrate'}
    }
    const first = poses[0]
    if (!first || now - last > 1000 || Math.abs(first.yaw - pose.yaw) > 8 ||
        Math.abs(first.pitch - pose.pitch) > 8) {
      poses.length = 0
      start = now
    }
    last = now
    poses.push(pose)
    const remaining = 3000 - (now - start)
    if (remaining > 0) return {message: 'Look at the screen · ' + Math.ceil(remaining / 1000) + 's'}

    const baseline = {...pose}
    for (const key of Object.keys(baseline) as (keyof Pose)[]) {
      const values = poses.map(p => p[key]).filter(Number.isFinite).sort((a, b) => a - b)
      baseline[key] = values[Math.floor(values.length / 2)] ?? NaN
    }
    poses.length = 0
    if (baseline.closed > .5 || Math.max(baseline.left, baseline.right, baseline.down, baseline.up) > .5) {
      return {message: 'Keep your eyes on the screen'}
    }
    return {message: 'Calibrated', baseline}
  }
}
