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
    irisX?: number
    leftOpen: number
    rightOpen: number
}

export const sideTargets = ['topLeft', 'topRight', 'middleLeft', 'middleRight', 'bottomLeft', 'bottomRight'] as const
export type SideTarget = typeof sideTargets[number]
export const edgeTargets = ['top', 'bottom', ...sideTargets] as const
export type EdgeTarget = typeof edgeTargets[number]

export function isSideTarget(value: string): value is SideTarget {
    return sideTargets.some(target => target === value)
}

// The center is the reference itself. Perimeter samples are optional so
// earlier calibrations and guides finished partway through remain usable.
export interface Reference extends Pose {
    eyes?: { closed: Pose; down: Pose; up?: Pose } & Partial<Record<EdgeTarget, Pose>>
    monitors?: Pose[]
}

export function screenPoints(reference: Reference) {
    return 1 + edgeTargets.filter(key => reference.eyes?.[key]).length
}

// Live measurements and saved profiles must agree on acceptable head positions.
export function outsideCenter(pose: Pose) {
    return Math.abs(pose.x - .5) > .25 || Math.abs(pose.y - .5) > .25 ||
        Math.abs(pose.yaw) > 22 || Math.abs(pose.pitch) > 25
}

export function headSteady(pose: Pose, base: Pose) {
    return Math.abs(pose.pitch - base.pitch) <= 12 && Math.abs(pose.yaw - base.yaw) <= 12
}

// At the requested 640 px camera width, less than 8% of the frame gives
// roughly 50 px across both eyes. Only check front-facing calibration frames.
export function tooFarForEyes(frame: FaceLandmarkerResult) {
    const points = frame.faceLandmarks[0]
    const span = points?.[263]?.x - points?.[33]?.x
    return span > 0 && span < .08
}

const leftLids = [[385, 380], [386, 374], [387, 373]]
const rightLids = [[158, 153], [159, 145], [160, 144]]

// Measure the gap perpendicular to the line between the corners. Comparing
// each eye to its own neutral opening avoids a fixed eyelid-size threshold.
function opening(points: NormalizedLandmark[], start: number, end: number, pairs: number[][]) {
    const a = points[start], b = points[end]
    if (!a || !b) return NaN
    const dx = b.x - a.x, dy = b.y - a.y
    const width2 = dx * dx + dy * dy
    if (!(width2 > 0)) return NaN
    let gap = 0
    for (const [upper, lower] of pairs) {
        const top = points[upper], bottom = points[lower]
        if (!top || !bottom) return NaN
        gap += Math.abs(dx * (bottom.y - top.y) - dy * (bottom.x - top.x))
    }
    return gap / (width2 * pairs.length)
}

// The corners stay steadier than the lids. Measure sideways movement in
// eye widths and the vertical distance below the corner line in iris diameters.
function irisPosition(points: NormalizedLandmark[], center: number, start: number, end: number) {
    const iris = points[center]
    const a = points[start]
    const b = points[end]
    const diameter = points[center + 4]?.y - points[center + 2]?.y
    if (!iris || !a || !b || b.x <= a.x || !(diameter > 0)) return
    const fraction = (iris.x - a.x) / (b.x - a.x)
    if (fraction < 0 || fraction > 1) return
    return {x: fraction, y: (iris.y - a.y - fraction * (b.y - a.y)) / diameter}
}

