import {useEffect, useRef, useState} from 'react'
import {ExternalLink} from 'lucide-react'
import {askNano, nanoAvailability, type NanoState} from './nano'
import NanoDetails from './NanoDetails'
import {samplePrompt, validateSample} from './tasks'

type Props = {
  active: boolean
  pending: boolean
  save: () => void
}

type Check = {
  state: NanoState
  progress?: string
  error?: string
  passed?: boolean
}

export default function NanoSettings({active, pending, save}: Props) {
  const [check, setCheck] = useState<Check>()
  const request = useRef<AbortController | null>(null)

  function checkNano(runTest: boolean, allowDownload = false) {
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    const {signal} = controller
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
        validateSample(answer)
        setCheck({state:'available', passed:true})
      } catch {
        if (signal.aborted) return
        const current = await nanoAvailability()
        if (!signal.aborted) setCheck({state:current, error:'Nano couldn’t turn the sample goal into steps.'})
      }
    })
  }

  useEffect(() => {
    // Merely opening settings for the active provider should not start a session.
    checkNano(!active)
    return () => request.current?.abort()
  }, [active])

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
    <details className="nano-management">
      <summary>Manage Gemini Nano</summary>
      <ul className="ai-notes">
        <li>Switching providers keeps Nano installed.</li>
        <li>To delete Nano, open Chrome AI settings below and turn off <b>On-device AI</b>.</li>
        <li>Chrome also removes its other on-device AI models and blocks new downloads while this is off. Other Chrome features may stop working.</li>
      </ul>
      <button type="button" className="secondary" onClick={() => chrome.tabs.create({url:'chrome://settings/ai'})}>
        Open Chrome AI settings <ExternalLink size={14}/>
      </button>
    </details>
  </>
}
