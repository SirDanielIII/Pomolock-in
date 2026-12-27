export interface TimerSettings {
    workDuration: number
    breakDuration: number
    loops: number
}

export interface TimerState extends TimerSettings {
    // The workspace also receives phase changes made in the toolbar popup.
    manualTransition?: 'skip' | 'stop'
    loopsCurrent: number
    isWorkPhase: boolean
    timerRunning: boolean
    // Seconds at start or pause. While running, endsAt (Unix ms) is authoritative.
    remainingTime: number
    endsAt: number | null
    stats: { completed: number; away: number; distractions: number; finished: boolean }
}

export type TimerMessage =
    | { action: 'get' | 'start' | 'pause' | 'stop' | 'skip' | 'reset' | 'distracted' }
    | { action: 'away'; missingFace?: boolean }
    | ({ action: 'configure' } & TimerSettings)
export type TimerResponse = { timer: TimerState } | { error: string }
export type TimerEvent = 'start' | 'pause' | 'stop' | 'reset' | 'work' | 'break' | 'complete' | 'away' | 'distracted'

export const DEFAULT_TIMER: TimerState = {
    workDuration: 40 * 60,
    breakDuration: 10 * 60,
    loops: 3,
    loopsCurrent: 1,
    isWorkPhase: true,
    timerRunning: false,
    remainingTime: 40 * 60,
    endsAt: null,
    stats: {completed: 0, away: 0, distractions: 0, finished: false},
}

function idle({workDuration, breakDuration, loops}: TimerSettings): TimerState {
    return {...DEFAULT_TIMER, workDuration, breakDuration, loops, remainingTime: workDuration}
}

export function isIdle(timer: TimerState) {
    return !timer.timerRunning && timer.isWorkPhase && timer.loopsCurrent === 1 &&
        timer.remainingTime === timer.workDuration
}

function validDuration(seconds: number) {
    return Number.isFinite(seconds) && seconds > 0 && Number.isFinite(seconds * 1000)
}

export function durationMinutes(seconds: number) {
    // Hide floating-point noise when converting user-entered minutes back from seconds.
    return Number((seconds / 60).toPrecision(15))
}

function milliseconds(seconds: number) {
    // Every positive duration must advance the deadline, even below clock precision.
    // Zero remaining seconds on a legacy timer means a pending phase change.
    return seconds === 0 ? 0 : Math.max(1, Math.round(seconds * 1000))
}

function validLoops(loops: number) {
    return Number.isSafeInteger(loops) && loops > 0
}

// v1 synced the whole countdown. Import it once, then sync just the settings.
export function migrateTimer(old: Partial<TimerState>, now = Date.now()): TimerState {
    const {workDuration = 0, breakDuration = 0, loops = 0, loopsCurrent = 0} = old
    const settings = {
        workDuration: validDuration(workDuration) ? workDuration : DEFAULT_TIMER.workDuration,
        breakDuration: validDuration(breakDuration) ? breakDuration : DEFAULT_TIMER.breakDuration,
        loops: validLoops(loops) ? loops : DEFAULT_TIMER.loops,
    }
    const isWorkPhase = old.isWorkPhase !== false
    const duration = isWorkPhase ? settings.workDuration : settings.breakDuration
    const {remainingTime = duration} = old
    const remaining = Number.isFinite(remainingTime) ? Math.max(0, Math.min(duration, remainingTime)) : duration
    const timerRunning = old.timerRunning === true
    return {
        ...idle(settings),
        loopsCurrent: validLoops(loopsCurrent) && loopsCurrent <= settings.loops ? loopsCurrent : 1,
        isWorkPhase,
        timerRunning,
        remainingTime: remaining,
        endsAt: timerRunning ? now + milliseconds(remaining) : null,
    }
}

export function remainingSeconds(timer: TimerState, now = Date.now()) {
    const remaining = timer.endsAt === null ? milliseconds(timer.remainingTime) : timer.endsAt - now
    return Math.max(0, Math.ceil(remaining / 1000))
}

