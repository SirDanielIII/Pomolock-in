import type {FaceLandmarkerResult} from '@mediapipe/tasks-vision'
import {createRestingEyes, headSteady, readPose, type Pose, type Reference} from './pose.ts'
import {eyeDistance} from './reference.ts'
import {matchesMonitor} from './monitors.ts'
import {onScreenEdge} from './edges.ts'
import {tunedVertical, upwardReturn} from './vertical.ts'

const limits = {
    relaxed: {yaw: 48, down: 36, up: 38, offset: .24, gaze: .80, blink: .85, dwell: 4000},
    balanced: {yaw: 26, down: 21, up: 26, offset: .15, gaze: .40, blink: .67, dwell: 600},
    strict: {yaw: 21, down: 15, up: 19, offset: .12, gaze: .29, blink: .57, dwell: 400},
}

export type Sensitivity = keyof typeof limits
export const defaultReminderDelays = {away: 10, missing: 30}
export type ReminderDelays = typeof defaultReminderDelays

export function validDelay(seconds: number) {
    return Number.isFinite(seconds) && seconds > 0
}

export interface TrackingOptions {
    sensitivity: Sensitivity
    handwritten: boolean
    baseline?: Reference
    reminderDelays?: ReminderDelays
}

const defaults: TrackingOptions = {sensitivity: 'balanced', handwritten: false}

type EyeDirection = 'Looking up' | 'Looking down' | 'Looking sideways' | 'Eyes closed' | undefined

