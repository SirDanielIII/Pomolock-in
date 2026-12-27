import {Check, LoaderCircle, X} from 'lucide-react'
import type {NanoState} from './nano'

const status = {
  available: 'Nano is downloaded.',
  downloadable: 'Nano needs a download first.',
  downloading: 'Chrome is downloading Nano…',
  unavailable: 'Nano isn’t available in this browser.',
}

export default function NanoDetails({state, progress, passed, error}: {
  state?: NanoState
  progress?: string
  passed?: boolean
  error?: string
}) {
  const loading = !state || state === 'downloading' || (state !== 'available' && progress)
  const Icon = loading ? LoaderCircle : state === 'available' ? Check : X
  return <>
    <ul className="ai-notes" aria-live="polite">
      <li>
        <Icon aria-hidden/>
        {!state ? 'Checking for Nano…' : loading && progress ? progress : status[state]}
      </li>
      {state === 'available' && progress && <li><LoaderCircle aria-hidden/>Trying a sample goal…</li>}
      {passed && <li><Check aria-hidden/>Ready to plan.</li>}
      {error && <li><X aria-hidden/><span role="alert">{error}</span></li>}
    </ul>
    {state !== 'unavailable' && <ul className="ai-notes">
      <li>Runs on your device. Your goals stay here.</li>
      <li>No API key needed.</li>
    </ul>}
  </>
}
