import {useCallback, useEffect, useLayoutEffect, useRef, useState} from 'react'
import {DEFAULT_TIMER, remainingSeconds, type TimerMessage, type TimerResponse, type TimerState} from './model'

export type TimerController = ReturnType<typeof useTimer>

export function useTimer() {
    const [timer, setTimer] = useState<TimerState>()
    const [error, setError] = useState('')
    const revision = useRef(0)

    const send = useCallback(async (message: TimerMessage) => {
        const current = ++revision.current
        try {
            const result: TimerResponse = await chrome.runtime.sendMessage(message)
            if ('error' in result) {
                setError(result.error)
                return false
            }
            if (current === revision.current) setTimer(result.timer)
            setError('')
            return true
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Timer unavailable. Reopen the extension.')
            return false
        }
    }, [])

    useEffect(() => {
        function update(changes: Record<string, chrome.storage.StorageChange>) {
            if (changes.timer?.newValue) {
                // A storage event can overtake a reply to an older command.
                revision.current++
                setTimer(changes.timer.newValue as TimerState)
            }
        }

        chrome.storage.local.onChanged.addListener(update)
        let mounted = true
        queueMicrotask(() => {
            if (mounted) void send({action: 'get'})
        })
        return () => {
            mounted = false
            chrome.storage.local.onChanged.removeListener(update)
        }
    }, [send])

    return {timer: timer ?? DEFAULT_TIMER, send, ready: !!timer, error}
}

// Only the timer view subscribes to ticks. The worker owns phase changes,
// so a throttled tab can recompute the display directly from the deadline.
export function useCountdown({timer, send}: TimerController) {
    const [seconds, setSeconds] = useState(() => remainingSeconds(timer))
    useLayoutEffect(() => {
        const refresh = () => {
            const remaining = remainingSeconds(timer)
            setSeconds(remaining)
            if (!remaining && timer.timerRunning) void send({action: 'get'})
        }
        refresh()
        if (!timer.endsAt) return
        const id = window.setInterval(refresh, 500)
        document.addEventListener('visibilitychange', refresh)
        return () => {
            clearInterval(id)
            document.removeEventListener('visibilitychange', refresh)
        }
    }, [timer, send])
    return seconds
}
