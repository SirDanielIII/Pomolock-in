import {useCallback, useEffect, useReducer, useRef, useState} from 'react'
import {Check, Play, RefreshCw, ShieldCheck, Square, Video} from 'lucide-react'
import {useLocalPreference} from '../shared/useLocalValue.ts'
import {disconnectedMessage} from './capture.ts'
import type {Pose} from './pose.ts'
import type {Sensitivity} from './tracking.ts'
import Preview from './Preview.tsx'
import './camera.css'

type ReportError = (message: string) => void

function useCameras(onError: ReportError) {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])
  const [deviceId, setDeviceId] = useState('')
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
      if (deviceId && !available.some(item => item.deviceId === deviceId)) {
        // Never fall back to capturing another device without an explicit restart.
        onError(disconnectedMessage)
        setDeviceId('')
      }
    }, () => {
      if (!stale) setListError(true)
    })
    return () => { stale = true }
  }, [deviceId, onError, revision])

  return {deviceId, setDeviceId, devices, listError, refresh}
}

const descriptions: Record<Sensitivity, string> = {
  relaxed: 'Checks for large head turns and leaving the frame.',
  balanced: 'Checks head direction and sustained eye movement.',
  strict: 'Picks up smaller turns and shorter eye movements.',
}

export default function Camera({active, canPreview = !active}: {active: boolean; canPreview?: boolean}) {
  const [enabled, setEnabled] = useState(false)
  const [preview, setPreview] = useState(false)
  const [error, setError] = useState('')
  const [baseline, setBaseline] = useState<Pose>()
  const [saved, setSensitivity] = useLocalPreference<Sensitivity>('cameraSensitivity', 'balanced')
  const sensitivity = saved === 'strict' || saved === 'relaxed' ? saved : 'balanced'
  const [handwritten, setHandwritten] = useLocalPreference('handwrittenNotes', false)
  const tracking = active && enabled
  const onError = useCallback((message: string) => {
    setBaseline(undefined)
    setError(message)
    setEnabled(false)
    setPreview(false)
  }, [])
  const {deviceId, setDeviceId, devices, listError, refresh} = useCameras(onError)
  const lastCamera = useRef('')
  const onReady = useCallback((id: string) => {
    // "Default camera" can resolve to different hardware when capture reopens.
    if (lastCamera.current !== id) setBaseline(undefined)
    lastCamera.current = id
    refresh()
  }, [refresh])

  if (!canPreview && preview) setPreview(false)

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
            onClick={() => { setError(''); setEnabled(!enabled) }} />
        </label>
      </div>
      <div className="camera-controls">
        <select aria-label="Camera" value={deviceId} onChange={event => {
          setBaseline(undefined)
          setDeviceId(event.target.value)
          setError('')
        }}>
          <option value="">Default camera</option>
          {devices.map((item, index) => (
            <option key={item.deviceId} value={item.deviceId}>{item.label || `Camera ${index + 1}`}</option>
          ))}
        </select>
        <button className="icon-button" aria-label="Refresh cameras" title="Refresh cameras" onClick={refresh}>
          <RefreshCw size={17}/>
        </button>
        {canPreview && (
          <button className="camera-action" onClick={() => { setError(''); setPreview(!preview) }}>
            {preview ? <Square size={13} fill="currentColor"/> : <Play size={13} fill="currentColor"/>}
            {preview ? 'Stop preview' : 'Start preview'}
          </button>
        )}
      </div>
      <p id="camera-info">
        {enabled && !active
          ? 'Tracking will start with your focus timer.'
          : 'During focus, get a nudge after 10s away.'}
      </p>
      {listError && <p role="status">Couldn’t list cameras. Refresh or try the default camera.</p>}
      {error && <p className="camera-error" role="alert">{error}</p>}
      {(tracking || (canPreview && preview)) && (
        <Preview key={`${tracking}-${deviceId}`} deviceId={deviceId} tracking={tracking}
          options={{sensitivity, handwritten, baseline}} onCalibrated={setBaseline}
          onReady={onReady} onError={onError} />
      )}
      <div className="camera-options">
        <div className="panel-header">
          <span id="sensitivity-label">Sensitivity</span>
          {baseline && <span className="camera-calibrated"><Check size={14}/>Calibrated</span>}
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
      </div>
      <div className="camera-privacy">
        <ShieldCheck size={16} /> Video stays on this device. Keep this tab open.
      </div>
    </section>
  )
}
