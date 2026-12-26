import {useCallback, useEffect, useRef, useState} from 'react'
import {DEFAULT_TIMER, remainingSeconds, type TimerMessage, type TimerResponse, type TimerState} from './model'

export type TimerController = ReturnType<typeof useTimer>

export function useTimer() {
  const [timer, setTimer] = useState(DEFAULT_TIMER)
  const [now, setNow] = useState(Date.now)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const revision = useRef(0)

  const send = useCallback(async (message: TimerMessage) => {
    const current = ++revision.current
    try {
      const result: TimerResponse = await chrome.runtime.sendMessage(message)
      if ('error' in result) throw new Error(result.error)
      if (current === revision.current) {
        setTimer(result.timer)
        setReady(true)
        setNow(Date.now())
      }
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
        revision.current++
        setTimer(changes.timer.newValue as TimerState)
        setReady(true)
        setNow(Date.now())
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

  useEffect(() => {
    if (!timer.endsAt) return
    const refresh = () => {
      const time = Date.now()
      setNow(time)
      if (!remainingSeconds(timer, time)) void send({action: 'get'})
    }
    const id = window.setInterval(refresh, 500)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [timer, send])
  return {timer, send, ready, error, seconds: remainingSeconds(timer, now)}
}
