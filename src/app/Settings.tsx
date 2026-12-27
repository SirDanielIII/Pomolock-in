import {useEffect, useRef} from 'react'
import PlanningSettings from '../planning/settings/PlanningSettings'
import ReminderTiming from '../camera/ReminderTiming'
import {useTabState} from '../shared/useTabState'
import {RotateCcw, X} from 'lucide-react'
import {durationMinutes} from '../timer/model'
import type {TimerController} from '../timer/useTimer'
import './settings.css'

function TimerInput({name, value}: { name: string; value: number }) {
    const [draft, setDraft] = useTabState<string | undefined>('timer-' + name, undefined)
    const rounds = name === 'loops'
    return <input type="number" name={name} defaultValue={draft ?? value}
                  required min={rounds ? 1 : 0} step={rounds ? 1 : 'any'} onInput={({currentTarget: input}) => {
        setDraft(input.value)
        input.setCustomValidity(!rounds && input.valueAsNumber <= 0 ? 'Enter a duration greater than zero.' : '')
    }}/>
}

export type SettingsPage = 'timer' | 'planning' | 'reminders'

export default function Settings({controller, page, onChange}: {
    controller: TimerController
    page: SettingsPage
    onChange: (page?: SettingsPage) => void
}) {
    const {timer, send, error} = controller
    const ref = useRef<HTMLDialogElement>(null)
    const close = () => onChange()
    useEffect(() => {
        const dialog = ref.current
        dialog?.showModal()
        dialog?.querySelector<HTMLInputElement>('input[data-restore-focus=true]')?.focus()
    }, [])
    return <dialog className="settings" ref={ref} onCancel={close} aria-labelledby="settings-title">
        <div className="panel-heading">
            <h2 id="settings-title">Settings</h2>
            <button className="icon-button" onClick={close} aria-label="Close settings"><X size={19}/></button>
        </div>
        <div className="settings-pages">
            <button aria-pressed={page === 'timer'} onClick={() => onChange('timer')}>Timer</button>
            <button aria-pressed={page === 'planning'} onClick={() => onChange('planning')}>AI Planning</button>
            <button aria-pressed={page === 'reminders'} onClick={() => onChange('reminders')}>Reminders</button>
        </div>
        <div className="settings-content" key={page}>
            {page === 'planning' && <PlanningSettings close={close}/>}
            {page === 'reminders' && <ReminderTiming/>}
            {page === 'timer' && <form onSubmit={async e => {
                e.preventDefault()
                const data = new FormData(e.currentTarget)
                if (await send({
                    action: 'configure', workDuration: Number(data.get('focus')) * 60,
                    breakDuration: Number(data.get('rest')) * 60, loops: Number(data.get('loops'))
                })) close()
            }}>
                <fieldset disabled={timer.timerRunning}>
                    <label>Focus (min)<TimerInput name="focus" value={durationMinutes(timer.workDuration)}/></label>
                    <label>Break (min)<TimerInput name="rest" value={durationMinutes(timer.breakDuration)}/></label>
                    <label>Rounds<TimerInput name="loops" value={timer.loops}/></label>
                    <button className="primary">Save settings</button>
                </fieldset>
                <p>{timer.timerRunning ? 'Pause to edit. Reset ends the current session.' : 'Saving starts a fresh session at round one.'}</p>
                <button className="reset" type="button" onClick={async () => {
                    if (await send({action: 'reset'})) close()
                }}><RotateCcw size={15}/> Reset to defaults
                </button>
                {error && <p role="alert">{error}</p>}
            </form>}
        </div>
    </dialog>
}
