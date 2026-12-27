import type {FaceLandmarker, FaceLandmarkerResult} from '@mediapipe/tasks-vision'
import type {DetectorWindow} from './detector.ts'

type Detector = Pick<FaceLandmarker, 'detectForVideo' | 'close'>

async function loadDetector(): Promise<Detector> {
    // A separate document keeps the detector's connection policy independent
    // of user-selected AI hosts. Both documents share the same extension origin.
    const frame = document.createElement('iframe')
    frame.hidden = true
    frame.src = chrome.runtime.getURL('detector.html')
    try {
        await new Promise<void>((resolve, reject) => {
            frame.onload = () => resolve()
            frame.onerror = reject
            document.body.append(frame)
        })
        const model = await (frame.contentWindow as DetectorWindow).createDetector()
        return {
            detectForVideo: model.detectForVideo.bind(model),
            close() {
                try {
                    model.close()
                } finally {
                    frame.remove()
                }
            },
        }
    } catch (error) {
        frame.remove()
        throw error
    }
}

export const disconnectedMessage = 'Camera disconnected. Reconnect it or choose another camera, then try again.'

function explain(error: unknown, tracking: boolean) {
    if (error instanceof DOMException) {
        switch (error.name) {
            case 'NotAllowedError':
                return 'Camera blocked. Allow camera access for Pomolock-in in Chrome, then try again.'
            case 'NotFoundError':
                return 'No camera found. Connect a camera and try again.'
            case 'OverconstrainedError':
                return 'Selected camera unavailable. Refresh the list and choose another camera.'
            case 'NotReadableError':
                return 'Camera unavailable. Close other apps using it and try again.'
        }
    }
    return tracking
        ? 'Could not start face tracking. Reload this tab and try again.'
        : 'Could not start the preview. Check your camera and try again.'
}

interface CameraOptions {
    deviceId: string
    onReady: (id: string) => void
    onError: (message: string) => void
}

export function watchCamera(video: HTMLVideoElement, {
    deviceId, onReady, onError,
}: CameraOptions) {
    let stopped = false
    let stream: MediaStream | undefined

    function stop() {
        if (stopped) return
        stopped = true
        stream?.getTracks().forEach(track => {
            track.removeEventListener('ended', disconnected)
            track.stop()
        })
        video.srcObject = null
    }

    function fail(message: string) {
        if (stopped) return
        stop()
        onError(message)
    }

    function disconnected() {
        fail(disconnectedMessage)
    }

    async function start() {
        if (stopped) return
        const input = await navigator.mediaDevices.getUserMedia({
            video: {width: 640, height: 480, deviceId: deviceId ? {exact: deviceId} : undefined},
            audio: false,
        })
        // Consent can arrive after the user has paused or disabled tracking.
        if (stopped) {
            input.getTracks().forEach(track => track.stop())
            return
        }
        stream = input
        stream.getTracks().forEach(track => track.addEventListener('ended', disconnected))
        video.srcObject = stream
        await video.play()
        if (!stopped) onReady(input.getVideoTracks()[0].getSettings().deviceId ?? '')
    }

    queueMicrotask(() => start().catch(error => fail(explain(error, false))))
    return stop
}

// Calibration and tracking can start or stop without reopening the video device.
export function watchFace(video: HTMLVideoElement, {
    onFrame, onError, createDetector = loadDetector,
}: {
    onFrame: (result: FaceLandmarkerResult, time: number) => void
    onError: (message: string) => void
    createDetector?: typeof loadDetector
}) {
    let stopped = false
    let detector: Detector | undefined
    let timeout: ReturnType<typeof setTimeout> | undefined
    let lastFrameTime = -1

    function stop() {
        if (stopped) return
        stopped = true
        clearTimeout(timeout)
        detector?.close()
    }

    function fail(error: unknown) {
        if (stopped) return
        stop()
        onError(explain(error, true))
    }

    function sample() {
        if (stopped || !detector) return
        try {
            if (video.readyState >= 2 && video.currentTime !== lastFrameTime) {
                lastFrameTime = video.currentTime
                const now = performance.now()
                onFrame(detector.detectForVideo(video, now), now)
            }
            // requestAnimationFrame stops in hidden tabs. Sample at most five times per second.
            timeout = setTimeout(sample, 200)
        } catch (error) {
            fail(error)
        }
    }

    createDetector().then(model => {
        if (stopped) return model.close()
        detector = model
        sample()
    }).catch(fail)
    return stop
}
