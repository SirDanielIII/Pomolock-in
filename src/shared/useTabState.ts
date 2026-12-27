import {useLayoutEffect, useState} from 'react'

// A toolbar popup is destroyed when another window takes focus. Only its UI
// preferences need to outlive that document. Workspace state belongs to one tab.
const toolbar = location.pathname === '/index.html' && chrome.extension.getViews({type: 'popup'}).includes(window)
const reload = (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming)?.type === 'reload'
const popupState: Record<string, unknown> = toolbar
    ? (await chrome.storage.session.get<{ popupUI?: Record<string, unknown> }>('popupUI')).popupUI ?? {} : {}

function store(key: string, value?: unknown) {
    if (toolbar) {
        if (value === undefined) delete popupState[key]
        else popupState[key] = value
        void chrome.storage.session.set({popupUI: popupState})
    } else if (value === undefined) sessionStorage.removeItem(key)
    else sessionStorage.setItem(key, JSON.stringify(value))
}

// Opt in individual controls, never a whole form (which may contain credentials).
export function useTabState<T>(name: string, initial: T) {
    const key = 'ui:' + name
    const [value, setValue] = useState<T>(() => {
        if (toolbar) return (popupState[key] as T | undefined) ?? initial
        const saved = reload && sessionStorage.getItem(key)
        return saved ? JSON.parse(saved) : initial
    })
    useLayoutEffect(() => store(key, value), [key, value])
    // Closing a dialog discards its drafts. Reloading the document doesn't
    // unmount the React tree, so the next document can restore them.
    useLayoutEffect(() => () => store(key), [key])
    return [value, setValue] as const
}
