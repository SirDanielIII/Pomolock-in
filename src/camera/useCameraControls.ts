import {useCallback, useState} from 'react'
import {isIdle, type TimerState} from '../timer/model'

// Both tracking controls share one opt-in for this tab. Preview is independent.
export function useCameraControls(timer: TimerState) {
  const [enabled, setEnabled] = useState(false)
  const [preview, setPreview] = useState(false)
  const [error, setError] = useState('')
  const canPreview = isIdle(timer)
  const tracking = enabled && timer.timerRunning && timer.isWorkPhase
  const status = tracking ? 'Tracking on' : preview ? 'Preview on'
    : enabled ? 'Tracking ready for focus' : 'Webcam off'

  const stopWithError = useCallback((message: string) => {
    setError(message)
    setEnabled(false)
    setPreview(false)
  }, [])

  function toggleTracking() {
    setError('')
    setEnabled(current => !current)
  }

  function togglePreview() {
    setError('')
    setPreview(current => !current)
  }

  if (!canPreview && preview) setPreview(false)

  return {enabled, tracking, toggleTracking, canPreview, preview, togglePreview,
    status, error, clearError:() => setError(''), stopWithError}
}

export type CameraControls = ReturnType<typeof useCameraControls>