function eyeDirection(pose: Pose, options: TrackingOptions, previous?: string, rest?: Pose): EyeDirection {
    const {sensitivity} = options
    const baseline: Reference | undefined = options.baseline ?? rest
    const {gaze, blink} = limits[sensitivity]
    const closing = pose.closed - (baseline?.closed ?? 0)
    const closed = pose.closed >= blink && closing >= .12
    // A calibrated resting score can differ between eyes and camera angles.
    const strong = (key: 'left' | 'right' | 'down' | 'up') => {
        const label = key === 'up' ? 'Looking up' : key === 'down' ? 'Looking down' : 'Looking sideways'
        const threshold = previous === label ? gaze * .9 : gaze
        return pose[key] >= threshold && pose[key] - (baseline?.[key] ?? 0) >= threshold * .65
    }
    // Relaxed allows glances between screens. Only strong, sustained signals
    // count here, so skip the single-screen iris and eyelid calculations.
    const sideways = !closed && (strong('left') || strong('right'))
    if (sensitivity === 'relaxed') {
        if (closed) return 'Eyes closed'
        if (sideways) return 'Looking sideways'
        if (strong('down')) return 'Looking down'
        if (strong('up')) return 'Looking up'
        return
    }

    // Looking above the screen can produce a weak up score and a noisy
    // sideways score. Require both irises to rise before accepting it.
    const strict = sensitivity === 'strict'
    const vertical = baseline?.eyes ? tunedVertical(pose, baseline, strict, previous) : undefined
    const open = baseline ? Math.max(pose.leftOpen / baseline.leftOpen, pose.rightOpen / baseline.rightOpen) : NaN
    const canLookUp = !closed && !(open < .6) && pose.up > pose.down && Math.max(pose.left, pose.right) < .6
    if (canLookUp && vertical === 'Looking up') return vertical
    if (canLookUp && !vertical) {
        const holdingUp = previous === 'Looking up'
        const rise = holdingUp ? .04 : strict ? .045 : .05
        const raised = (key: 'leftIrisY' | 'rightIrisY') => baseline
            ? baseline[key] - pose[key] >= rise
            : pose[key] <= (holdingUp ? -.205 : strict ? -.21 : -.22)
        // With no camera reference, a small upward score and high irises can
        // both be normal at the top of a display. Require a clearer excursion.
        const minimum = baseline ? (strict ? .22 : .23) : (strict ? .26 : .27)
        // A low resting score can keep a clear upward movement below the
        // absolute cutoff. Require both irises to rise and exclude diagonals.
        if (rest && pose.up >= .2 && pose.up - rest.up >= .09 &&
            Math.max(pose.left, pose.right) < .22 &&
            (pose.leftOpen / rest.leftOpen + pose.rightOpen / rest.rightOpen) / 2 >= 1.25 &&
            rest.leftIrisY - pose.leftIrisY >= .04 && rest.rightIrisY - pose.rightIrisY >= .04) return 'Looking up'
        const up = pose.up >= minimum &&
            pose.up - (baseline?.up ?? 0) >= (holdingUp ? .07 : strict ? .08 : .09)
        if (up && raised('leftIrisY') && raised('rightIrisY')) return 'Looking up'
    }
    const side = pose.left > pose.right ? 'left' : 'right'
    if (!closed && pose[side] >= limits.strict.gaze) {
        // A diagonal glance can lower both lids and trigger a sideways score.
        // Only accept it when it matches the measured screen boundary.
        if (baseline && (vertical === 'Facing screen' || vertical === 'Looking down') &&
            onScreenEdge(pose, baseline, vertical)) return
        // With only a temporary center, require corroborating iris travel for
        // moderate scores. Keep strong looks and missing landmarks conservative.
        const travel = ((pose.irisX ?? NaN) - (baseline?.irisX ?? NaN)) * (side === 'left' ? 1 : -1)
        const horizontal = Math.max(pose.down, pose.up) < .3
        // A strong level glance can run out of lateral travel sooner than a
        // diagonal. Keep the full margin when reading an upper corner.
        const level = rest && pose.up < rest.up + .06 && pose.down < rest.down + .05
        const threshold = level && pose[side] >= .72 ? .13 : .16
        if (rest && horizontal && open >= .5 && pose[side] < .8 && travel >= .04 && travel < threshold) return
        if (travel >= threshold && ((horizontal && rest) || vertical === 'Facing screen')) return 'Looking sideways'
    }
    if (sideways) return 'Looking sideways'

    // Downward glances and closed eyes can have similar blink scores. When
    // tuned, compare them against each other and the user's natural opening.
    const tilt = pose.pitch - (baseline?.pitch ?? 0)
    if (baseline?.eyes && Math.abs(tilt) < 13 && Math.abs(pose.yaw - baseline.yaw) < 16) {
        const neutral = eyeDistance(pose, baseline, baseline)
        const shut = eyeDistance(pose, baseline.eyes.closed, baseline)
        const down = eyeDistance(pose, baseline.eyes.down, baseline)
        if (neutral > Math.min(shut, down) && neutral > .13) {
            const bottom = baseline.eyes.bottom
            const edge = bottom ? eyeDistance(pose, bottom, baseline) : Infinity
            if (shut < Math.min(down, edge) && (open < .83 || closing > .11)) return 'Eyes closed'
            const lowered = pose.down > baseline.down + .04 ||
                (pose.leftIrisY > baseline.leftIrisY + .035 && pose.rightIrisY > baseline.rightIrisY + .035)
            if (vertical === 'Looking down' || (!vertical && lowered)) return 'Looking down'
            if (vertical === 'Facing screen' && bottom && !closed && Math.min(edge, down) <= shut) return
        }
    }
    // Downward eye movements can produce much weaker scores than lateral ones.
    // Require a matching shift in BOTH irises before accepting a weaker score.
    const holding = previous === 'Looking down'
    const narrowed = open < .85 && closing > .025
    // Apply the same guard on return so a keyboard glance cannot make the
    // lower edge count as away for the rest of a session.
    const shift = rest && pose.down < .3 ? .09 : holding ? .03 : strict ? .04 : .06
    const lower = (key: 'leftIrisY' | 'rightIrisY') => baseline
        ? pose[key] - baseline[key] >= shift
        : pose[key] >= (strict ? -.14 : -.12)
    const down = pose.down >= (strict || narrowed || holding ? .17 : .21) &&
        pose.down - (baseline?.down ?? 0) >= (holding ? .05 : strict || narrowed ? .07 : .10) &&
        lower('leftIrisY') && lower('rightIrisY')
    // Eyelids follow a downward glance. A strong paired drop with little
    // blink evidence is still a keyboard look even with a small lid opening.
    if (rest && down && pose.down >= .3 && pose.closed < limits.strict.blink) return 'Looking down'
    if (tilt < limits[sensitivity].down && (closed || open < .40 || (open < .58 && closing >= .15))) return 'Eyes closed'
    if (vertical) return vertical === 'Facing screen' ? undefined : vertical
    if (strong('down') || down) return 'Looking down'
    if (strong('up')) return 'Looking up'
}

