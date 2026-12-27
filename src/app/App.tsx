import {StrictMode, type ComponentType, type ReactNode} from 'react'
import {useTabState} from '../shared/useTabState'
import {createRoot} from 'react-dom/client'
import {Moon, Settings2, Sun, Video, VideoOff, Volume2, VolumeOff} from 'lucide-react'
import {useCameraControls, type CameraControls} from '../camera/useCameraControls'
import {useTheme} from '../shared/useTheme'
import {useLocalValue} from '../shared/storage'
import type {TimerState} from '../timer/model'
import {useTimer} from '../timer/useTimer'
import Timer from '../timer/Timer'
import Settings, {type SettingsPage} from './Settings'
import './app.css'

const version = chrome.runtime.getManifest().version

type AppProps = {
    view: 'popup' | 'workspace'
    Page: ComponentType<{
        timer: TimerState
        controls: ReactNode
        openPlanningSettings: () => void
        camera: CameraControls
    }>
}

export function mountApp(view: AppProps['view'], Page: AppProps['Page']) {
    createRoot(document.getElementById('root')!).render(<StrictMode><App view={view} Page={Page}/></StrictMode>)
}

function ThemeButton({dark}: { dark: boolean }) {
    const next = dark ? 'light' : 'dark'
    const label = `Switch to ${next} mode`

    return <button className="icon-button" title={label} aria-label={label}
                   onClick={() => chrome.storage.local.set({theme: next})}>
        {dark ? <Sun size={19}/> : <Moon size={19}/>}
    </button>
}

function showWebcam() {
    const panel = document.getElementById('webcam')
    panel?.focus({preventScroll: true})
    panel?.scrollIntoView({block: 'center'})
}

function App({view, Page}: AppProps) {
    const dark = useTheme() === 'dark'
    const controller = useTimer()
    const [settings, setSettings] = useTabState<SettingsPage | undefined>('settings', undefined)
    const camera = useCameraControls(controller.timer, controller.ready)
    const muted = useLocalValue('muted', false)
    const soundLabel = muted ? 'Unmute sounds' : 'Mute sounds'
    const customize = () => setSettings('timer')
    const controls = <Timer controller={controller} customize={customize} dark={dark}/>

    return <div className={view}>
        <header className="topbar">
            <div className="app-title">
                <img src="/icons/icon48.png" alt=""/>
                <h1>Pomolock-in</h1>
                <small>v{version}</small>
                {view === 'workspace' && <span>Workspace</span>}
            </div>
            {view === 'workspace' &&
                <button className="webcam-link"
                        aria-label="Webcam tracking" aria-pressed={camera.enabled} aria-controls="webcam"
                        aria-description={camera.status} title={camera.status + (camera.enabled ? ' · Disable tracking' : ' · Enable tracking')}
                        onClick={() => {
                            camera.toggleTracking();
                            showWebcam()
                        }}>
                    {camera.enabled ? <Video size={18}/> : <VideoOff size={18}/>} <b>Webcam</b>
                </button>}
            <button className="icon-button sound" title={soundLabel} aria-label={soundLabel}
                    onClick={() => chrome.storage.local.set({muted: !muted})}>
                {muted ? <VolumeOff size={19}/> : <Volume2 size={19}/>}
            </button>
            <ThemeButton dark={dark}/>
            <button className="icon-button" title="Settings" aria-label="Settings" onClick={customize}>
                <Settings2 size={20}/>
            </button>
        </header>
        <main><Page timer={controller.timer} controls={controls} openPlanningSettings={() => setSettings('planning')}
                    camera={camera}/></main>
        {settings && (controller.ready || controller.error) &&
            <Settings controller={controller} page={settings} onChange={setSettings}/>}
    </div>
}
