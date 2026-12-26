import {useEffect, useState} from 'react'

export function useLocalValue<T>(key: string, initial: T) {
  return useLocalPreference(key, initial)[0]
}

export function useLocalPreference<T>(key: string, initial: T) {
  const [value, setValue] = useState(initial)
  useEffect(() => {
    let stale = false
    function update(changes: Record<string, chrome.storage.StorageChange>) {
      if (key in changes) {
        stale = true
        setValue((changes[key].newValue ?? initial) as T)
      }
    }
    chrome.storage.local.onChanged.addListener(update)
    void chrome.storage.local.get(key).then(data => {
      if (!stale && key in data) setValue(data[key] as T)
    })
    return () => {
      stale = true
      chrome.storage.local.onChanged.removeListener(update)
    }
  }, [key, initial])
  function save(next: T) {
    // Controlled inputs need the new value before Chrome's storage event arrives.
    setValue(next)
    void chrome.storage.local.set({[key]:next})
  }
  return [value, save] as const
}
