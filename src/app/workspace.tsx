import {ChartNoAxesColumn} from 'lucide-react'
import {mountApp} from './App'
import Camera from '../camera/Camera'
import Goals from '../goals/Goals'
import SiteGuard from '../sites/SiteGuard'
import {durationMinutes, type TimerState} from '../timer/model'

function Summary({timer}: {timer: TimerState}) {
  const {stats} = timer
  return <section className="summary">
    <h2 className="panel-heading"><ChartNoAxesColumn size={20}/>{stats.finished ? 'Session complete' : 'Session overview'}</h2>
    <dl>
      <div><dt>Rounds done</dt><dd>{stats.completed}<span> / {timer.loops}</span></dd></div>
      <div><dt>Away alerts</dt><dd>{stats.away}</dd></div>
      <div><dt>Site pauses</dt><dd>{stats.distractions}</dd></div>
    </dl>
  </section>
}

mountApp('workspace', function Workspace({timer, controls, openPlanningSettings, camera}) {
  return <>
    <div className="panel session-bar">
      {controls}
      <Summary timer={timer}/>
    </div>
    <Camera {...camera}/>
    <div className="planning">
      <Goals minutes={durationMinutes(timer.workDuration)} openPlanningSettings={openPlanningSettings}/>
      <SiteGuard/>
    </div>
  </>
})
