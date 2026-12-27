import type {FaceLandmarkerResult} from '@mediapipe/tasks-vision'
import {matchesMonitor} from '../tracking/monitors.ts'
import {createCalibration, headSteady, isSideTarget, readPose, sideTargets, type EdgeTarget, type Pose, type Reference} from '../tracking/pose.ts'
import {createSample, instructions, type Target} from '../tracking/reference.ts'
import {createPoseTracker, type Observation, type TrackingOptions} from '../tracking/tracker.ts'

type Step = {
    title: string
    hint: string
    action: 'main' | Target | 'check'
    expected?: Observation['status']
    screen?: number
    motion?: 'eyes' | 'left' | 'right' | 'head'
}

function isEdge(action: Step['action']): action is EdgeTarget {
    return action === 'top' || action === 'bottom' || isSideTarget(action)
}

function stepsFor(options: TrackingOptions, screenCount: number) {
    const relaxed = options.sensitivity === 'relaxed'
    const closedHint = 'Eyes gently closed for four seconds. Keep your head still.'
    const upHint = 'Eyes about a hand’s width above the screen. Keep your chin level.'
    const steps: Step[] = [{
        action: 'main', title: 'Face your main screen', hint: relaxed
            ? 'Eyes on the center of the screen. Sit as you normally work.'
            : 'Eyes on the green dot in the center. Sit as you normally work.',
    }]
    const screens = relaxed ? Array.from({length: screenCount - 1}, (_, i) => i + 2) : []
    if (!relaxed) {
        steps.push(
            {action: 'closed', title: instructions.closed, hint: closedHint},
            {action: 'down', title: 'Eyes down to the keyboard', hint: 'Eyes open and aimed at your keyboard. Keep your head still.'},
            {action: 'top', title: instructions.top, hint: 'Eyes on the green dot at the top of the window. Keep your head still.'},
            {action: 'up', title: instructions.up, hint: upHint},
            {action: 'bottom', title: instructions.bottom, hint: 'Eyes on the green dot at the bottom of the window. Keep your head still.'},
        )
        for (const action of sideTargets) steps.push({
            action, title: instructions[action], hint: 'Eyes on the green dot. Keep your head still.',
        })
    }
    for (const screen of screens) steps.push({
        action: 'monitor', title: 'Face screen ' + screen, hint: 'Turn your head toward the center of another monitor.',
    })

    const check = (title: string, hint: string, expected: Observation['status'], motion?: Step['motion']) =>
        steps.push({action: 'check', title, hint, expected, motion})
    steps.push({
        action: 'check', title: 'Face the main screen again', hint: 'Eyes on the center of your main screen. Blink normally.',
        expected: 'Facing screen', screen: 1,
    })
    if (!relaxed) {
        check('Eyes closed again', closedHint, 'Eyes closed', 'eyes')
        check('Eyes down again', 'Eyes on your keyboard. Keep your head still.', options.handwritten ? 'Taking notes' : 'Looking down', 'eyes')
        check('Eyes up', upHint, 'Looking up', 'eyes')
        for (const side of ['left', 'right'] as const) {
            check('Eyes ' + side, 'Eyes past the ' + side + ' edge of the screen. Keep your head still.', 'Looking sideways', side)
        }
    }
    for (const screen of screens) steps.push({
        action: 'check', title: 'Turn to screen ' + screen, hint: 'Turn your head toward the same spot as before.', expected: 'Facing screen', screen,
    })
    if (!screens.length) check('Turn your head', 'Turn your head to one side, well past the edge of your screen.', 'Looking sideways', 'head')
    if (options.handwritten) check('Tilt your head to write', 'Tilt your head toward your desk as if writing.', 'Taking notes', 'head')
    check('Move out of view', 'Lean fully out of frame for four seconds. This check won’t send a reminder.', 'No face detected')
    return steps
}

// The tracker groups all allowed screens together, and reports the same
// sideways status for a turned head and a glance. Check the requested movement too.
function checkMotion(step: Step, pose: Pose | undefined, reference: Reference) {
    if (!step.screen && !step.motion) return 'match'
    if (!pose) return 'missing'
    if (step.screen) {
        const screen = step.screen === 1 ? reference : reference.monitors?.[step.screen - 2]
        return screen && matchesMonitor(pose, screen) ? 'match' : 'miss'
    }
    const still = headSteady(pose, reference)
    if (step.motion === 'head') return still ? 'miss' : 'match'
    if (!still) return 'moved'
    if (step.motion === 'left' && pose.left <= pose.right) return 'miss'
    if (step.motion === 'right' && pose.right <= pose.left) return 'miss'
    return 'match'
}

type GuideScore = { title: string; matched: number; total: number; advice?: string }
export type GuideView =
    | { kind: 'running'; step: number; total: number; phase: 'Calibrate' | 'Check' | 'Return'; title: string; hint: string; status: string; dot?: 'center' | EdgeTarget }
    | { kind: 'retry'; title: string; message: string; canSkip: boolean }
    | { kind: 'review'; reference: Reference; scores: GuideScore[]; early: boolean }

