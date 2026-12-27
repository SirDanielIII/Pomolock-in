import {useEffect, useEffectEvent, useState} from 'react'
import {Check, ExternalLink, LoaderCircle, X} from 'lucide-react'
import {askNano, nanoAvailability, type NanoState} from '../nano'
import {usePlanningRequest} from '../usePlanning'
import {samplePrompt, validateSample} from '../tasks'
import {useTabState} from '../../shared/useTabState'

type Props = {
    active: boolean
    pending: boolean
    save: () => void
}

type NanoCheck = {
    state: NanoState
    progress?: string
    error?: string
    passed?: boolean
}

const status = {
    available: 'Nano is downloaded.',
    downloadable: 'Nano needs a download first.',
    downloading: 'Chrome is downloading Nano…',
    unavailable: 'Nano isn’t available in this browser.',
}

export function NanoDetails({state, progress, passed, error}: Partial<NanoCheck>) {
    const loading = !state || state === 'downloading' || (state !== 'available' && progress)
    const icon = loading ? <LoaderCircle className="ai-spinner" aria-hidden/> :
        state === 'available' ? <Check className="ai-success" aria-hidden/> : <X className="ai-failure" aria-hidden/>
    return <>
        <ul className="ai-notes" aria-live="polite">
            <li>
                {icon}
                {!state ? 'Checking for Nano…' : loading && progress ? progress : status[state]}
            </li>
            {state === 'available' && progress && <li><LoaderCircle className="ai-spinner" aria-hidden/>Trying a sample goal…</li>}
            {passed && <li><Check className="ai-success" aria-hidden/>Ready to plan.</li>}
            {error && <li><X className="ai-failure" aria-hidden/><span role="alert">{error}</span></li>}
        </ul>
        {state !== 'unavailable' && <ul className="ai-notes">
            <li>Runs on your device. Your goals stay here.</li>
            <li>No API key needed.</li>
        </ul>}
    </>
}

export default function NanoSettings({active, pending, save}: Props) {
    const [check, setCheck] = useState<NanoCheck>()
    const [expanded, setExpanded] = useTabState('nanoManagement', false)
    const request = usePlanningRequest()

    function checkNano(runTest: boolean, allowDownload = false) {
        const signal = request.start()
        void nanoAvailability().then(async state => {
            if (signal.aborted) return
            if (!runTest || state === 'unavailable' || (state !== 'available' && !allowDownload)) {
                setCheck({state})
                return
            }

            function report(progress: string) {
                if (!signal.aborted) setCheck({state, progress})
            }

            try {
                const answer = await askNano(samplePrompt, signal, report, state, allowDownload)
                if (signal.aborted) return
                try {
                    validateSample(answer)
                } catch {
                    setCheck({state: 'available', error: 'Nano replied without two distinct steps for the sample presentation. Try again.'})
                    return
                }
                setCheck({state: 'available', passed: true})
            } catch {
                if (signal.aborted) return
                const current = await nanoAvailability()
                if (!signal.aborted) setCheck({
                    state: current, error: current === 'available'
                        ? 'Chrome couldn’t get a response from Nano. Try again.'
                        : 'Nano isn’t ready. Check the download in Chrome AI settings.'
                })
            }
        })
    }

    // Merely opening settings for the active provider should not start a session.
    const checkSelection = useEffectEvent(checkNano)
    useEffect(() => checkSelection(!active), [active])

    const ready = check?.passed || (active && check?.state === 'available' && !check.error)
    return <>
        <NanoDetails {...check}/>
        {check && <div className="ai-actions">
            {check.progress ? <button className="secondary" onClick={() => checkNano(false)}>Cancel</button>
                : ready ? <button className="primary" disabled={pending} onClick={save}>Save preference</button>
                    : check.state !== 'unavailable' && <button className="primary" disabled={pending} onClick={() => {
                    setCheck(undefined)
                    checkNano(true, check.state !== 'available')
                }}>
                    {check.state === 'downloadable' ? 'Download and test Gemini Nano' :
                        check.state === 'downloading' ? 'Finish download and test' : 'Try again'}
                </button>}
        </div>}
        <details className="nano-management" open={expanded} onToggle={e => setExpanded(e.currentTarget.open)}>
            <summary>Manage Gemini Nano</summary>
            <ul className="ai-notes">
                <li>Switching providers keeps Nano installed.</li>
                <li>To delete Nano, open Chrome AI settings below and turn off <b>On-device AI</b>.</li>
                <li>Chrome also removes its other on-device AI models and blocks new downloads while this is off. Other Chrome features may stop working.</li>
            </ul>
            <button type="button" className="secondary" onClick={() => chrome.tabs.create({url: 'chrome://settings/ai'})}>
                Open Chrome AI settings <ExternalLink size={14}/>
            </button>
        </details>
    </>
}
