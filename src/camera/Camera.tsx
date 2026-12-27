import {useCallback, useEffect, useReducer, useState} from 'react'
import {Check, Play, RefreshCw, ScanFace, ShieldCheck, Square, Video} from 'lucide-react'
import {useLocalPreference} from '../shared/useLocalValue.ts'
import {disconnectedMessage} from './capture.ts'
import {screenPoints} from './pose.ts'
import {defaultReminderDelays, validDelay, type Sensitivity} from './tracking.ts'
import {initialCamera, useCalibration} from './useCalibration.ts'
import type {CameraControls} from './useCameraControls.ts'
import Preview from './Preview.tsx'
import ReminderTiming from './ReminderTiming.tsx'
import './camera.css'

type ReportError = (message: string) => void

function useCameras(onError: ReportError) {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])
  const [deviceId, setDeviceId] = useState(initialCamera?.deviceId ?? '')
  const [defaultCamera, setDefaultCamera] = useState(initialCamera?.deviceId ? undefined : initialCamera?.cameraId)
  const [listError, setListError] = useState(false)
  const [revision, refresh] = useReducer((value: number) => value + 1, 0)

  useEffect(() => {
    navigator.mediaDevices?.addEventListener('devicechange', refresh)
    return () => navigator.mediaDevices?.removeEventListener('devicechange', refresh)
  }, [])

  useEffect(() => {
    // Enumeration never requests permission. Chrome can withhold IDs and names until capture.
    let stale = false
    navigator.mediaDevices?.enumerateDevices().then(list => {
      if (stale) return
      const available = list.filter(item => item.kind === 'videoinput' && item.deviceId)
      setDevices(available)
      setListError(false)
      if (deviceId && !available.some(item => item.deviceId === deviceId) &&
          !list.some(item => item.kind === 'videoinput' && !item.deviceId)) {
        // Never fall back to capturing another device without an explicit restart.
        onError(disconnectedMessage)
        setDeviceId('')
      }
    }, () => {
      if (!stale) setListError(true)
    })
    return () => { stale = true }
  }, [deviceId, onError, revision])

  const onReady = useCallback((id: string) => {
    // The live track is authoritative if the system default has changed.
    if (!deviceId) setDefaultCamera(id)
    refresh()
  }, [deviceId])
  const cameraId = deviceId || (defaultCamera ?? devices[0]?.deviceId ?? '')
  return {deviceId, setDeviceId, devices, listError, refresh, onReady, cameraId}
}

const descriptions: Record<Sensitivity, string> = {
  relaxed: 'Up to three screens. Only strong glances or closed eyes lasting 4 seconds count.',
  balanced: 'One screen. Checks head direction and sustained eye movement.',
  strict: 'One screen. Detects smaller head turns and shorter glances.',
}

