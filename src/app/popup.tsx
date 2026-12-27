import {ArrowUpRight, PanelsTopLeft} from 'lucide-react'
import {mountApp} from './App'
import {saveGoal, oldestOpenGoals, EMPTY_GOALS} from '../goals/model'
import {useLocalValue} from '../shared/storage'
import {openWorkspace} from '../shared/openWorkspace'

mountApp('popup', function Popup({controls}) {
    const goals = useLocalValue('goals', EMPTY_GOALS)
    const oldest = oldestOpenGoals(goals)
    return <>
        {controls}
        <button className="open-workspace" onClick={openWorkspace} aria-label="Open Workspace">
            <PanelsTopLeft size={20}/>
            <span>Open Workspace<small>Goals, Webcam &amp; Site Reminders</small></span>
            <ArrowUpRight size={18}/>
        </button>
        {oldest.length > 0 && <div className="popup-goals" role="group" aria-label="Unfinished goals">
            {oldest.map(goal => <label key={goal.id} className="current-goal" title={goal.text}>
                <input type="checkbox" checked={false} onChange={() => saveGoal({type: 'toggle', id: goal.id})}/>
                <span>{goal.text}</span>
            </label>)}
        </div>}
    </>
})
