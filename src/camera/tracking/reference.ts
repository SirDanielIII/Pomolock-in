import type {FaceLandmarkerResult} from '@mediapipe/tasks-vision'
import {isDistinctMonitor} from './monitors.ts'
import {headSteady, isSideTarget, medianPose, readPose, tooFarForEyes, type EdgeTarget, type Pose, type Reference} from './pose.ts'
import {verticalChange, verticalRange} from './vertical.ts'
import {sideFor, validSide} from './edges.ts'

export type Target = 'closed' | 'down' | 'up' | 'monitor' | EdgeTarget

export const instructions = {
    closed: 'Eyes closed',
    down: 'Eyes down toward the keyboard',
    top: 'Eyes on the top dot',
    topLeft: 'Eyes on the top left dot',
    topRight: 'Eyes on the top right dot',
    middleLeft: 'Eyes on the left dot',
    middleRight: 'Eyes on the right dot',
    bottomLeft: 'Eyes on the bottom left dot',
    bottomRight: 'Eyes on the bottom right dot',
    up: 'Eyes above the screen',
    bottom: 'Eyes on the bottom dot',
    monitor: 'Face the other monitor',
}

// Compare relative lid movement and both eyes' model scores. Iris positions
// become unreliable behind closed lids, so they get less weight here.
export function eyeDistance(a: Pose, b: Pose, neutral: Pose) {
    const delta = (key: 'leftOpen' | 'rightOpen' | 'closed' | 'down' | 'leftIrisY' | 'rightIrisY') =>
        Number.isFinite(a[key] - b[key]) ? a[key] - b[key] : 0
    const lid = (key: 'leftOpen' | 'rightOpen') => Number.isFinite(neutral[key]) ? delta(key) / Math.max(neutral[key], .04) : 0
    return Math.hypot(lid('leftOpen'), lid('rightOpen'), 1.5 * delta('closed'), delta('down'),
        .6 * delta('leftIrisY'), .6 * delta('rightIrisY'))
}

function validate(target: Target, pose: Pose, base: Reference, closed?: Pose) {
    if (target === 'monitor') {
        if (!isDistinctMonitor(pose, [base, ...base.monitors ?? []])) return 'Turn your head toward a different screen and try again.'
        if (pose.closed > .65) return 'Eyes open. Try again.'
        return
    }
    if (!headSteady(pose, base)) return 'Keep your head facing the main screen and try again.'
    if (target === 'closed') {
        const change = eyeDistance(pose, base, base)
        if (!Number.isFinite(change) || change < .15) return 'No clear eye movement. Try again in better light.'
        const narrowed = pose.leftOpen <= base.leftOpen * .85 && pose.rightOpen <= base.rightOpen * .85
        if (pose.closed < base.closed + .08 && !narrowed) {
            return 'Eyes closed for the full countdown. Try again.'
        }
        return
    }
    const shut = closed ?? base.eyes?.closed
    if (!shut || eyeDistance(pose, shut, base) < .10) return 'Eyes open. Try again in better light.'
    if (target === 'down') {
        if (verticalChange(pose, base, 'down') < .065) {
            return 'Eyes down toward the keyboard. Keep your head still and try again.'
        }
    } else if (target === 'up') {
        if (!base.eyes?.top || !verticalRange(base, 'up', base.eyes.top, pose)) {
            return 'Eyes farther above the screen. The last reading was too close to the top edge.'
        }
    } else if (target === 'top') {
        if (verticalChange(pose, base, 'down') > .08) return 'Eyes on the top dot. Try again.'
    } else if (isSideTarget(target)) {
        if (!validSide(pose, base, target)) return instructions[target] + '. Keep your head facing forward and try again.'
    } else if (!base.eyes || verticalChange(pose, base, 'up') > .08 ||
        !verticalRange(base, 'down', pose, base.eyes.down)) {
        return 'Eyes on the bottom dot. The last reading was too close to the keyboard.'
    }
}

// Allow time to move, then sample a steady pose. Finish even when no face
// is visible so the user is never left waiting with their eyes closed.
export function createSample(target: Target, baseline: Reference, closed?: Pose) {
    let start: number | undefined
    let distant = 0
    const poses: Pose[] = []
    return (frame: FaceLandmarkerResult, now: number): { message: string; done?: boolean; sample?: Pose } => {
        start ??= now
        const elapsed = now - start
        if (elapsed >= 1600) {
            const pose = readPose(frame)
            if (pose) {
                poses.push(pose)
                if (target !== 'monitor' && tooFarForEyes(frame)) distant++
            }
        }
        if (elapsed < 4000) return {message: instructions[target] + ' · ' + Math.ceil((4000 - elapsed) / 1000) + 's'}
        if (poses.length < 5) return {done: true, message: 'Keep your face visible and try again.'}
        if (distant > poses.length / 2) return {done: true, message: 'Move closer so the camera can see both eyes clearly.'}
        const sample = medianPose(poses)
        const steady = poses.filter(p => Math.abs(p.pitch - sample.pitch) < 7 && Math.abs(p.yaw - sample.yaw) < 7)
        if (steady.length < poses.length * .7) return {done: true, message: 'Hold your head steady and try again.'}
        const error = validate(target, sample, baseline, closed)
        if (error) return {done: true, message: error}
        if (target !== 'closed' && target !== 'monitor') {
            const side = isSideTarget(target) ? sideFor(target) : undefined
            const signal = (p: Pose) => side ? p[side] : verticalChange(p, baseline, target === 'up' || target === 'top' ? 'up' : 'down')
            const change = signal(sample)
            const tolerance = side ? .18 : .10
            const consistent = steady.filter(p => Math.abs(signal(p) - change) < tolerance)
            if (consistent.length < steady.length * .7) {
                return {done: true, message: 'Eyes on the same spot until the beep. Check your lighting and try again.'}
            }
        }
        return {done: true, sample, message: target === 'monitor' ? 'Monitor added' : 'Eye sample captured'}
    }
}