// Borrow the normal calibration and tracker implementations without sending
// reminders or changing the workspace's reference until the user accepts it.
export function createGuide(options: TrackingOptions, screenCount: number) {
    const steps = stepsFor(options, screenCount)
    const scores: GuideScore[] = []
    let index = 0
    let main: ReturnType<typeof createCalibration> | undefined
    let reference: Reference | undefined
    let closed: Pose | undefined
    let collect: ReturnType<typeof createSample> | undefined
    let track: ReturnType<typeof createPoseTracker> | undefined
    let started: number | undefined
    let returning = false
    let matched = 0, total = 0, missing = 0, moved = 0
    let review: GuideView | undefined
    let repeat: { score: number; early: boolean } | undefined

    function finish(early = true) {
        if (reference) review ??= {kind: 'review', reference, scores, early: repeat?.early ?? early}
        return review
    }

    function reset() {
        main = collect = track = undefined
        started = undefined
        matched = total = missing = moved = 0
    }

    function retryCheck(score: number) {
        if (review?.kind !== 'review' || !scores[score]) return
        index = steps.findIndex(step => step.action === 'check' && step.title === scores[score].title)
        repeat = {score, early: review.early}
        review = undefined
        returning = false
        reset()
    }

    function skipSideDot() {
        if (!isSideTarget(steps[index].action)) return
        returning = true
        reset()
    }

    function read(frame: FaceLandmarkerResult, now: number): GuideView {
        if (review) return review
        const step = steps[index]
        started ??= now
        const elapsed = now - started
        const seconds = (duration: number) => Math.ceil((duration - elapsed) / 1000) + 's'
        const position = repeat ? {step: 1, total: 1} : {step: index + 1, total: steps.length}
        if (returning) {
            const eyes = step.title.startsWith('Eyes')
            if (elapsed < 2500) return {
                kind: 'running', ...position, phase: 'Return',
                title: eyes ? 'Eyes back to center' : 'Back to center',
                hint: eyes ? 'Eyes open and on the center of the screen.' : 'Face your main screen again.', status: seconds(2500)
            }
            returning = false
            index++
            reset()
            return read(frame, now)
        }
        const running = (status: string): GuideView => ({
            kind: 'running', ...position, phase: step.action === 'check' ? 'Check' : 'Calibrate',
            title: step.title, hint: step.hint, status,
            dot: isEdge(step.action) ? step.action : step.action === 'main' && options.sensitivity !== 'relaxed' ? 'center' : undefined,
        })
        const retry = (message: string): GuideView => ({kind: 'retry', title: step.title, message, canSkip: isSideTarget(step.action)})

        if (step.action === 'main') {
            main ??= createCalibration()
            const result = main(frame, now)
            if (!result.baseline && elapsed > 16_000) return retry('Center your face in good light. Adjust the camera angle and hold still for three seconds.')
            if (!result.baseline) return running(result.message)
            reference = result.baseline
        } else if (!reference) {
            return retry('Calibrate the main screen first.')
        } else if (step.action !== 'check') {
            collect ??= createSample(step.action, reference, closed)
            const result = collect(frame, now)
            if (!result.done) return running(seconds(4000))
            if (!result.sample) return retry(result.message)
            if (step.action === 'closed') closed = result.sample
            if (step.action === 'down' && closed) reference.eyes = {closed, down: result.sample}
            if ((step.action === 'up' || isEdge(step.action)) && reference.eyes) {
                reference.eyes[step.action] = result.sample
            }
            if (step.action === 'monitor') reference.monitors = [...reference.monitors ?? [], result.sample]
        } else {
            track ??= createPoseTracker()
            const pose = readPose(frame)
            const sample = track(pose, now, {...options, baseline: reference})
            // Give the user time to move and the tracker time to settle.
            if (elapsed >= 2000) {
                total++
                const motion = checkMotion(step, pose, reference)
                if (motion === 'missing') missing++
                if (motion === 'moved') moved++
                if (sample.status === step.expected && motion === 'match') matched++
            }
            if (elapsed < 4000) return running(seconds(4000) + ' · ' + sample.status)
            if (total < 4) return retry('Too few camera frames. Keep this window visible and try again.')
            const advice = matched >= total * .7 ? undefined
                : missing > total * .3 ? 'Center your face in the light and move closer.'
                    : moved > total * .3 ? 'Eyes only. Your head moved during the check.' : step.hint
            scores[repeat?.score ?? scores.length] = {title: step.title, matched, total, advice}
            if (repeat) return finish()!
        }
        if (index === steps.length - 1) return finish(false)!
        if (step.action === 'main' || step.screen === 1) {
            index++
            reset()
        } else {
            returning = true
            started = now
        }
        return read(frame, now)
    }

    return {
        read, retry: reset, retryCheck, skipSideDot, finish, get canFinish() {
            return !!reference
        }
    }
}
