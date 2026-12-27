import {Coffee, Pause, Play, SkipForward, SlidersHorizontal, Square, Timer as Clock} from 'lucide-react'
import {useCountdown, type TimerController} from './useTimer'
import './timer.css'

function formatTime(seconds: number) {
    const hours = Math.floor(seconds / 3600)
    return [hours || null, Math.floor(seconds / 60) % 60, seconds % 60]
        .filter(v => v !== null).map(v => String(v).padStart(2, '0')).join(':')
}

const presets = [[20, 5], [40, 10], [60, 15], [75, 30]]

export default function Timer({controller, customize, dark}: { controller: TimerController; customize: () => void; dark: boolean }) {
    const {timer, send, ready, error} = controller
    const seconds = useCountdown(controller)
    const {timerRunning: running, isWorkPhase: focus, loopsCurrent, loops, workDuration, breakDuration} = timer
    const paused = !running && (!focus || timer.remainingTime < workDuration || loopsCurrent > 1)
    const duration = focus ? workDuration : breakDuration
    const phase = focus ? 'Focus' : 'Break'
    return <section className="panel timer" aria-label="Pomodoro Timer">
        <div className={focus ? 'landscape' : 'landscape break'}>
            <div className="phase" aria-live="polite">
                {focus ? <Clock size={15}/> : <Coffee size={15}/>}
                {timer.stats.finished ? 'Session Complete' : phase + (paused ? ' Paused' : '')}
            </div>
            <div role="timer" className={seconds >= 3600 ? 'digits long' : 'digits'}>{formatTime(seconds)}</div>
            <div className="round">{timer.stats.finished ? timer.stats.completed + ' of ' + loops + ' rounds done' : 'Round ' + loopsCurrent + ' of ' + loops}</div>
            <img alt="" src={dark ? '/meadow-night.svg' : '/meadow.svg'}/>
            <div className="progress" style={{width: Math.min(100, seconds / duration * 100) + '%'}}/>
        </div>
        <div className="controls">
            <button className="primary" disabled={!ready} onClick={() => send({action: running ? 'pause' : 'start'})}>
                {running ? <Pause size={18} fill="currentColor"/> : <Play size={17} fill="currentColor"/>}
                {running ? 'Pause' : paused ? 'Resume' : 'Start focus'}
            </button>
            <button className="secondary" title="Stop session" aria-label="Stop session" disabled={!running && !paused}
                    onClick={() => send({action: 'stop'})}><Square size={17} fill="currentColor"/></button>
            <button className="secondary" title="Skip to next phase" aria-label="Skip phase" disabled={!running}
                    onClick={() => send({action: 'skip'})}><SkipForward size={19} fill="currentColor"/></button>
        </div>
        {error && <p role="alert">{error}</p>}
        <div className="preset-heading">
            <span>Focus / Break <small>· min</small></span>
            <button onClick={customize}><SlidersHorizontal size={15}/> Customize</button>
        </div>
        <div className="presets">
            {presets.map(([work, rest]) => <button key={work} disabled={!ready || running}
                                                   aria-pressed={workDuration === work * 60 && breakDuration === rest * 60}
                                                   onClick={() => send({action: 'configure', workDuration: work * 60, breakDuration: rest * 60, loops})}>
                {work} <span>/</span> {rest}
            </button>)}
        </div>
    </section>
}
