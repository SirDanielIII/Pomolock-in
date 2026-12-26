import {StrictMode, useState, type ComponentType, type ReactNode} from 'react'
import {createRoot} from 'react-dom/client'
import {Moon, Settings2, Sun, Video, Volume2, VolumeX} from 'lucide-react'
import {useTheme} from '../shared/useTheme'
import {useLocalValue} from '../shared/useLocalValue'
import type {TimerState} from '../timer/model'
import {useTimer} from '../timer/useTimer'
import Timer from '../timer/Timer'
import Settings from './Settings'
import '../timer/timer.css'
import './settings.css'
import './app.css'

type AppProps = {
  view: 'popup' | 'workspace'
  Page: ComponentType<{timer: TimerState; controls: ReactNode}>
}

export function mountApp(view: AppProps['view'], Page: AppProps['Page']) {
  createRoot(document.getElementById('root')!).render(<StrictMode><App view={view} Page={Page}/></StrictMode>)
}

function ThemeButton() {
  const dark = useTheme() !== 'light'
  const next = dark ? 'light' : 'dark'
  const label = `Switch to ${next} mode`

  return <button className="icon-button" title={label} aria-label={label}
    onClick={() => chrome.storage.local.set({theme:next})}>
    {dark ? <Sun size={19}/> : <Moon size={19}/>}
  </button>
}

function showWebcam() {
  const panel = document.getElementById('webcam')
  panel?.focus({preventScroll:true})
  panel?.scrollIntoView({block:'center'})
}

function App({view, Page}: AppProps) {
  const controller = useTimer()
  const [settings, setSettings] = useState(false)
  const muted = useLocalValue('muted', false)
  const customize = () => setSettings(true)
  const controls = <Timer controller={controller} customize={customize}/>

  return <div className={view}>
    <header className="topbar">
      <h1><img src="/icons/icon48.png" width="30" height="30" alt=""/>Pomolock-in</h1>
      {view === 'workspace' && <>
        <span>Workspace</span>
        <button className="webcam-link" onClick={showWebcam} aria-label="Go to webcam" title="Go to webcam">
          <Video size={18}/> <b>Webcam</b>
        </button>
      </>}
      <button className="icon-button sound" title={muted ? 'Unmute sounds' : 'Mute sounds'}
        aria-label={muted ? 'Unmute sounds' : 'Mute sounds'}
        onClick={() => chrome.storage.local.set({muted:!muted})}>
        {muted ? <VolumeX size={19}/> : <Volume2 size={19}/>}
      </button>
      <ThemeButton/>
      <button className="icon-button" title="Settings" aria-label="Settings" onClick={customize}>
        <Settings2 size={20}/>
      </button>
    </header>
    <main><Page timer={controller.timer} controls={controls}/></main>
    {settings && <Settings controller={controller} close={() => setSettings(false)}/>}
  </div>
}