type ChinLift = 'clear' | 'slight' | undefined

// A large tilt with a matching nose rise stands on its own. Allow a small
// margin on release so tiny shifts in either measurement don't flip the label.
function raisedChin(pose: Pose, {sensitivity, baseline}: TrackingOptions, previous: ChinLift): ChinLift {
    if (!baseline || sensitivity === 'relaxed' || pose.closed >= limits[sensitivity].blink) return
    const tilt = baseline.pitch - pose.pitch
    const rise = baseline.y - pose.y
    if (tilt > 12 && rise >= .03) return 'clear'
    if (previous === 'clear' && tilt >= 10 && rise >= .025) return 'clear'
    // Smaller lifts only resolve a conflicting eye signal. A keyboard glance
    // typically narrows both lids, even if the chin is raised slightly.
    if (tilt < (previous ? 3 : 4) || rise < (previous ? .025 : .03)) return
    const open = Math.min(pose.leftOpen / baseline.leftOpen, pose.rightOpen / baseline.rightOpen)
    if (!Number.isFinite(open) || open < .95) return
    // A strong downward score requires both eyes to open wider than at rest.
    if (pose.down < .5 || open > 1.1) return 'slight'
}

function direction(pose: Pose | undefined, eyes: EyeDirection, lift: ChinLift, {sensitivity, baseline, handwritten}: TrackingOptions) {
    if (!pose) return 'No face detected'
    const limit = limits[sensitivity]
    const yaw = pose.yaw - (baseline?.yaw ?? 0)
    const pitch = pose.pitch - (baseline?.pitch ?? 0)
    const x = baseline?.x ?? .5
    const y = baseline?.y ?? .5
    // Rounding when subtracting the calibration angle can put an exact turn just below the cutoff.
    if (Math.abs(yaw) + 1e-9 >= limit.yaw || eyes === 'Looking sideways') return 'Looking sideways'
    if (pitch <= -limit.up || (lift === 'clear' && eyes !== 'Eyes closed')) return 'Looking up'
    // Looking at a desk foreshortens both eyelids. For a smaller tilt,
    // require a matching drop from the calibrated nose position as well.
    const dipping = baseline && sensitivity === 'balanced' && pitch >= limits.strict.down && pose.y - y >= .06
    if (eyes === 'Eyes closed' && (sensitivity === 'relaxed' || pitch < limit.down && !dipping)) return eyes
    if (pose.x < x - limit.offset || pose.x > x + limit.offset || pose.y < y - limit.offset) return 'Off center'
    if (pitch >= limit.down || dipping || eyes === 'Looking down') return handwritten ? 'Taking notes' : 'Looking down'
    if (eyes === 'Looking up') return eyes
    return pose.y > y + limit.offset ? 'Off center' : 'Facing screen'
}

