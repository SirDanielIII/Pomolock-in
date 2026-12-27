import {useCallback, useState} from 'react'
import {usePanelHighlight} from '../shared/usePanelHighlight'
import {useTabState} from '../shared/useTabState'
import {isIdle, type TimerState} from '../timer/model'

// Both tracking controls share one opt-in for this tab. Preview is independent.
export function useCameraControls(timer: TimerState, ready: boolean) {
    const [enabled, setEnabled] = useTabState('tracking', false)
    const [highlight, showHighlight] = usePanelHighlight()
    // Until the user chooses, show the feed automatically with tracking.
    const [showPreview, setPreview] = useTabState<boolean | undefined>('preview', undefined)
    const [calibrating, setCalibrating] = useTabState('calibration', false)
    const [hadSessionFeed, setHadSessionFeed] = useTabState('sessionCamera', false)
    const [error, setError] = useState('')
    const tracking = ready && enabled && timer.timerRunning && timer.isWorkPhase
    // Skip and Stop may keep an already open camera in this tab. They can
    // never turn on a camera, including in a newly opened workspace.
    const sessionFeed = tracking || (enabled && hadSessionFeed && !!timer.manualTransition && showPreview !== false)
    if (ready && hadSessionFeed !== sessionFeed) setHadSessionFeed(sessionFeed)
    const canCalibrate = ready && isIdle(timer) && !sessionFeed
    if (ready && !canCalibrate && calibrating) setCalibrating(false)
    const preview = ready && (calibrating || (showPreview ?? sessionFeed))
    const status = tracking ? 'Tracking on' : calibrating ? 'Calibrating' : preview ? 'Preview on'
        : enabled ? 'Tracking ready for focus' : 'Webcam off'

    const stopWithError = useCallback((message: string) => {
        setError(message)
        setEnabled(false)
        setPreview(undefined)
        setCalibrating(false)
    }, [setEnabled, setPreview, setCalibrating])

    function toggleTracking() {
        setError('')
        setEnabled(current => !current)
        showHighlight()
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

    return {
        enabled, highlight, tracking, sessionFeed, toggleTracking, canCalibrate, preview, togglePreview, calibrating, setCalibrationOpen,
        status, error, clearError: () => setError(''), stopWithError
    }
}

export type CameraControls = ReturnType<typeof useCameraControls>
