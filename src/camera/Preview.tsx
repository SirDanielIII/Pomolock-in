import {useEffect, useEffectEvent, useRef, useState} from 'react'
import type {FaceLandmarkerResult, NormalizedLandmark} from '@mediapipe/tasks-vision'
import {X} from 'lucide-react'
import GuidedSetup from './guide/GuidedSetup'
import {watchCamera, watchFace} from './capture.ts'
import type {Reference} from './tracking/pose.ts'
import {createTracker, type Observation, type TrackingOptions} from './tracking/tracker.ts'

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
    sessionFeed: boolean
    preview: boolean
    togglePreview: () => void
    calibrating: boolean
    onClose: () => void
    options: TrackingOptions
    onCalibrated: (baseline: Reference) => Promise<boolean>
    onReady: (id: string) => void
    onError: (message: string) => void
}

export default function Preview({deviceId, tracking, sessionFeed, preview, togglePreview, calibrating, onClose, options, onCalibrated, onReady, onError}: PreviewProps) {
    const video = useRef<HTMLVideoElement>(null)
    const canvas = useRef<HTMLCanvasElement>(null)
    const [ready, setReady] = useState(false)
    const [result, setResult] = useState<Observation>()
    const [dismissed, setDismissed] = useState(0)
    const analyze = !calibrating

    // Visibility and timer changes must not reacquire the camera.
    const cameraReady = useEffectEvent((id: string) => {
        setReady(true)
        if (!sessionFeed) video.current?.scrollIntoView({block: 'nearest'})
        onReady(id)
    })
    useEffect(() => {
        const input = video.current
        if (!input) return
        return watchCamera(input, {deviceId, onError, onReady: id => cameraReady(id)})
    }, [deviceId, onError])

    // Each focus phase gets a fresh reminder clock without restarting the
    // camera or detector when the same feed switches to preview and back.
    const [session, setSession] = useState(() => ({tracking, analyze, track: createTracker()}))
    if (session.tracking !== tracking || session.analyze !== analyze) {
        setSession({tracking, analyze, track: createTracker()})
        setDismissed(0)
        setResult(undefined)
    }
    const processFrame = useEffectEvent((frame: FaceLandmarkerResult, now: number) => {
        if (canvas.current) draw(canvas.current, frame.faceLandmarks[0] ?? [])
        const sample = session.track(frame, now, options)
        // Landmarks move every frame. Render React's labels only when they change.
        setResult(last => {
            if (last?.status !== sample.status) return sample
            if (!tracking) return last
            const unchanged = last.percent === sample.percent && last.awaySeconds === sample.awaySeconds &&
                last.reminders === sample.reminders && last.alert === sample.alert
            return unchanged ? last : sample
        })
        if (tracking && sample.notify) {
            void chrome.runtime.sendMessage({action: 'away', missingFace: sample.alert === 'missing'}).catch(() => {
                // The on-screen reminder still works if Chrome cannot show notifications.
            })
        }
    })

    useEffect(() => {
        if (!video.current || !ready || !analyze) return
        return watchFace(video.current, {onError, onFrame: (frame, now) => processFrame(frame, now)})
    }, [ready, analyze, onError])

    const status = !ready ? 'Starting camera…' : !analyze ? 'Calibrating…' : result?.status ?? 'Finding your face…'
    const away = result && result.status !== 'Facing screen' && result.status !== 'Taking notes'
    return <>
        <div className="camera-preview">
            <video ref={video} hidden={!preview} muted playsInline aria-label="Camera preview"/>
            {preview && analyze && <canvas ref={canvas} width={640} height={480} aria-hidden="true"/>}
            {preview && <div className="camera-status" data-away={away}>
                <span role="status">{status}</span>
                {tracking && away && <span>{result.awaySeconds}s away</span>}
            </div>}
            {tracking && result?.alert && dismissed !== result.reminders && (
                <div role="alert" className="camera-reminder">
                    {result.alert === 'missing' ? 'No face detected'
                        : `Away for ${result.alertAfter} ${result.alertAfter === 1 ? 'second' : 'seconds'}.`}
                    <button aria-label="Dismiss reminder" onClick={() => setDismissed(result.reminders)}>
                        <X size={16}/>
                    </button>
                </div>
            )}
        </div>
        {sessionFeed && <div className="camera-stats">
            {tracking ?
                <span title="Share of time facing the screen since tracking started">
          {result?.percent == null ? 'Starting tracking…' : result.percent + '% facing screen'}
        </span>
                : <span>Preview · Reminders off</span>}
            <button onClick={togglePreview}>{preview ? 'Stop preview' : 'Start preview'}</button>
        </div>}
        {calibrating && ready && <GuidedSetup key={options.sensitivity + '-' + options.handwritten}
                                              source={video} options={options} onError={onError} onCancel={onClose}
                                              onApply={onCalibrated}/>}
    </>
}
