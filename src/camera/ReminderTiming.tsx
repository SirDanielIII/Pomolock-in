import {useState} from 'react'
import {Bell, ChevronDown, RotateCcw} from 'lucide-react'
import {defaultReminderDelays, validDelay, type ReminderDelays} from './tracking.ts'

function DelayInput({label, seconds, save}: {label:string; seconds:number; save:(value:number) => void}) {
  // Don't shorten a live timer while the user is midway through typing a value.
  const [draft, setDraft] = useState<string>()
  const invalid = draft !== undefined && !validDelay(Number(draft))
  return <div>
    <label>
      {label}
      <span>
        <input type="number" aria-label={label + ' (seconds)'} min="0" step="any" required
          value={draft ?? seconds} aria-invalid={invalid}
          onChange={event => setDraft(event.currentTarget.value)}
          onKeyDown={event => {
            if (event.key === 'Enter') event.currentTarget.blur()
            if (event.key === 'Escape') setDraft(undefined)
          }}
          onBlur={event => {
            const value = event.currentTarget.valueAsNumber
            if (draft !== undefined && validDelay(value) && value !== seconds) save(value)
            setDraft(undefined)
          }}/>
        sec
      </span>
    </label>
    {invalid && <p className="camera-error" role="alert">Enter a time greater than zero.</p>}
  </div>
}

export default function ReminderTiming({delays, onChange}: {
  delays: ReminderDelays
  onChange: (delays: ReminderDelays) => void
}) {
  return <details className="camera-timing">
    <summary><Bell size={16}/>Reminder timing<ChevronDown size={16}/></summary>
    <p>These delays apply to all three sensitivity modes.</p>
    <fieldset aria-label="Webcam reminder delays">
      <DelayInput label="Looking away" seconds={delays.away} save={away => onChange({...delays, away})}/>
      <DelayInput label="No face detected" seconds={delays.missing} save={missing => onChange({...delays, missing})}/>
    </fieldset>
    <button className="reset" type="button" onClick={() => onChange(defaultReminderDelays)}>
      <RotateCcw size={15}/>Reset to defaults
    </button>
  </details>
}
