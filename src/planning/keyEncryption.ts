// IndexedDB can persist a non-exportable CryptoKey by structured clone. Chrome
// storage only accepts JSON, so it holds the encrypted credentials separately.
async function profileKey(create: boolean) {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open('pomolock-credentials', 1)
        request.onupgradeneeded = () => request.result.createObjectStore('keys')
        request.onerror = () => reject(request.error)
        request.onsuccess = () => resolve(request.result)
    })
    try {
        const existing = await new Promise<CryptoKey | undefined>((resolve, reject) => {
            const request = db.transaction('keys').objectStore('keys').get('profile')
            request.onerror = () => reject(request.error)
            request.onsuccess = () => resolve(request.result)
        })
        if (existing || !create) return existing

        // All writers hold the same Web Lock across extension pages and the worker.
        // Start a new transaction after key generation and wait for its commit.
        const key = await crypto.subtle.generateKey({name: 'AES-GCM', length: 256}, false, ['encrypt', 'decrypt'])
        await new Promise<void>((resolve, reject) => {
            const tx = db.transaction('keys', 'readwrite')
            tx.onabort = () => reject(tx.error)
            tx.oncomplete = () => resolve()
            tx.objectStore('keys').put(key, 'profile')
        })
        return key
    } finally {
        db.close()
    }
}

const encoder = new TextEncoder()
const encode = (bytes: Uint8Array) => btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(''))
const decode = (text: string) => Uint8Array.from(atob(text), char => char.charCodeAt(0))

function params(name: string, iv: Uint8Array<ArrayBuffer>) {
    return {name: 'AES-GCM', iv, additionalData: encoder.encode('pomolock-in:v1:' + name)}
}

export async function encryptKey(name: string, value: unknown) {
    const key = await profileKey(true)
    if (!key) throw new Error('Missing profile key')
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const bytes = encoder.encode(JSON.stringify(value))
    const encrypted = await crypto.subtle.encrypt(params(name, iv), key, bytes)
    return {version: 1, iv: encode(iv), ciphertext: encode(new Uint8Array(encrypted))}
}

export async function decryptKey(name: string, record: unknown): Promise<unknown> {
    if (!record || typeof record !== 'object' || !('version' in record) || record.version !== 1 ||
        !('iv' in record) || typeof record.iv !== 'string' ||
        !('ciphertext' in record) || typeof record.ciphertext !== 'string') return

    const key = await profileKey(false)
    if (!key) return
    const bytes = await crypto.subtle.decrypt(params(name, decode(record.iv)), key, decode(record.ciphertext))
    return JSON.parse(new TextDecoder().decode(bytes))
}
