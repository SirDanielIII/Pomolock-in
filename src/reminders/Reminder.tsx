import {useEffect, useState} from 'react'
import {createRoot} from 'react-dom/client'
import {ArrowUpRight, Coffee, CircleCheck, Globe, ListChecks, Timer, Video} from 'lucide-react'
import {openWorkspace} from '../shared/openWorkspace'
import type {Reminder} from '../background/reminders'
import {useTheme} from '../shared/useTheme'
import './reminder.css'

const icons = {away:Video, distracted:Globe, goal:ListChecks, break:Coffee, work:Timer, complete:CircleCheck}

function ReminderWindow() {
  const [alert, setAlert] = useState<Reminder>()
  useTheme()
  useEffect(() => {
    let timeout: number
    let revision = 0
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') window.close()
    }
    async function refresh() {
      const current = ++revision
      const {reminder} = await chrome.storage.session.get<{reminder?:Reminder}>('reminder')
      if (revision !== current) return
      clearTimeout(timeout)
      if (!reminder || reminder.expires <= Date.now()) return window.close()
      setAlert(reminder)
      timeout = window.setTimeout(() => window.close(), reminder.expires - Date.now())
    }
    const changed = (changes: Record<string, chrome.storage.StorageChange>) => {
      if (changes.reminder) void refresh()
    }
    chrome.storage.session.onChanged.addListener(changed)
    window.addEventListener('keydown', closeOnEscape)
    void refresh()
    return () => {
      revision++
      clearTimeout(timeout)
      chrome.storage.session.onChanged.removeListener(changed)
      window.removeEventListener('keydown', closeOnEscape)
    }
  }, [])
  if (!alert) return null
  const Icon = icons[alert.event]
  return <main className="reminder">
    <header><img src="/icons/icon48.png" width="24" height="24" alt=""/> Pomolock-in</header>
    <div role="alert">
      <h1><Icon size={23}/>{alert.title}</h1>
      <p>{alert.message}</p>
    </div>
    <footer>
      <button className="secondary" onClick={async () => {await openWorkspace(); window.close()}}>
        Open workspace <ArrowUpRight size={16}/>
      </button>
      <button className="primary" onClick={() => window.close()}>Dismiss</button>
    </footer>
  </main>
}

createRoot(document.getElementById('root')!).render(<ReminderWindow/>)
