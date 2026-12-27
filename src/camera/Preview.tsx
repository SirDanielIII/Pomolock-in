import {useEffect, useEffectEvent, useRef, useState} from 'react'
import type {FaceLandmarkerResult, NormalizedLandmark} from '@mediapipe/tasks-vision'
import {ScanFace, X} from 'lucide-react'
import {watchCamera, watchFace} from './capture.ts'
import {createCalibration, type Pose, type Reference} from './pose.ts'
import {createSample, type Target} from './reference.ts'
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
  onCalibrated: (baseline: Reference) => void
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
  const [collection, setCollection] = useState<{target:Target; read:ReturnType<typeof createSample>}>()
  const target = collection?.target
  const [closed, setClosed] = useState<Pose>()
  const [feedback, setFeedback] = useState('')
  const audio = useRef<AudioContext | null>(null)
  const analyze = tracking || mode !== 'preview'
  const {baseline} = options
  const relaxed = options.sensitivity === 'relaxed'
  const [tuningMonitors, setTuningMonitors] = useState(relaxed)
  const monitors = baseline?.monitors ?? []

  useEffect(() => () => { void audio.current?.close() }, [])

  function beep() {
    const context = audio.current
    if (context?.state !== 'running') return
    const tone = context.createOscillator()
    const gain = context.createGain()
    const now = context.currentTime
    tone.frequency.value = 880
    gain.gain.setValueAtTime(.08, now)
    gain.gain.exponentialRampToValueAtTime(.001, now + .2)
    tone.connect(gain).connect(context.destination)
    tone.start(now)
    tone.stop(now + .2)
  }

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
    if (collection && baseline) {
      const {message, done, sample} = collection.read(frame, now)
      setHint(message)
      if (!done) return
      setCollection(undefined)
      beep()
      if (!sample) {
        setFeedback(message)
      } else if (target === 'closed') {
        setClosed(sample)
        setFeedback('Open your eyes. Click below, then look down at your keyboard with just your eyes for 4 seconds.')
      } else if (target === 'down' && closed) {
        onCalibrated({...baseline, eyes:{closed, down:sample}})
        setClosed(undefined)
        setFeedback('Look straight ahead again. Try closing your eyes or looking down.')
      } else if (target === 'monitor') {
        onCalibrated({...baseline, monitors:[...monitors, sample]})
        setFeedback('Monitor added. Look back at your main screen.')
      }
      return
    }
    const sample = track(frame, now, options)
    setResult(sample)
    if (tracking && sample.notify) {
      void chrome.runtime.sendMessage({action: 'away', missingFace:sample.alert === 'missing'}).catch(() => {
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
    setFeedback('')
    setResult(undefined)
    setHint('Look at the screen · 3s')
  }

  function startSample(next: Target) {
    if (!baseline) return
    // A user gesture unlocks sound for the return cue while looking away.
    try {
      audio.current ??= new AudioContext()
      void audio.current.resume().catch(() => {})
    } catch { /* The on-screen countdown also works without sound. */ }
    setCollection({target:next, read:createSample(next, baseline, closed)})
    setMode('testing')
    setResult(undefined)
    setFeedback('')
    setHint('Hold still · 4s')
  }

  function cancelSample() {
    setCollection(undefined)
    setClosed(undefined)
    setFeedback('')
  }

  // Changing the calibration controls cancels unfinished samples only.
  if (tuningMonitors !== relaxed) {
    setTuningMonitors(relaxed)
    cancelSample()
  }

  const status = !ready ? 'Starting camera…' : !analyze ? 'Preview only'
    : mode === 'calibrating' || target ? hint : result?.status ?? 'Starting tracking…'
  const away = result && result.status !== 'Facing screen' && result.status !== 'Taking notes'
  return <>
    <div className="camera-preview">
      <video ref={video} muted playsInline aria-label="Camera preview" />
      {analyze && <canvas ref={canvas} width={640} height={480} aria-hidden="true" />}
      <div className="camera-status" data-away={away}>
        <span role="status">{status}</span>
        {tracking && away && <span>{result.awaySeconds}s away</span>}
      </div>
      {tracking && result?.alert && dismissed !== result.reminders && (
        <div role="alert" className="camera-reminder">
          {result.alert === 'missing' ? 'No face detected' : 'Away for 10 seconds.'}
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
    {!tracking && !target && !closed && <div className="camera-calibration">
      <span>{mode === 'testing' ? 'Try looking away' : mode === 'calibrating' ? 'Hold still' : 'Look at the screen for 3s'}</span>
      <button className="camera-action" disabled={!ready} onClick={toggleCalibration}>
        <ScanFace size={16} />
        {mode === 'calibrating' ? 'Cancel calibration' : options.baseline ? 'Recalibrate' : 'Calibrate'}
      </button>
    </div>}
    {!tracking && ready && baseline && mode !== 'calibrating' && (
      <div className="camera-tuning">
        <div className="tuning-summary">
          {!relaxed && baseline.eyes && <strong>Eyes tuned</strong>}
          {relaxed && <span>{monitors.length}/2 extra monitors</span>}
          {relaxed && monitors.length > 0 && !target && (
            <button onClick={() => { onCalibrated({...baseline, monitors:[]}); setFeedback('') }}>Clear monitors</button>
          )}
        </div>
        <p role="status">{target === 'closed' ? 'Close both eyes until the beep.'
          : target === 'down' ? 'Head still, eyes down until the beep.'
          : target === 'monitor' ? 'Turn to face your other monitor until the beep.'
          : feedback || (!relaxed ? 'To tune your eyes, click below and close both eyes for 4 seconds until the beep.'
            : monitors.length < 2 ? 'Click below, then face the other screen for 4 seconds until the beep.'
            : 'Both extra monitors are set up for Relaxed mode.')}</p>
        <div className="tuning-actions">
          {target || closed ? <>
            {!target && <button className="camera-action" onClick={() => startSample('down')}>Calibrate downward gaze</button>}
            <button className="secondary" onClick={cancelSample}>Cancel calibration</button>
          </> : <>
            {!relaxed && <button className="camera-action" onClick={() => startSample('closed')}>Tune eyes</button>}
            {relaxed && monitors.length < 2 && <button className="camera-action" onClick={() => startSample('monitor')}>Add monitor</button>}
          </>}
        </div>
      </div>
    )}
  </>
}