export interface Observation {
    status: ReturnType<typeof direction>
    percent: number | null
    reminders: number
    notify: boolean
    alert?: keyof ReminderDelays
    alertAfter?: number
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

const interruptionMs = 350

// A single weak sample can break a long gaze, especially in Relaxed where
// it takes four seconds to confirm. Keep the last supported direction for
// a short interruption, but don't count the interruption toward its dwell.
function createEyeFilter() {
    const restingEyes = createRestingEyes()
    let eyeSignal: EyeDirection
    let eyes: EyeDirection
    let eyeSince = 0
    let steadySince = 0
    let confirmedSince = 0
    let interrupted: number | undefined
    let blink: 'closing' | 'reopening' | undefined
    let returningSince: number | undefined
    let onScreenSince: number | undefined
    const recent: { time: number; signal: EyeDirection }[] = []
    return (pose: Pose, now: number, elapsed: number, options: TrackingOptions, lift: ChinLift) => {
        const rest = !options.baseline && options.sensitivity !== 'relaxed'
            ? restingEyes(pose, now, elapsed) : undefined
        const steady = rest && headSteady(pose, rest)
        let signal = eyeDirection(pose, options, eyes, steady && Number.isFinite(pose.irisX) ? rest : undefined)
        // Eye scores are relative to the face. Resolve the conflict before
        // accumulating dwell, or a held down score leaks through on return.
        // In Strict, a raised chin can also just cross the sideways threshold
        // without either the head or irises actually moving sideways.
        const base = options.baseline
        const lateralNoise = signal === 'Looking sideways' && base &&
            (lift === 'clear' || pose.down >= limits.strict.gaze) &&
            Math.max(pose.left, pose.right) < limits.balanced.gaze && Math.abs(pose.yaw - base.yaw) < 12 &&
            Math.abs((pose.irisX ?? NaN) - (base.irisX ?? NaN)) < .05
        const lifted = lift && (signal === 'Looking down' || lateralNoise)
        if (lifted) signal = 'Looking up'
        // A blink can look like a downward glance, then leave one unreadable
        // frame as the lids reopen. Only bridge it if the same gaze resumes.
        const blinking = steady &&
            (eyeSignal === 'Looking up' || eyeSignal === 'Looking sideways') &&
            pose.closed - rest.closed >= .12 && pose.leftOpen < rest.leftOpen * .75 &&
            pose.rightOpen < rest.rightOpen * .75
        // Don't let one run of borderline samples restart the reminder
        // timer, or let the lower release threshold authorize a reminder.
        const returning = !lifted && eyes === 'Looking up' && (!signal || signal === eyes) &&
        options.sensitivity !== 'relaxed' && options.baseline
            ? upwardReturn(pose, options.baseline, options.sensitivity === 'strict') : undefined
        if (returning !== undefined) {
            returningSince ??= now
            // Only consecutive on-screen samples confirm a return. A single
            // blink after a few ambiguous frames must not erase a long look.
            if (returning === 'screen') onScreenSince ??= now
            else onScreenSince = undefined
            if (elapsed <= interruptionMs && now - returningSince < 1100 &&
                (onScreenSince === undefined || now - onScreenSince < interruptionMs)) {
                return {eyes, uncertain: true}
            }
            // The return is confirmed. Skip the generic one-frame grace below.
            signal = eyeSignal = eyes = undefined
            interrupted = undefined
        }
        returningSince = onScreenSince = undefined
        // Smooth competing directions while acquiring a look. Only the last
        // three paired readings within half a second can support a majority.
        recent.push({time: now, signal})
        while (recent.length > 3 || now - recent[0].time > 500) recent.shift()
        const outlier = !eyes && signal && signal !== eyeSignal && recent.length === 3 &&
            recent[0].signal === eyeSignal && recent[1].signal === eyeSignal
        if (interrupted !== undefined) {
            if (blink === 'closing' && !signal && now - interrupted <= interruptionMs) {
                blink = 'reopening'
                return {eyes, uncertain: true}
            }
            const windowMs = blink === 'reopening' ? 500 : interruptionMs
            if (!blinking && signal === eyeSignal && elapsed <= interruptionMs && now - interrupted <= windowMs) {
                eyeSince += now - interrupted
            } else {
                // A second weak frame or a delayed response confirms the release.
                eyeSignal = eyes = undefined
            }
            steadySince = now
            interrupted = undefined
        }
        // Require steady evidence between interruptions. Alternating noise
        // must never build enough dwell to be counted as a sustained look.
        const weak = !signal && (options.baseline || Math.max(pose.up, pose.down, pose.left, pose.right, pose.closed) > 0)
        // A measured blink can also interrupt a glance just as it is confirmed.
        const evidenceStart = blinking ? steadySince : Math.max(steadySince, confirmedSince)
        if (eyeSignal && (weak || outlier || blinking) && elapsed <= interruptionMs &&
            now - elapsed - evidenceStart >= interruptionMs) {
            interrupted = now
            blink = blinking ? 'closing' : undefined
            return {eyes, uncertain: true}
        }
        if (signal !== eyeSignal) {
            eyeSignal = signal
            eyeSince = steadySince = now
        }
        if (!signal || now - eyeSince >= limits[options.sensitivity].dwell) {
            if (eyes !== signal) confirmedSince = now
            eyes = signal
        }
        return {eyes, uncertain: !!eyes && signal !== eyes}
    }
}

export function createTracker() {
    const track = createPoseTracker()
    return (frame: FaceLandmarkerResult, now: number, options = defaults) => track(readPose(frame), now, options)
}

// The guide also inspects the measured head motion, so it can pass the
// same pose here without extracting the landmarks a second time.
export function createPoseTracker() {
    let previousTime: number | undefined
    let previousFacing = false
    let filterEyes: ReturnType<typeof createEyeFilter> | undefined
    let lift: ChinLift
    let reference: Pose | undefined
    let sensitivity: Sensitivity | undefined
    let writing: { until: number; baseline?: Pose; sensitivity: Sensitivity } | undefined
    let interval: { kind: keyof ReminderDelays; since: number } | undefined
    let reminder: { kind: keyof ReminderDelays; delay: number } | undefined
    let reminders = 0
    let facingMs = 0
    let observedMs = 0

    return (pose: Pose | undefined, now: number, options: TrackingOptions): Observation => {
        const elapsed = previousTime === undefined ? 0 : now - previousTime
        // Ignore time lost to sleep or a suspended camera.
        const gap = elapsed > 2500 || elapsed < 0
        if (gap) {
            interval = reminder = undefined
            writing = undefined
        } else {
            observedMs += elapsed
            if (previousFacing) facingMs += elapsed
        }
        previousTime = now

        const monitor = options.sensitivity === 'relaxed' && pose &&
            options.baseline?.monitors?.find(screen => matchesMonitor(pose, screen))
        const current = monitor ? {...options, baseline: monitor} : options
        if (!pose) filterEyes = undefined
        else if (!filterEyes || gap || current.baseline !== reference || current.sensitivity !== sensitivity) {
            reference = current.baseline
            sensitivity = current.sensitivity
            filterEyes = createEyeFilter()
            lift = undefined
        }
        lift = pose && raisedChin(pose, current, elapsed <= interruptionMs ? lift : undefined)
        const gaze = pose && filterEyes?.(pose, now, elapsed, current, lift)
        let status: Observation['status'] = direction(pose, gaze?.eyes, lift, current)
        previousFacing = status === 'Facing screen'
        const delays = options.reminderDelays ?? defaultReminderDelays
        // Switching between a visible glance and a missing face starts a fresh
        // interval. Time face loss even while the writing label stays visible.
        const kind = pose ? 'away' : 'missing'
        if (previousFacing || status === 'Taking notes') interval = undefined
        else if (interval?.kind !== kind) interval = {kind, since: now}
        const elapsedMs = interval ? now - interval.since : 0
        const due = elapsedMs >= delays[kind] * 1000
        if (pose && writingPose(pose, status, options)) {
            writing = {until: now + writingGraceMs, baseline: options.baseline, sensitivity: options.sensitivity}
        } else if (!pose && writing && options.handwritten && now < writing.until && !due &&
            options.baseline === writing.baseline && options.sensitivity === writing.sensitivity) {
            // Only visible evidence of writing can renew the grace period.
            status = 'Taking notes'
        } else {
            writing = undefined
        }
        const focused = previousFacing || status === 'Taking notes'
        // Rearm only on a return to focus, so a single absence gets one popup.
        if (focused) reminder = undefined
        const awaySeconds = focused ? 0 : Math.floor(elapsedMs / 1000)
        const notify = !focused && !reminder && !gaze?.uncertain && due
        if (notify) {
            reminder = {kind, delay: delays[kind]}
            reminders++
        }
        const percent = observedMs ? Math.round(100 * facingMs / observedMs) : null
        return {status, percent, reminders, notify, alert: reminder?.kind, alertAfter: reminder?.delay, awaySeconds}
    }
}
