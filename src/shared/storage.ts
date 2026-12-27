import {useEffect, useState} from 'react'

// Subscribe before reading. An edit in another view can arrive while the
// initial read is in flight, and that older snapshot must never win.
export function watchStorage(area: chrome.storage.StorageArea, key: string,
                             receive: (value: unknown, changed: boolean) => void, onError?: () => void) {
    let stale = false

    function update(changes: Record<string, chrome.storage.StorageChange>) {
        if (!(key in changes)) return
        stale = true
        receive(changes[key].newValue, true)
    }

    area.onChanged.addListener(update)
    void area.get(key).then(data => {
        if (!stale) receive(data[key], false)
    }, () => {
        if (!stale) onError?.()
    })
    return () => {
        stale = true
        area.onChanged.removeListener(update)
    }
}

export function useLocalValue<T>(key: string, initial: T) {
    return useLocalPreference(key, initial)[0]
}

export function useLocalPreference<T>(key: string, initial: T) {
    const [value, setValue] = useState(initial)
    useEffect(() => watchStorage(chrome.storage.local, key,
        next => setValue((next ?? initial) as T)), [key, initial])

    function save(next: T) {
        // Controlled inputs need the new value before Chrome's storage event arrives.
        setValue(next)
        void chrome.storage.local.set({[key]: next})
    }

    return [value, save] as const
}
