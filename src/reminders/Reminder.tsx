import {useEffect, useState} from 'react'
import {createRoot} from 'react-dom/client'
import {ArrowUpRight, Coffee, CircleCheck, Globe, ListChecks, Timer, Video} from 'lucide-react'
import {openWorkspace} from '../shared/openWorkspace'
import {watchStorage} from '../shared/storage'
import type {Reminder} from '../background/reminders'
import {useTheme} from '../shared/useTheme'
import './reminder.css'

const icons = {away: Video, distracted: Globe, goal: ListChecks, break: Coffee, work: Timer, complete: CircleCheck}

function ReminderWindow() {
    const [alert, setAlert] = useState<Reminder>()
    useTheme()
    useEffect(() => {
        let timeout: number
        const closeOnEscape = (event: KeyboardEvent) => {
            if (event.key === 'Escape') window.close()
        }
        // The worker reuses this window. Replacing a reminder restarts its expiry.
        const stop = watchStorage(chrome.storage.session, 'reminder', value => {
            const reminder = value as Reminder | undefined
            clearTimeout(timeout)
            if (!reminder || reminder.expires <= Date.now()) return window.close()
            setAlert(reminder)
            timeout = window.setTimeout(() => window.close(), reminder.expires - Date.now())
        }, () => window.close())
        window.addEventListener('keydown', closeOnEscape)
        return () => {
            clearTimeout(timeout)
            stop()
            window.removeEventListener('keydown', closeOnEscape)
        }
    }, [])
    if (!alert) return null
    const Icon = icons[alert.event]
    return <main className="reminder">
        <header><img src="/icons/icon48.png" alt=""/> Pomolock-in</header>
        <div role="alert">
            <h1><Icon size={23}/>{alert.title}</h1>
            <p>{alert.message}</p>
        </div>
        <footer>
            <button className="secondary" onClick={async () => {
                await openWorkspace();
                window.close()
            }}>
                Open workspace <ArrowUpRight size={16}/>
            </button>
            <button className="primary" onClick={() => window.close()}>Dismiss</button>
        </footer>
    </main>
}

createRoot(document.getElementById('root')!).render(<ReminderWindow/>)
