import {ArrowUpRight, PanelsTopLeft} from 'lucide-react'
import {mountApp} from './App'
import {saveGoal, EMPTY_GOALS} from '../goals/model'
import {useLocalValue} from '../shared/useLocalValue'
import {openWorkspace} from '../shared/openWorkspace'

mountApp('popup', function Popup({controls}) {
  const goals = useLocalValue('goals', EMPTY_GOALS)
  const goal = goals.find(item => !item.completed)
  return <>
    {controls}
    {goal && <label className="current-goal" title={goal.text}>
      <input type="checkbox" checked={false} onChange={() => saveGoal({type:'toggle', id:goal.id})}/>
      <span>{goal.text}</span>
    </label>}
    <button className="open-workspace" onClick={openWorkspace} aria-label="Open workspace">
      <PanelsTopLeft size={20}/>
      <span>Open workspace<small>Goals, webcam &amp; site reminders</small></span>
      <ArrowUpRight size={18}/>
    </button>
  </>
})
