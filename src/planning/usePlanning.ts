import {useEffect, useState} from 'react'
import type {Provider} from './suggestGoals'
import type {Endpoint, Credential} from './endpoint'

// Wait for both stores to avoid briefly offering cloud planning to Nano users.
export function usePlanning() {
  const [preferences, setPreferences] = useState<{
    provider:Provider; hasKey:boolean; endpoint?:Endpoint; hasEndpointKey?:boolean
  }>()
  useEffect(() => {
    let revision = 0
    async function load() {
      const current = ++revision
      try {
        const [local, session] = await Promise.all([
          chrome.storage.local.get<{aiProvider?:Provider; endpoint?:Endpoint}>(['aiProvider', 'endpoint']),
          chrome.storage.session.get<{geminiKey?:string; endpointKey?:Credential}>(['geminiKey','endpointKey']),
        ])
        if (revision === current) setPreferences({
          provider: local.aiProvider ?? 'api',
          hasKey: Boolean(session.geminiKey),
          endpoint: local.endpoint,
          hasEndpointKey: Boolean(session.endpointKey?.key && session.endpointKey.baseUrl === local.endpoint?.baseUrl),
        })
      } catch {
        if (revision === current) setPreferences({provider:'nano', hasKey:false})
      }
    }
    function update(changes: Record<string, chrome.storage.StorageChange>) {
      if (changes.aiProvider || changes.geminiKey || changes.endpoint || changes.endpointKey) void load()
    }
    chrome.storage.onChanged.addListener(update)
    void load()
    return () => {
      revision++
      chrome.storage.onChanged.removeListener(update)
    }
  }, [])
  return preferences
}
