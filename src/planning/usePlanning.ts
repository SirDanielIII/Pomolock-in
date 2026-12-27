import {useEffect, useRef, useState} from 'react'
import {providerNames, type Provider} from './suggestGoals'
import type {Endpoint} from './endpoint/client'
import {readKey, type KeyStatus} from './credentials'

// Each form owns one request. Cancel stale results when a new choice replaces
// the request, the user cancels, or the form is closed.
export function usePlanningRequest() {
    const request = useRef<AbortController | null>(null)
    const cancel = () => request.current?.abort()
    useEffect(() => cancel, [])

    function start() {
        cancel()
        request.current = new AbortController()
        return request.current.signal
    }

    return {start, cancel}
}

export type PlanningPreferences = {
    // Remask revealed keys when another view changes the saved credentials.
    revision?: number
    provider?: Provider; geminiStorage?: KeyStatus; geminiKeyLength?: number
    endpoint?: Endpoint; endpointStorage?: KeyStatus; endpointKeyLength?: number
}

// Wait for both stores to avoid briefly offering cloud planning to Nano users.
export function usePlanning() {
    const [preferences, setPreferences] = useState<PlanningPreferences>()
    useEffect(() => {
        let revision = 0

        async function load() {
            const current = ++revision
            try {
                const [local, gemini, custom] = await Promise.all([
                    chrome.storage.local.get<{ aiProvider?: Provider; endpoint?: Endpoint }>(['aiProvider', 'endpoint']),
                    readKey('geminiKey'),
                    readKey('endpointKey'),
                ])
                // A retired provider needs a new choice, even if a cloud key is still saved.
                const provider = local.aiProvider ?? 'api'
                if (revision === current) setPreferences({
                    revision: current,
                    provider: Object.hasOwn(providerNames, provider) ? provider : undefined,
                    geminiStorage: gemini?.storage,
                    geminiKeyLength: gemini?.value?.length,
                    endpoint: local.endpoint,
                    endpointKeyLength: custom?.value?.baseUrl === local.endpoint?.baseUrl ? custom?.value?.key.length : undefined,
                    endpointStorage: custom?.value && custom.value.baseUrl !== local.endpoint?.baseUrl ? 'unavailable' : custom?.storage,
                })
            } catch {
                if (revision === current) setPreferences({})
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