export function readPose(result: FaceLandmarkerResult): Pose | undefined {
    const points = result.faceLandmarks[0]
    const nose = points?.[1]
    const m = result.facialTransformationMatrixes[0]?.data
    if (!nose || !m || m.length !== 16 || !Math.hypot(m[8], m[9], m[10])) return

    // The third column of MediaPipe's transform is the forward axis of the face.
    // Camera coordinates have positive Y up. A downward tilt gives positive pitch.
    const degrees = 180 / Math.PI
    // Keep only eye scores. Avoid allocating a [name, score] tuple for every
    // facial expression on every camera frame.
    const scores: Record<string, number> = {}
    for (const {categoryName, score} of result.faceBlendshapes[0]?.categories ?? []) {
        if (categoryName.startsWith('eye')) scores[categoryName] = score
    }
    // Both eyes must agree. Looking to one side turns one eye in and the other out.
    const pair = (left: string, right = left) =>
        Math.min(scores[left + 'Left'] ?? 0, scores[right + 'Right'] ?? 0)
    const leftIris = irisPosition(points, 473, 362, 263)
    const rightIris = irisPosition(points, 468, 33, 133)
    return {
        x: nose.x, y: nose.y,
        yaw: Math.atan2(m[8], m[10]) * degrees,
        pitch: Math.atan2(-m[9], Math.hypot(m[8], m[10])) * degrees,
        down: pair('eyeLookDown'),
        up: pair('eyeLookUp'),
        left: pair('eyeLookOut', 'eyeLookIn'),
        right: pair('eyeLookIn', 'eyeLookOut'),
        closed: pair('eyeBlink'),
        leftIrisY: leftIris?.y ?? NaN,
        rightIrisY: rightIris?.y ?? NaN,
        irisX: leftIris && rightIris ? (leftIris.x + rightIris.x) / 2 : NaN,
        leftOpen: opening(points, 362, 263, leftLids),
        rightOpen: opening(points, 33, 133, rightLids),
    }
}

export function medianPose(poses: Pose[]): Pose {
    const result = {...poses[0]}
    for (const key of Object.keys(result) as (keyof Pose)[]) {
        const values = poses.map(p => p[key] ?? NaN).filter(Number.isFinite).sort((a, b) => a - b)
        result[key] = values[Math.floor(values.length / 2)] ?? NaN
    }
    return result
}

// With no saved setup, use a short run of steady, forward-facing frames
// to estimate eye movement relative to rest. Never learn a new normal from
// a sustained glance. The eye filter owns this reference for its lifetime.
export function createRestingEyes() {
    const samples: Pose[] = []
    let rest: Pose | undefined
    let start = 0
    return (pose: Pose, now: number, elapsed: number) => {
        if (rest) return rest
        const first = samples[0]
        const x = pose.irisX ?? NaN
        if (!(Math.abs(x - .5) <= .1) ||
            !(pose.leftOpen > .04 && pose.rightOpen > .04) ||
            Math.max(pose.left, pose.right, pose.down) >= .21 || pose.up >= .26 || pose.closed >= .5 ||
            Math.abs(pose.x - .5) > .12 || Math.abs(pose.y - .5) > .12 ||
            Math.abs(pose.yaw) > 12 || Math.abs(pose.pitch) >= 15) {
            samples.length = 0
            return
        }
        if (first && (elapsed > 350 || elapsed <= 0 || Math.abs(first.yaw - pose.yaw) > 4 ||
            Math.abs(first.pitch - pose.pitch) > 4 || Math.abs((first.irisX ?? x) - x) > .04)) {
            samples.length = 0
        }
        if (!samples.length) start = now
        samples.push(pose)
        if (samples.length >= 6 && now - start >= 1000) {
            rest = medianPose(samples)
            samples.length = 0
        }
        return rest
    }
}

// A median keeps a single blink or noisy frame from shifting the reference.
export function createCalibration() {
    const poses: Pose[] = []
    let start = 0
    let last = 0
    return (result: FaceLandmarkerResult, now: number): { message: string; baseline?: Pose } => {
        const pose = readPose(result)
        if (!pose || outsideCenter(pose)) {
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
        if (remaining > 0) return {message: 'Eyes on the center of the screen · ' + Math.ceil(remaining / 1000) + 's'}

        const baseline = medianPose(poses)
        poses.length = 0
        if (baseline.closed > .5 || Math.max(baseline.left, baseline.right, baseline.down, baseline.up) > .5) {
            return {message: 'Eyes on the center of the screen'}
        }
        return {message: 'Calibrated', baseline}
    }
}
