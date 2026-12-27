import type {Goal} from '../goals/model.ts'
import {checkSite, type defaultRules} from '../sites/rules.ts'
import type {TimerMessage, TimerState} from '../timer/model.ts'
import {showReminder} from './reminders.ts'

export function registerSiteGuard(dispatch: (message: TimerMessage) => Promise<TimerState>) {
    let lastReminder = 0

    async function inspectActiveTab() {
        const {rules, timer} = await chrome.storage.local.get<{
            rules?: typeof defaultRules, timer?: TimerState
        }>(['rules', 'timer'])
        if (!rules?.enabled || !timer?.isWorkPhase || !timer.endsAt || timer.endsAt <= Date.now()) return
        if (!rules.blocked && !rules.checkGoals) return
        const goals = rules.checkGoals ? (await chrome.storage.local.get<{ goals?: Goal[] }>('goals')).goals ?? [] : []
        const [tab] = await chrome.tabs.query({active: true, lastFocusedWindow: true})
        if (!tab?.url || tab.id === undefined || tab.incognito) return
        const decision = checkSite(rules, tab.url, tab.status === 'complete' ? tab.title ?? '' : '', goals)
        if (decision === 'pause') {
            const paused = await dispatch({action: 'distracted'})
            if (paused.stats.distractions <= timer.stats.distractions) return

            // The popup takes focus. Only close the original tab if it still matches.
            const current = await chrome.tabs.get(tab.id)
            const url = current.pendingUrl ?? current.url
            if (url && checkSite(rules, url, '', []) === 'pause') await chrome.tabs.remove(tab.id)
        } else if (decision === 'remind' && Date.now() - lastReminder > 60_000) {
            lastReminder = Date.now()
            const title = 'Quick Focus Check'
            const message = 'No goal keywords matched this page. Is it part of your current task?'
            // The reminder window has its own queue. Keep checking tabs while it opens.
            void showReminder('goal', title, message)
            await chrome.notifications.create('goal-check', {
                type: 'basic', iconUrl: 'icons/icon128.png', title, message,
            })
        }
    }

    // Activation, navigation and load completion can all report the same visit.
    let pending = Promise.resolve()

    function inspect() {
        pending = pending.then(inspectActiveTab).catch(console.warn)
    }

    chrome.tabs.onActivated.addListener(inspect)
    chrome.tabs.onUpdated.addListener((_id, changes, tab) => {
        if (tab.active && (changes.url || changes.status === 'complete')) inspect()
    })
    chrome.windows.onFocusChanged.addListener(id => {
        if (id !== chrome.windows.WINDOW_ID_NONE) inspect()
    })
    chrome.storage.local.onChanged.addListener(changes => {
        const current = changes.timer?.newValue as TimerState | undefined
        const previous = changes.timer?.oldValue as TimerState | undefined
        if (changes.rules || (current?.endsAt && current.endsAt !== previous?.endsAt)) inspect()
    })
}
