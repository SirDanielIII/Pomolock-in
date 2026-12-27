import {decryptKey, encryptKey} from './keyEncryption.ts'

export type Credential = { baseUrl: string; key: string }
type Keys = { geminiKey: string; endpointKey: Credential }
export type KeyStatus = 'session' | 'local' | 'unavailable'

export function canUseKey(status?: KeyStatus) {
    return status === 'session' || status === 'local'
}

const lock = 'pomolock-credentials'
const providers = ['geminiKey', 'endpointKey'] as const

function restrictLocalStorage() {
    return chrome.storage.local.setAccessLevel({accessLevel: 'TRUSTED_CONTEXTS'})
}

function isCredential<K extends keyof Keys>(name: K, value: unknown): value is Keys[K] {
    if (name === 'geminiKey') return typeof value === 'string' && !!value
    return !!value && typeof value === 'object' && !('version' in value) &&
        'baseUrl' in value && typeof value.baseUrl === 'string' && !!value.baseUrl &&
        'key' in value && typeof value.key === 'string' && !!value.key
}

// Upgrade both providers, even if the planner isn't open. Re-read under the
// write lock so a concurrent removal or replacement always wins.
export async function initializeCredentials() {
    // Still protect any old plaintext if Chrome cannot change the access level.
    // New opt-ins require both restricted access and successful encryption.
    await restrictLocalStorage().catch(() => console.warn('Could not restrict extension storage access.'))
    await navigator.locks.request(lock, async () => {
        const local = await chrome.storage.local.get([...providers])
        for (const name of providers) {
            const value = local[name]
            if (!isCredential(name, value)) continue
            try {
                const session = await chrome.storage.session.get(name)
                if (!session[name]) {
                    await chrome.storage.local.set({[name]: await encryptKey(name, value)})
                    continue
                }
            } catch {
                // If encryption is unavailable, require re-entry instead of keeping plaintext.
                console.warn('Could not encrypt a previously remembered API key. Please enter it again.')
            }
            await chrome.storage.local.remove(name)
        }
    })
}

async function storedKeys(name: keyof Keys) {
    const [session, local] = await Promise.all([
        chrome.storage.session.get<Partial<Keys>>(name),
        chrome.storage.local.get(name),
    ])
    return {session: session[name], local: local[name]}
}

export async function readKey<K extends keyof Keys>(name: K): Promise<{ value?: Keys[K]; storage: KeyStatus } | undefined> {
    let saved = await storedKeys(name)
    if (isCredential(name, saved.local)) {
        // An extension page can open before worker startup finishes.
        await initializeCredentials()
        saved = await storedKeys(name)
    }
    if (isCredential(name, saved.session)) return {value: saved.session, storage: 'session'}
    if (saved.local === undefined) return
    // A lost profile key or damaged record only affects this provider.
    const value = await decryptKey(name, saved.local).catch(() => undefined)
    if (isCredential(name, value)) return {value, storage: 'local'}
    return {storage: 'unavailable'}
}

export async function readEndpointKey(baseUrl: string) {
    const saved = await readKey('endpointKey')
    if (!saved?.value?.key || saved.value.baseUrl !== baseUrl) throw new Error('Endpoint key missing. Enter it again.')
    return saved.value.key
}

// Serialize moves and removals across extension pages. Never write a session key to disk.
export function saveKey<K extends keyof Keys>(name: K, value: Keys[K] | undefined, remember = false) {
    return navigator.locks.request(lock, async () => {
        if (!value) {
            await Promise.all([
                chrome.storage.local.remove(name),
                chrome.storage.session.remove(name === 'geminiKey' ? [name, 'geminiRetryAt'] : name),
            ])
            return
        }
        if (remember) {
            await restrictLocalStorage()
            await chrome.storage.local.set({[name]: await encryptKey(name, value)})
            await chrome.storage.session.remove(name)
        } else {
            // If the popup closes mid-move, an opted-out key must not return on restart.
            await chrome.storage.local.remove(name)
            await chrome.storage.session.set({[name]: value})
        }
    })
}