export default function Camera({enabled, tracking, toggleTracking, canPreview, preview, togglePreview, calibrating, setCalibrationOpen,
  error, clearError, stopWithError}: CameraControls) {
  const {deviceId, setDeviceId, devices, listError, refresh, onReady, cameraId} = useCameras(stopWithError)
  const {baseline, save, error:calibrationError} = useCalibration(deviceId, cameraId)
  const [saved, setSensitivity] = useLocalPreference<Sensitivity>('cameraSensitivity', 'balanced')
  const sensitivity = saved === 'strict' || saved === 'relaxed' ? saved : 'balanced'
  const [handwritten, setHandwritten] = useLocalPreference('handwrittenNotes', false)
  const [delays, setDelays] = useLocalPreference('cameraReminderDelays', defaultReminderDelays)
  const reminderDelays = {
    away: validDelay(delays?.away) ? delays.away : defaultReminderDelays.away,
    missing: validDelay(delays?.missing) ? delays.missing : defaultReminderDelays.missing,
  }
  const screens = 1 + (baseline?.monitors?.length ?? 0)

  return (
    <section className="panel camera-panel" id="webcam" tabIndex={-1} aria-labelledby="camera-heading">
      <div className="panel-header">
        <h2 className="panel-heading" id="camera-heading">
          <Video size={21} /> Webcam
        </h2>
        <label className="camera-tracking">
          Tracking
          <button role="switch" className="panel-switch" aria-label="Camera tracking"
            aria-checked={enabled} aria-describedby="camera-info"
            onClick={toggleTracking} />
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
      {canPreview && (
        <div className="camera-actions">
          <button className="camera-action" onClick={togglePreview}>
            {preview ? <Square size={13} fill="currentColor"/> : <Play size={13} fill="currentColor"/>}
            {preview ? 'Stop preview' : 'Start preview'}
          </button>
          <button className="camera-action" disabled={calibrating} onClick={() => setCalibrationOpen(true)} aria-haspopup="dialog">
            <ScanFace size={17}/>{baseline ? 'Recalibrate' : 'Calibrate'}
          </button>
        </div>
      )}
      <p id="camera-info">
        {preview && !tracking ? 'Preview shows your live status without sending reminders.'
          : enabled && !tracking
          ? 'Tracking will start with your focus timer.'
          : `During focus, get a reminder after ${reminderDelays.away}s looking away or ${reminderDelays.missing}s without a face in view.`}
      </p>
      {listError && <p role="status">Couldn’t list cameras. Refresh or try the default camera.</p>}
      {error && <p className="camera-error" role="alert">{error}</p>}
      {calibrationError && !calibrating && <p className="camera-error" role="alert">{calibrationError}</p>}
      {(tracking || (canPreview && preview)) && (
        <Preview key={`${tracking}-${deviceId}`} deviceId={deviceId} tracking={tracking}
          options={{sensitivity, handwritten, baseline, reminderDelays}} onCalibrated={save}
          calibrating={calibrating} onClose={() => setCalibrationOpen(false)}
          onReady={onReady} onError={stopWithError} />
      )}
      {canPreview && baseline && <div className="calibration-result" role="status">
        <Check size={16}/>
        {sensitivity === 'relaxed' ? <span>{screens} {screens === 1 ? 'screen' : 'screens'} calibrated</span>
          : baseline.eyes ? <span><span>Face and eyes calibrated</span>
            <small>{screenPoints(baseline)} of 9 screen points</small>
          </span> : <span>Face position calibrated</span>}
        <div>
          {sensitivity === 'relaxed' && screens > 1 &&
            <button onClick={() => void save({...baseline, monitors:[]})}>Clear monitors</button>}
          <button onClick={() => void save()}>Reset calibration</button>
        </div>
      </div>}
      {canPreview && !baseline && !calibrationError && <p className="camera-defaults">
        Using default calibration{(enabled || preview) && sensitivity !== 'relaxed' &&
          <>. Choose <strong>Calibrate</strong> to help the tracker recognize when you’re reading near the edges of your screen.</>}
      </p>}
      <div className="camera-options">
        <div className="panel-header">
          <span id="sensitivity-label">Sensitivity</span>
          {!canPreview && baseline && <span className="camera-calibrated"><Check size={14}/>Calibrated</span>}
        </div>
        <div className="camera-modes" role="group" aria-labelledby="sensitivity-label" aria-describedby="sensitivity-info">
          {(Object.keys(descriptions) as Sensitivity[]).map(mode => (
            <button key={mode} aria-pressed={mode === sensitivity}
              onClick={() => setSensitivity(mode)}>
              {mode[0].toUpperCase() + mode.slice(1)}
            </button>
          ))}
        </div>
        <p id="sensitivity-info">{descriptions[sensitivity]}</p>
        <label className="camera-notes">
          <input type="checkbox" checked={handwritten} aria-label="Handwritten notes"
            onChange={event => setHandwritten(event.target.checked)} />
          Handwritten notes
          <span>Allow looking down</span>
        </label>
        <ReminderTiming delays={reminderDelays} onChange={setDelays}/>
      </div>
      <div className="camera-privacy">
        <ShieldCheck size={16} /> Video stays on this device. Keep this tab open.
      </div>
    </section>
  )
}
