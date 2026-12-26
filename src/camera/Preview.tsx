import {useEffect, useEffectEvent, useRef, useState} from 'react'
import type {FaceLandmarkerResult, NormalizedLandmark} from '@mediapipe/tasks-vision'
import {ScanFace, X} from 'lucide-react'
import {watchCamera, watchFace} from './capture.ts'
import {createCalibration, type Pose} from './pose.ts'
import {createTracker, type Observation, type TrackingOptions} from './tracking.ts'

function draw(canvas: HTMLCanvasElement, points: NormalizedLandmark[]) {
  const context = canvas.getContext('2d')
  if (!context) return
  context.clearRect(0, 0, canvas.width, canvas.height)
  context.fillStyle = 'rgba(146, 255, 222, 0.85)'
  for (const point of points) {
    context.fillRect(point.x * canvas.width, point.y * canvas.height, 2, 2)
  }
}

interface PreviewProps {
  deviceId: string
  tracking: boolean
  options: TrackingOptions
  onCalibrated: (baseline: Pose) => void
  onReady: (id: string) => void
  onError: (message: string) => void
}

export default function Preview({deviceId, tracking, options, onCalibrated, onReady, onError}: PreviewProps) {
  const video = useRef<HTMLVideoElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [ready, setReady] = useState(false)
  const [result, setResult] = useState<Observation>()
  const [dismissed, setDismissed] = useState(0)
  const [mode, setMode] = useState<'preview' | 'calibrating' | 'testing'>('preview')
  const [hint, setHint] = useState('')
  const calibrate = useRef<ReturnType<typeof createCalibration> | null>(null)
  const analyze = tracking || mode !== 'preview'

  useEffect(() => {
    const input = video.current
    if (!input) return
    return watchCamera(input, {
      deviceId, onError,
      onReady(id) {
        setReady(true)
        if (!tracking) input.scrollIntoView({block:'nearest'})
        onReady(id)
      },
    })
  }, [deviceId, tracking, onReady, onError])

  // Read the latest preferences without restarting the detector or the clock.
  const processFrame = useEffectEvent((track: ReturnType<typeof createTracker>, frame: FaceLandmarkerResult, now: number) => {
    if (canvas.current) draw(canvas.current, frame.faceLandmarks[0] ?? [])
    if (calibrate.current) {
      const {message, baseline} = calibrate.current(frame, now)
      setHint(message)
      if (baseline) {
        calibrate.current = null
        onCalibrated(baseline)
        setMode('testing')
      }
      return
    }
    const sample = track(frame, now, options)
    setResult(sample)
    if (tracking && sample.notify) {
      void chrome.runtime.sendMessage({action: 'away'}).catch(() => {
        // The on-screen reminder still works if Chrome cannot show notifications.
      })
    }
  })

  useEffect(() => {
    if (!video.current || !ready || !analyze) return
    const track = createTracker()
    return watchFace(video.current, {onError, onFrame: (frame, now) => processFrame(track, frame, now)})
  }, [ready, analyze, onError])

  function toggleCalibration() {
    const cancel = mode === 'calibrating'
    calibrate.current = cancel ? null : createCalibration()
    setMode(cancel ? 'preview' : 'calibrating')
    setResult(undefined)
    setHint('Look at the screen · 3s')
  }

  const status = !ready ? 'Starting camera…' : !analyze ? 'Preview only'
    : mode === 'calibrating' ? hint : result?.status ?? 'Starting tracking…'
  const away = result && result.status !== 'Facing screen' && result.status !== 'Taking notes'
  return <>
    <div className="camera-preview">
      <video ref={video} muted playsInline aria-label="Camera preview" />
      {analyze && <canvas ref={canvas} width={640} height={480} aria-hidden="true" />}
      <div className="camera-status" data-away={away}>
        <span role="status">{status}</span>
        {tracking && away && <span>{result.awaySeconds}s away</span>}
      </div>
      {tracking && result && result.awaySeconds >= 10 && dismissed !== result.reminders && (
        <div role="alert" className="camera-reminder">
          Away for 10 seconds.
          <button aria-label="Dismiss reminder" onClick={() => setDismissed(result.reminders)}>
            <X size={16} />
          </button>
        </div>
      )}
    </div>
    {tracking && result && result.percent !== null && (
      <div className="camera-stats">
        <span title="Share of time facing the screen since tracking started">{result.percent}% facing screen so far</span>
        <span>{result.reminders} {result.reminders === 1 ? 'reminder' : 'reminders'}</span>
      </div>
    )}
    {!tracking && <div className="camera-calibration">
      <span>{mode === 'testing' ? 'Try looking away' : mode === 'calibrating' ? 'Hold still' : 'Look at the screen for 3s'}</span>
      <button className="camera-action" disabled={!ready} onClick={toggleCalibration}>
        <ScanFace size={16} />
        {mode === 'calibrating' ? 'Cancel calibration' : options.baseline ? 'Recalibrate' : 'Calibrate'}
      </button>
    </div>}
  </>
}
