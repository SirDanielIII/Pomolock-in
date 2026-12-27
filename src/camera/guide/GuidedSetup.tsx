import {useEffect, useRef, useState, type RefObject} from 'react'
import {AudioLines, CircleCheck, RotateCcw, ScanFace, ShieldCheck, X} from 'lucide-react'
import {watchStorage} from '../../shared/storage'
import {watchFace} from '../capture'
import {createGuide, type GuideView} from './guide'
import {createGuideCues} from './guideCues'
import {screenPoints, type Reference} from '../tracking/pose'
import type {TrackingOptions} from '../tracking/tracker'
import './guided.css'

// The same prompts are spoken and used in full-sentence retry messages.
// Only the on-screen headings need title case.
function stepHeading(prompt: string) {
    return prompt.split(' ').map(word => ['of', 'on', 'the', 'to'].includes(word)
        ? word : word.charAt(0).toUpperCase() + word.slice(1)).join(' ')
}

interface Props {
    source: RefObject<HTMLVideoElement | null>
    options: TrackingOptions
    onApply: (reference: Reference) => Promise<boolean>
    onCancel: () => void
    onError: (message: string) => void
}

export default function GuidedSetup({source, options, onApply, onCancel, onError}: Props) {
    const dialog = useRef<HTMLDialogElement>(null)
    const mirror = useRef<HTMLVideoElement>(null)
    const audio = useRef<ReturnType<typeof createGuideCues> | null>(null)
    const [muted, setMuted] = useState(false)
    const [sound, setSound] = useState<boolean>()
    const withSound = sound ?? !muted
    const [audioFailed, setAudioFailed] = useState(false)
    const [screens, setScreens] = useState(1 + (options.baseline?.monitors?.length ?? 0))
    const [run, setRun] = useState<ReturnType<typeof createGuide>>()
    const [view, setView] = useState<GuideView>()
    const [saving, setSaving] = useState(false)
    const [failed, setFailed] = useState(false)
    const relaxed = options.sensitivity === 'relaxed'
    const [hidden, setHidden] = useState(document.hidden)

    // The speaker in another view can mute a running guide or a sound test.
    useEffect(() => watchStorage(chrome.storage.local, 'muted', value => {
        setMuted(!!value)
        if (value) {
            // Preserve an explicit opt-out when the global speaker is turned back on.
            setSound(previous => previous === false ? false : undefined)
            stopSound()
        }
    }), [])

    useEffect(() => {
        const el = dialog.current!
        const player = mirror.current!
        // Mirror the existing preview. Only its owner starts or stops the camera.
        player.srcObject = source.current?.srcObject ?? null
        el.showModal()

        function visibility() {
            setHidden(document.hidden)
        }

        document.addEventListener('visibilitychange', visibility)
        return () => {
            document.removeEventListener('visibilitychange', visibility)
            audio.current?.close()
            player.srcObject = null
            el.close()
        }
    }, [source])

    const running = !!run && (!view || view.kind === 'running')
    // After unmuting, play only future prompts without restarting the current step.
    useEffect(() => {
        if (running && withSound) audio.current ??= createGuideCues()
    }, [running, withSound])

    useEffect(() => {
        const input = source.current
        if (!running || !run || !input) return
        // A reminder can cover the guide. Discard only the interrupted measurement.
        if (hidden) {
            run.retry()
            audio.current?.stopCue()
            return
        }
        let previous = '', lastStatus = ''
        return watchFace(input, {
            onError,
            onFrame(frame, now) {
                const next = run.read(frame, now)
                const title = next.kind === 'running' ? next.title
                    : next.kind === 'retry' ? 'Retry this step' : 'Calibration complete'
                if (next.kind === 'running') {
                    if (title === previous && next.status === lastStatus) return
                    lastStatus = next.status
                }
                if (title !== previous) {
                    if (next.kind !== 'running' || next.phase === 'Return') {
                        const cue = previous.startsWith('Eyes') && next.kind !== 'running' ? 'Eyes back to center. ' + title : title
                        void audio.current?.beep(cue)
                    } else audio.current?.say(title)
                    previous = title
                }
                setView(next)
            },
        })
    }, [run, running, source, onError, hidden])

    function start() {
        setFailed(false)
        if (withSound) audio.current ??= createGuideCues()
        else stopSound()
        if (view?.kind === 'retry') run?.retry()
        else setRun(createGuide(options, screens))
        setView(undefined)
    }

    function stopSound() {
        audio.current?.close()
        audio.current = null
        setAudioFailed(false)
    }

    function retryCheck(index: number) {
        run?.retryCheck(index)
        setFailed(false)
        setView(undefined)
    }

    async function testSound() {
        const cues = audio.current ??= createGuideCues()
        const played = await cues.beep('Eyes back to center')
        if (audio.current === cues) setAudioFailed(!played)
    }

    function finishEarly() {
        const review = run?.finish()
        if (!review) return
        void audio.current?.beep('Review your calibration')
        setView(review)
    }

    async function apply(reference: Reference) {
        setSaving(true)
        if (await onApply(reference)) onCancel()
        else {
            setSaving(false)
            setFailed(true)
        }
    }

    return <dialog className="guide" data-running={running} ref={dialog} aria-labelledby="guide-title" onCancel={onCancel}>
        <div className="panel-header">
            <h2 id="guide-title"><ScanFace size={22}/> Webcam Calibration</h2>
            <button className="icon-button" aria-label="Close calibration" onClick={onCancel}><X size={18}/></button>
        </div>
        <div className="guide-body">
            <div className="guide-video">
                <video ref={mirror} muted playsInline autoPlay aria-label="Live camera view"/>
                <span>{options.sensitivity}</span>
            </div>
            <div className="guide-content">
                {!run ? <>
                    <h3>Get Comfortable</h3>
                    <p>Sit how you normally work and center your face in the preview. Follow each prompt until the countdown ends.</p>
                    {relaxed ? <fieldset>
                            <legend>How Many Screens Do You Use?</legend>
                            {[1, 2, 3].map(n => <label key={n}><input type="radio" name="screens" checked={screens === n}
                                                                      onChange={() => setScreens(n)}/>{n} {n === 1 ? 'screen' : 'screens'}</label>)}
                        </fieldset> :
                        <p>Maximize this window. A green dot will appear at nine positions, one at a time. Keep your head still for prompts starting with “Eyes”. Allow about two
                            minutes.</p>}
                    <div className="guide-sound">
                        <label><input type="checkbox" checked={withSound} onChange={event => {
                            setSound(event.target.checked)
                            if (!event.target.checked) stopSound()
                        }}/> Sound Cues</label>
                        {withSound && <button onClick={testSound}><AudioLines size={16}/>Test sound</button>}
                    </div>
                    <p className="guide-note">{!withSound
                        ? 'Eyes back to center after four seconds when sound is off.'
                        : 'Eyes back to center at the double beep. Voice prompts use a local English voice when available.'}</p>
                    {audioFailed && <p role="alert">Couldn’t play the beep. Check your audio output or follow the countdown.</p>}
                </> : !view ? <h3 role="status">Starting the Detector…</h3> : view.kind === 'running' ?
                    <div className="guide-cue">
                        {view.dot && <span className="guide-dot" data-edge={view.dot} aria-hidden="true"/>}
                        <div className="guide-stage">Step {view.step} of {view.total} · {view.phase}</div>
                        <progress max={view.total} value={view.step} aria-label="Calibration progress"/>
                        <div aria-live="polite" aria-atomic="true">
                            <h3>{stepHeading(view.title)}</h3>
                            <p>{view.hint}</p>
                        </div>
                        <strong>{view.status}</strong>
                    </div> : view.kind === 'retry' ? <div role="alert">
                        <h3>{stepHeading(view.title)}</h3><p>{view.message}</p>
                    </div> : <>
                        <h3 aria-live="polite">{view.early ? 'Review Your Calibration' : 'Calibration Complete'}</h3>
                        <p>{relaxed ? 'Calibrated for ' + (1 + (view.reference.monitors?.length ?? 0)) +
                            (view.reference.monitors?.length ? ' screens.' : ' screen.')
                            : view.reference.eyes ? screenPoints(view.reference) + ' of 9 screen points captured.' : 'Face position captured. Eye tuning was skipped.'}</p>
                        {view.scores.length > 0 && <>
                            <p className="guide-note">Samples That Matched Each Movement</p>
                            <ul>{view.scores.map((score, i) => <li key={score.title}>
                                {!score.advice && <CircleCheck size={16}/>}
                                <span>{stepHeading(score.title)}{score.advice && <small>{score.advice}</small>}</span>
                                <b>{score.matched} / {score.total}</b>
                                <button className="icon-button" aria-label={'Retry ' + stepHeading(score.title)} title="Retry this check"
                                        disabled={saving} onClick={() => retryCheck(i)}><RotateCcw size={15}/></button>
                            </li>)}</ul>
                        </>}
                        <p className="guide-note">{view.early ? 'Only completed measurements will be applied.'
                            : 'Retry any check with the arrow beside it. Your other results will stay in place.'}</p>
                    </>}
            </div>
        </div>
        <p className="guide-note"><ShieldCheck size={16}/> {options.baseline
            ? 'Your saved measurements stay in place until you accept the new ones.'
            : 'Accepted measurements stay on this device. No video is saved.'}</p>
        {failed && <p className="camera-error" role="alert">Couldn’t save calibration. Try again or cancel to keep your current settings.</p>}
        <div className="guide-actions">
            <button className="secondary" disabled={saving} onClick={onCancel}>Cancel</button>
            {view && view.kind !== 'review' && run?.canFinish &&
                <button className="secondary" onClick={finishEarly}>Finish early</button>}
            {view?.kind === 'retry' && view.canSkip &&
                <button className="secondary" onClick={() => {
                    run?.skipSideDot();
                    setView(undefined)
                }}>Skip step</button>}
            {view?.kind === 'review' && <button className="secondary" disabled={saving} onClick={start}>Try again</button>}
            {view?.kind === 'review'
                ? <button className="primary" disabled={saving} onClick={() => void apply(view.reference)}>{saving ? 'Saving…' : 'Use calibration'}</button>
                : !running && <button className="primary" onClick={start}>{view?.kind === 'retry' ? 'Retry step' : 'Start calibration'}</button>}
        </div>
    </dialog>
}
