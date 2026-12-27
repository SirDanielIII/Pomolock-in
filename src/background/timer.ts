import type {Cue} from './audio.ts'
import {
    isIdle,
    migrateTimer,
    transition,
    type TimerEvent,
    type TimerMessage,
    type TimerSettings,
    type TimerState,
} from '../timer/model.ts'

const ALARM = 'phase-end'
const ACTIONS = new Set<TimerMessage['action']>([
    'get', 'configure', 'start', 'pause', 'stop', 'skip', 'reset', 'away', 'distracted',
])

const notices: Record<TimerEvent, [string, string]> = {
    start: ['Timer Started', 'Your session is running.'],
    pause: ['Timer Paused', 'Resume whenever you’re ready.'],
    stop: ['Timer Stopped', 'Your next session is ready.'],
    reset: ['Timer Reset', 'Default durations and cycles restored.'],
    break: ['Time for a Break', 'Take a moment to recharge.'],
    work: ['Back to Focus', 'Your next focus block has started.'],
    complete: ['Session Complete', 'You’ve reached the end of your session.'],
    away: ['Still There?', 'Look back at your screen when you’re ready.'],
    distracted: ['Focus Paused', 'You chose to close this site during focus. Resume when you’re ready.'],
}

async function reconcileAlarm(deadline: number | null) {
    const alarm = await chrome.alarms.get(ALARM)
    if (deadline === null) {
        if (alarm) await chrome.alarms.clear(ALARM)
    } else if (alarm?.scheduledTime !== deadline) {
        await chrome.alarms.create(ALARM, {when: deadline})
    }
}

async function loadPreferences(saved?: TimerState) {
    const prefs = await chrome.storage.sync.get<Partial<TimerState> & { timerSettings?: TimerSettings }>([
        'timerSettings', 'workDuration', 'breakDuration', 'loops', 'loopsCurrent',
        'isWorkPhase', 'timerRunning', 'remainingTime',
    ])
    if (!saved) return migrateTimer(prefs.timerSettings ?? prefs)
    if (!prefs.timerSettings) return saved

    const synced = migrateTimer(prefs.timerSettings)
    if (synced.workDuration === saved.workDuration && synced.breakDuration === saved.breakDuration &&
        synced.loops === saved.loops) return saved
    return {...synced, stats: saved.stats}
}

export function registerTimer(
    playCue: (cue: Cue) => void | Promise<void>,
    showReminder?: (event: TimerEvent, title: string, message: string, manual: boolean) => void | Promise<void>,
) {
    let shortTimeout: ReturnType<typeof setTimeout> | undefined

    async function process(message: TimerMessage) {
        const {timer: saved} = await chrome.storage.local.get<{ timer?: TimerState }>('timer')
        // Remote preferences must not change an active session or the number of
        // rounds shown in its final summary. Pick them up at the next fresh start.
        const refreshPrefs = !saved || (isIdle(saved) && (message.action === 'start' ||
            (message.action === 'get' && !saved.stats.finished)))
        const state = refreshPrefs ? await loadPreferences(saved) : saved
        const result = transition(state, message)
        const {event} = result
        let timer = event === 'stop' ? await loadPreferences(result.timer) : result.timer
        if (!saved || message.action === 'configure' || message.action === 'reset') {
            const {workDuration, breakDuration, loops} = timer
            await chrome.storage.sync.set({timerSettings: {workDuration, breakDuration, loops}})
        }
        if (timer !== saved) {
            // Send the cause with the snapshot so every open view can distinguish
            // a manual change from an alarm. A read alone preserves the snapshot.
            timer = {...timer}
            if (result.skipped || event === 'stop') timer.manualTransition = result.skipped ? 'skip' : 'stop'
            else delete timer.manualTransition
            await chrome.storage.local.set({timer})
        }
        await reconcileAlarm(timer.endsAt)

        // Chrome 120 can delay alarms shorter than 30 seconds. Use the worker's
        // idle window for these deadlines and keep the alarm for recovery.
        clearTimeout(shortTimeout)
        const delay = timer.endsAt === null ? Infinity : timer.endsAt - Date.now()
        shortTimeout = delay < 30_000 ? setTimeout(refresh, Math.max(0, delay)) : undefined

        // Keep the command queue moving while sounds play.
        if (event) {
            const [title, text] = event === 'away' && message.action === 'away' && message.missingFace
                ? ['No Face Detected', 'Move back into the camera view. Your focus timer is still running.']
                : notices[event]
            const reminder = showReminder?.(event, title, text, result.skipped ?? false)
            void chrome.notifications.create('pomolock-timer', {
                type: 'basic', iconUrl: 'icons/icon128.png', title, message: text,
            }).catch(console.warn)
            if (event !== 'start' && event !== 'pause' && event !== 'stop') {
                void Promise.resolve(playCue(event)).catch(console.warn)
            }
            // Open the popup before the site guard removes what may be Chrome's last tab.
            if (event === 'distracted') await reminder
        }
        return timer
    }

    // Serialize all read-modify-write operations, even when a popup command,
    // a workspace refresh and a phase alarm land in the same event loop turn.
    let queue: Promise<void> = Promise.resolve()

    function dispatch(message: TimerMessage) {
        const result = queue.then(() => process(message))
        queue = result.then(() => {
        }, () => {
        })
        return result
    }

    function refresh() {
        void dispatch({action: 'get'}).catch(console.error)
    }

    chrome.runtime.onMessage.addListener((request: TimerMessage, _sender, respond) => {
        if (!ACTIONS.has(request?.action)) return false
        dispatch(request).then(
            timer => respond({timer}),
            error => respond({error: error.message}),
        )
        return true
    })
    chrome.alarms.onAlarm.addListener(alarm => {
        if (alarm.name === ALARM) refresh()
    })
    chrome.storage.onChanged.addListener((changes, area) => {
        if (area === 'sync' && changes.timerSettings) refresh()
    })
    chrome.runtime.onInstalled.addListener(() => {
        void chrome.alarms.clear('alarmGoBrrrr') // Obsolete v1 repeating alarm
        refresh()
    })
    chrome.runtime.onStartup.addListener(refresh)
    refresh() // Restore a missing alarm whenever the MV3 worker starts.
    return dispatch
}
