import {useEffect, useRef} from 'react'
import PlanningSettings from '../planning/PlanningSettings'
import {RotateCcw, X} from 'lucide-react'
import {durationMinutes} from '../timer/model'
import type {TimerController} from '../timer/useTimer'
import './settings.css'

function DurationInput({name, seconds}: {name:string; seconds:number}) {
  return <input type="number" name={name} defaultValue={durationMinutes(seconds)}
    required min="0" step="any" onInput={({currentTarget: input}) => {
      input.setCustomValidity(input.valueAsNumber <= 0 ? 'Enter a duration greater than zero.' : '')
    }}/>
}

export type SettingsPage = 'timer' | 'planning'

export default function Settings({controller, page, onChange}: {
  controller: TimerController
  page: SettingsPage
  onChange: (page?: SettingsPage) => void
}) {
  const {timer, send, error} = controller
  const ref = useRef<HTMLDialogElement>(null)
  const planning = page === 'planning'
  const close = () => onChange()
  useEffect(() => { ref.current?.showModal() }, [])
  return <dialog ref={ref} onCancel={close} aria-labelledby="settings-title">
    <div className="panel-heading">
      <h2 id="settings-title">Settings</h2>
      <button className="icon-button" onClick={close} aria-label="Close settings"><X size={19}/></button>
    </div>
    <div className="settings-pages">
      <button aria-pressed={!planning} onClick={() => onChange('timer')}>Timer</button>
      <button aria-pressed={planning} onClick={() => onChange('planning')}>AI planning</button>
    </div>
    {planning ? <PlanningSettings close={close}/> : <form onSubmit={async e => {
      e.preventDefault()
      const data = new FormData(e.currentTarget)
      if (await send({action:'configure', workDuration:Number(data.get('focus'))*60,
        breakDuration:Number(data.get('rest'))*60, loops:Number(data.get('loops'))})) close()
    }}>
      <fieldset disabled={timer.timerRunning}>
        <label>Focus (min)<DurationInput name="focus" seconds={timer.workDuration}/></label>
        <label>Break (min)<DurationInput name="rest" seconds={timer.breakDuration}/></label>
        <label>Rounds<input type="number" name="loops" defaultValue={timer.loops} required min="1"/></label>
        <button className="primary">Save settings</button>
      </fieldset>
      <p>{timer.timerRunning ? 'Pause to edit. Reset ends the current session.' : 'Saving starts a fresh session at round one.'}</p>
      <button className="reset" type="button" onClick={async () => {
        if (await send({action:'reset'})) close()
      }}><RotateCcw size={15}/> Reset to defaults</button>
      {error && <p role="alert">{error}</p>}
    </form>}
  </dialog>
}
