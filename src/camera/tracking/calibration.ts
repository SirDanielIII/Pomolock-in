import {isDistinctMonitor} from './monitors.ts'
import {edgeTargets, headSteady, isSideTarget, outsideCenter, type Pose, type Reference} from './pose.ts'
import {verticalRange} from './vertical.ts'
import {validSide} from './edges.ts'

// Chrome's local storage uses JSON. Missing iris / eyelid measurements can
// be NaN in the detector and come back as null. Never turn those into zeros.
function readSample(value: unknown): Pose | undefined {
    if (!value || typeof value !== 'object') return
    const sample = value as Record<string, unknown>
    const pose = {} as Pose
    for (const field of ['x', 'y', 'yaw', 'pitch', 'left', 'right', 'up', 'down', 'closed'] as const) {
        const n = sample[field]
        if (typeof n !== 'number' || !Number.isFinite(n)) return
        if (field === 'yaw' || field === 'pitch' ? Math.abs(n) > 180 : n < 0 || n > 1) return
        pose[field] = n
    }
    for (const field of ['leftOpen', 'rightOpen', 'leftIrisY', 'rightIrisY'] as const) {
        const n = sample[field]
        if (n !== null && (typeof n !== 'number' || !Number.isFinite(n))) return
        pose[field] = n ?? NaN
    }
    if ('irisX' in sample) {
        const x = sample.irisX
        if (x !== null && (typeof x !== 'number' || !Number.isFinite(x) || x < 0 || x > 1)) return
        pose.irisX = x ?? NaN
    }
    return pose
}

export function readCalibration(record: unknown): Reference | undefined {
    if (!record || typeof record !== 'object' || !('version' in record) || record.version !== 1) return
    const base: Reference | undefined = readSample(record)
    if (!base || outsideCenter(base)) return
    if ('eyes' in record) {
        const eyes = record.eyes
        if (!eyes || typeof eyes !== 'object' || !('closed' in eyes) || !('down' in eyes)) return
        const closed = readSample(eyes.closed)
        const down = readSample(eyes.down)
        if (!closed || !down) return
        base.eyes = {closed, down}
        for (const key of [...edgeTargets, 'up'] as const) {
            if (!(key in eyes)) continue
            const pose = readSample((eyes as Record<string, unknown>)[key])
            if (!pose || !headSteady(pose, base)) return
            if (isSideTarget(key) && !validSide(pose, base, key)) return
            base.eyes[key] = pose
        }
        const {top, up, bottom} = base.eyes
        if (up && (!top || !verticalRange(base, 'up', top, up))) return
        if (bottom && !verticalRange(base, 'down', bottom, down)) return
    }
    if ('monitors' in record) {
        if (!Array.isArray(record.monitors) || record.monitors.length > 2) return
        base.monitors = []
        for (const entry of record.monitors) {
            const screen = readSample(entry)
            if (!screen || !isDistinctMonitor(screen, [base, ...base.monitors])) return
            base.monitors.push(screen)
        }
    }
    return base
}
