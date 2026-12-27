import type {TimerEvent} from '../timer/model.ts'

export type Reminder = {
    event: 'away' | 'distracted' | 'goal' | 'work' | 'break' | 'complete'
    title: string
    message: string
    expires: number
}

// Reuse one extension-owned window, including after the service worker restarts.
// Serialize creation so two alerts arriving together cannot open two windows.
let pending = Promise.resolve()

async function present(reminder?: Reminder) {
    if (!reminder) {
        await chrome.storage.session.remove('reminder')
        return
    }
    const url = chrome.runtime.getURL('reminder.html')
    await chrome.storage.session.set({reminder})
    const existing = (await chrome.tabs.query({windowType: 'popup'}))
        .find(tab => (tab.pendingUrl ?? tab.url) === url)
    if (existing) {
        await chrome.windows.update(existing.windowId, {focused: true})
        return
    }
    await chrome.windows.create({url, type: 'popup', width: 408, height: 300, focused: true})
}

export function showReminder(event: TimerEvent | 'goal', title: string, message: string, manual = false) {
    // A user-initiated control change can also make a previous reminder obsolete.
    const reminder: Reminder | undefined = manual || event === 'start' || event === 'pause' ||
    event === 'stop' || event === 'reset'
        ? undefined
        : {event, title, message, expires: Date.now() + 30_000}
    pending = pending.then(() => present(reminder)).catch(error => console.warn('Reminder unavailable', error))
    return pending
}