function nextPhase(timer: TimerState, boundary: number, skipped: boolean): TimerState {
    if (!timer.isWorkPhase && timer.loopsCurrent === timer.loops) {
        return {...idle(timer), stats: {...timer.stats, finished: true}}
    }
    const remainingTime = timer.isWorkPhase ? timer.breakDuration : timer.workDuration
    return {
        ...timer,
        isWorkPhase: !timer.isWorkPhase,
        loopsCurrent: timer.loopsCurrent + (timer.isWorkPhase ? 0 : 1),
        remainingTime,
        endsAt: boundary + milliseconds(remainingTime),
        stats: timer.isWorkPhase && !skipped
            ? {...timer.stats, completed: timer.stats.completed + 1}
            : timer.stats,
    }
}

function phaseEvent(timer: TimerState): TimerEvent {
    if (!timer.timerRunning) return 'complete'
    return timer.isWorkPhase ? 'work' : 'break'
}

interface Transition {
    timer: TimerState
    event?: TimerEvent
    skipped?: boolean
}

export function transition(timer: TimerState, message: TimerMessage, now = Date.now()): Transition {
    // A suspended worker can wake many phases late. Anchor each phase to its
    // original boundary and emit only the last notification.
    let event: TimerEvent | undefined
    while (timer.endsAt !== null && timer.endsAt <= now) {
        // Catch up large sessions without replaying every elapsed round after sleep.
        // A full round returns to the same phase and completes one focus block.
        const period = milliseconds(timer.workDuration) + milliseconds(timer.breakDuration)
        const rounds = Math.min(timer.loops - timer.loopsCurrent, Math.floor((now - timer.endsAt) / period))
        let boundary = timer.endsAt
        if (rounds > 0) {
            boundary += rounds * period
            timer = {
                ...timer, loopsCurrent: timer.loopsCurrent + rounds,
                stats: {...timer.stats, completed: timer.stats.completed + rounds},
            }
        }
        timer = nextPhase(timer, boundary, false)
        event = phaseEvent(timer)
    }

    switch (message.action) {
        case 'configure': {
            if (timer.timerRunning) throw new Error('Pause the timer before changing settings.')
            if (!validDuration(message.workDuration) || !validDuration(message.breakDuration)) {
                throw new Error('Focus and break times must be greater than zero.')
            }
            if (!validLoops(message.loops)) {
                throw new Error('Enter a positive whole number of rounds.')
            }
            return {timer: idle(message)}
        }
        case 'start':
            if (!timer.timerRunning) {
                return {
                    timer: {
                        ...timer,
                        timerRunning: true,
                        endsAt: now + milliseconds(timer.remainingTime),
                        stats: timer.stats.finished ? DEFAULT_TIMER.stats : timer.stats,
                    },
                    event: 'start',
                }
            }
            break
        case 'pause':
        case 'distracted': {
            const distracted = message.action === 'distracted'
            if (timer.endsAt !== null && (!distracted || timer.isWorkPhase)) {
                return {
                    timer: {
                        ...timer,
                        timerRunning: false,
                        remainingTime: (timer.endsAt - now) / 1000,
                        endsAt: null,
                        stats: distracted ? {...timer.stats, distractions: timer.stats.distractions + 1} : timer.stats,
                    },
                    event: message.action,
                }
            }
            break
        }
        case 'away':
            if (timer.timerRunning && timer.isWorkPhase) {
                return {timer: {...timer, stats: {...timer.stats, away: timer.stats.away + 1}}, event: 'away'}
            }
            break
        case 'skip':
            if (timer.timerRunning && !event) {
                timer = nextPhase(timer, now, true)
                return {timer, event: phaseEvent(timer), skipped: true}
            }
            break
        case 'stop':
            return {timer: idle(timer), event: 'stop'}
        case 'reset':
            return {timer: DEFAULT_TIMER, event: 'reset'}
        case 'get':
            break
    }
    return {timer, event}
}
