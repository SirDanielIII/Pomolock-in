import {useCallback, useState} from 'react'
import {useTabState} from '../shared/useTabState'
import {isIdle, type TimerState} from '../timer/model'

// Both tracking controls share one opt-in for this tab. Preview is independent.
export function useCameraControls(timer: TimerState, ready: boolean) {
  const [enabled, setEnabled] = useTabState('tracking', false)
  const [showPreview, setPreview] = useTabState('preview', false)
  const [calibrating, setCalibrating] = useTabState('calibration', false)
  const preview = showPreview || calibrating
  const [error, setError] = useState('')
  const canPreview = ready && isIdle(timer)
  const tracking = enabled && timer.timerRunning && timer.isWorkPhase
  const status = tracking ? 'Tracking on' : calibrating ? 'Calibrating' : preview ? 'Preview on'
    : enabled ? 'Tracking ready for focus' : 'Webcam off'

  const stopWithError = useCallback((message: string) => {
    setError(message)
    setEnabled(false)
    setPreview(false)
    setCalibrating(false)
  }, [setEnabled, setPreview, setCalibrating])

  function toggleTracking() {
    setError('')
    setEnabled(current => !current)
  }

  function togglePreview() {
    setError('')
    setCalibrating(false)
    setPreview(!preview)
  }

  function setCalibrationOpen(open: boolean) {
    setError('')
    setCalibrating(open)
  }

  if (ready && !canPreview && preview) {
    setPreview(false)
    setCalibrating(false)
  }

  return {enabled, tracking, toggleTracking, canPreview, preview, togglePreview, calibrating, setCalibrationOpen,
    status, error, clearError:() => setError(''), stopWithError}
}

export type CameraControls = ReturnType<typeof useCameraControls>
