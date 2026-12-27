import {Bell, RotateCcw} from 'lucide-react'
import {useLocalPreference} from '../shared/storage'
import {useTabState} from '../shared/useTabState'
import {defaultReminderDelays, validDelay} from './tracking/tracker.ts'

export function useReminderDelays() {
    const [saved, setDelays] = useLocalPreference('cameraReminderDelays', defaultReminderDelays)
    const delays = {
        away: validDelay(saved?.away) ? saved.away : defaultReminderDelays.away,
        missing: validDelay(saved?.missing) ? saved.missing : defaultReminderDelays.missing,
    }
    return [delays, setDelays] as const
}

// Keep the original session keys independent of the displayed headings.
const delayFields = {
    away: {label: 'Looking Away', draftKey: 'delay-Looking away'},
    missing: {label: 'No Face Detected', draftKey: 'delay-No face detected'},
}

function DelayInput({kind, seconds, save}: { kind: keyof typeof delayFields; seconds: number; save: (value: number) => void }) {
    const {label, draftKey} = delayFields[kind]
    // Don't shorten a live timer while the user is midway through typing a value.
    const [draft, setDraft] = useTabState<string | undefined>(draftKey, undefined)
    const invalid = draft !== undefined && !validDelay(Number(draft))
    return <div>
        <label>
            {label}
            <span>
        <input type="number" aria-label={label + ' (seconds)'} min="0" step="any" required
               value={draft ?? seconds} aria-invalid={invalid} data-restore-focus={draft !== undefined}
               onChange={event => setDraft(event.currentTarget.value)}
               onKeyDown={event => {
                   if (event.key === 'Enter') event.currentTarget.blur()
                   if (event.key === 'Escape' && draft !== undefined) {
                       event.preventDefault()
                       setDraft(undefined)
                   }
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

export default function ReminderTiming() {
    const [delays, onChange] = useReminderDelays()
    return <section className="camera-timing">
        <h3><Bell size={16}/>Webcam Reminder Timing</h3>
        <p>These delays apply to all three sensitivity modes. Press Enter or leave a field to save.</p>
        <fieldset aria-label="Webcam Reminder Delays">
            <DelayInput kind="away" seconds={delays.away} save={away => onChange({...delays, away})}/>
            <DelayInput kind="missing" seconds={delays.missing} save={missing => onChange({...delays, missing})}/>
        </fieldset>
        <button className="reset" type="button" onClick={() => onChange(defaultReminderDelays)}>
            <RotateCcw size={15}/>Reset to defaults
        </button>
    </section>
}
