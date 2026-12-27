import {Check, Play, RefreshCw, ScanFace, ShieldCheck, Square, Video, VideoOff} from 'lucide-react'
import {useLocalPreference} from '../shared/storage.ts'
import {screenPoints} from './tracking/pose.ts'
import type {Sensitivity} from './tracking/tracker.ts'
import {useCameraSource} from './useCameraSource.ts'
import type {CameraControls} from './useCameraControls.ts'
import Preview from './Preview.tsx'
import {useReminderDelays} from './ReminderTiming.tsx'
import './camera.css'

const descriptions: Record<Sensitivity, string> = {
    relaxed: '1-3 screens. Only strong glances or closed eyes lasting 4 seconds count.',
    balanced: 'One screen. Checks head direction and sustained eye movement.',
    strict: 'One screen. Detects smaller head turns and shorter glances.',
}

const compactDescriptions: Record<Sensitivity, string> = {
    relaxed: '1-3 screens. Strong glances or closed eyes for 4s.',
    balanced: 'One screen. Head turns and sustained glances.',
    strict: 'One screen. Smaller turns and shorter glances.',
}

export default function Camera({
                                   enabled, highlight, tracking, sessionFeed, toggleTracking, canCalibrate, preview, togglePreview, calibrating, setCalibrationOpen,
                                   error, clearError, stopWithError
                               }: CameraControls) {
    const {deviceId, setDeviceId, devices, listError, refresh, onReady, baseline, save, calibrationError} = useCameraSource(stopWithError)
    const [saved, setSensitivity] = useLocalPreference<Sensitivity>('cameraSensitivity', 'balanced')
    const sensitivity = saved === 'strict' || saved === 'relaxed' ? saved : 'balanced'
    const [handwritten, setHandwritten] = useLocalPreference('handwrittenNotes', false)
    const [reminderDelays] = useReminderDelays()
    const screens = 1 + (baseline?.monitors?.length ?? 0)

    return (
        <section className="panel camera-panel" id="webcam" tabIndex={-1} aria-labelledby="camera-heading" data-highlight={highlight}>
            <div className="panel-header">
                <h2 className="panel-heading" id="camera-heading">
                    {enabled ? <Video size={21}/> : <VideoOff size={21}/>} Webcam
                </h2>
                <label className="camera-tracking">
                    Tracking
                    <button role="switch" className="panel-switch" aria-label="Camera tracking"
                            aria-checked={enabled} aria-describedby="camera-info"
                            onClick={toggleTracking}/>
                </label>
            </div>
            <div className="camera-controls">
                <select aria-label="Camera" value={deviceId} onChange={event => {
                    setDeviceId(event.target.value)
                    clearError()
                }}>
                    <option value="">Default camera</option>
                    {deviceId && !devices.some(item => item.deviceId === deviceId) && <option value={deviceId}>Saved camera</option>}
                    {devices.map((item, index) => (
                        <option key={item.deviceId} value={item.deviceId}>{item.label || `Camera ${index + 1}`}</option>
                    ))}
                </select>
                <button className="icon-button" aria-label="Refresh cameras" title="Refresh cameras" onClick={refresh}>
                    <RefreshCw size={17}/>
                </button>
            </div>
            {!sessionFeed && (
                <div className="camera-actions">
                    <button className="camera-action" onClick={togglePreview}>
                        {preview ? <Square size={13} fill="currentColor"/> : <Play size={13} fill="currentColor"/>}
                        {preview ? 'Stop preview' : 'Start preview'}
                    </button>
                    <button className="camera-action" disabled={!canCalibrate || calibrating} onClick={() => setCalibrationOpen(true)} aria-haspopup="dialog">
                        <ScanFace size={17}/>{baseline ? 'Recalibrate' : 'Calibrate'}
                    </button>
                </div>
            )}
            <p id="camera-info">
                {tracking && !preview ? 'Tracking is active with the camera preview hidden.'
                    : preview && !sessionFeed ? 'Preview shows your live status without sending reminders.'
                        : enabled && !sessionFeed
                            ? 'Tracking will start with your focus timer.'
                            : `During focus, get a reminder after ${reminderDelays.away}s looking away or ${reminderDelays.missing}s without a face in view.`}
            </p>
            {listError && <p role="status">Couldn’t list cameras. Refresh or try the default camera.</p>}
            {error && <p className="camera-error" role="alert">{error}</p>}
            {calibrationError && !calibrating && <p className="camera-error" role="alert">{calibrationError}</p>}
            {(tracking || preview) && (
                <Preview key={deviceId} deviceId={deviceId} tracking={tracking} sessionFeed={sessionFeed} preview={preview} togglePreview={togglePreview}
                         options={{sensitivity, handwritten, baseline, reminderDelays}} onCalibrated={save}
                         calibrating={calibrating} onClose={() => setCalibrationOpen(false)}
                         onReady={onReady} onError={stopWithError}/>
            )}
            {!sessionFeed && baseline && <div className="calibration-result" role="status">
                <Check size={16}/>
                {sensitivity === 'relaxed' ? <span>{screens} {screens === 1 ? 'screen' : 'screens'} calibrated</span>
                    : baseline.eyes ? <span><span>Face and eyes calibrated</span>
            <small>{screenPoints(baseline)} of 9 screen points</small>
          </span> : <span>Face position calibrated</span>}
                <div>
                    {sensitivity === 'relaxed' && screens > 1 &&
                        <button title="Forget the extra screen positions and keep your main screen calibrated."
                                onClick={() => void save({...baseline, monitors: []})}>Forget extra screens</button>}
                    <button title="Remove all saved calibration for this camera." onClick={() => void save()}>Reset calibration</button>
                </div>
            </div>}
            {!sessionFeed && !baseline && !calibrationError && <p className="camera-defaults">
                Using default calibration{(enabled || preview) && sensitivity !== 'relaxed' &&
                <>. Choose <strong>Calibrate</strong> to help the tracker recognize when you’re reading near the edges of your screen.</>}
            </p>}
            <div className="camera-options">
                <div className="panel-header">
                    <span id="sensitivity-label">Sensitivity</span>
                    {sessionFeed && baseline && <span className="camera-calibrated"><Check size={14}/>Calibrated</span>}
                </div>
                <div className="camera-modes" role="group" aria-labelledby="sensitivity-label" aria-describedby="sensitivity-info">
                    {(Object.keys(descriptions) as Sensitivity[]).map(mode => (
                        <button key={mode} aria-pressed={mode === sensitivity}
                                onClick={() => setSensitivity(mode)}>
                            {mode[0].toUpperCase() + mode.slice(1)}
                        </button>
                    ))}
                </div>
                <p id="sensitivity-info">
                    <span>{descriptions[sensitivity]}</span>
                    <span className="compact" title={descriptions[sensitivity]}>{compactDescriptions[sensitivity]}</span>
                </p>
                <label className="camera-notes">
                    <input type="checkbox" checked={handwritten} aria-label="Handwritten Notes"
                           onChange={event => setHandwritten(event.target.checked)}/>
                    Handwritten Notes
                    <span>Allow looking down</span>
                </label>
            </div>
            <div className="camera-privacy">
                <ShieldCheck size={16}/> Video stays on this device. Keep this tab open.
            </div>
        </section>
    )
}
