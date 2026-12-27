import {useCallback, useState} from 'react'
import {useTabState} from '../shared/useTabState'
import {isIdle, type TimerState} from '../timer/model'

// Both tracking controls share one opt-in for this tab. Preview is independent.
export function useCameraControls(timer: TimerState, ready: boolean) {
  const [enabled, setEnabled] = useTabState('tracking', false)
  const [showPreview, setPreview] = useTabState('preview', false)
  const [calibrating, setCalibrating] = useTabState('calibration', false)
  const [hadSessionFeed, setHadSessionFeed] = useTabState('sessionCamera', false)
  const [error, setError] = useState('')
  const tracking = ready && enabled && timer.timerRunning && timer.isWorkPhase
  // Skip and Stop may keep an already open camera in this tab. They can
  // never turn on a camera, including in a newly opened workspace.
  const sessionFeed = tracking || (enabled && hadSessionFeed && !!timer.manualTransition)
  if (ready && hadSessionFeed !== sessionFeed) setHadSessionFeed(sessionFeed)
  const canPreview = ready && isIdle(timer) && !sessionFeed
  const preview = showPreview || calibrating
  const status = tracking ? 'Tracking on' : calibrating ? 'Calibrating' : preview || sessionFeed ? 'Preview on'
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
    if (sessionFeed) {
      setHadSessionFeed(false)
      return
    }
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

  return {enabled, tracking, sessionFeed, toggleTracking, canPreview, preview, togglePreview, calibrating, setCalibrationOpen,
    status, error, clearError:() => setError(''), stopWithError}
}

export type CameraControls = ReturnType<typeof useCameraControls>
