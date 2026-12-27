import {useEffect, useId, useState} from 'react'
import {Check, Copy, Eye, EyeOff, TriangleAlert} from 'lucide-react'
import {usePlanningRequest} from '../usePlanning'

type Props = {
    label: string
    value: string
    placeholder: string
    savedKeyLength?: number
    readSavedKey: () => Promise<string | undefined>
    maxLength: number
    disabled: boolean
    onChange: (value: string, pasted: boolean) => void
}

export default function ApiKeyInput({label, value, savedKeyLength, readSavedKey, onChange, ...props}: Props) {
    const id = useId()
    const request = usePlanningRequest()
    const [showDraft, setShowDraft] = useState(false)
    const [revealed, setRevealed] = useState<string>()
    const [status, setStatus] = useState<'reading' | 'copied' | 'unavailable' | 'failed'>()
    const visible = savedKeyLength ? !!revealed : showDraft
    const action = visible ? 'Hide API key' : 'Show API key'
    const Icon = visible ? EyeOff : Eye
    const mask = savedKeyLength && !visible ? '•'.repeat(savedKeyLength) : ''
    const actionsDisabled = props.disabled || status === 'reading' || (!value.trim() && !savedKeyLength)

    function edit(next: string, pasted = false) {
        request.cancel()
        setRevealed(undefined)
        if (!next) setShowDraft(false)
        setStatus(undefined)
        onChange(next, pasted)
    }

    // Keep stored credentials out of the draft so viewing one never initiates validation.
    async function handleKeyAction(action: 'show' | 'copy') {
        const signal = request.start()
        setStatus('reading')
        let secret = value
        try {
            if (savedKeyLength) secret = await readSavedKey() ?? ''
            if (signal.aborted) return
            if (!secret) return setStatus('unavailable')
            if (action === 'show') {
                setRevealed(secret)
                setStatus(undefined)
                return
            }
            await navigator.clipboard.writeText(secret)
            if (!signal.aborted) setStatus('copied')
        } catch {
            if (!signal.aborted) setStatus(secret ? 'failed' : 'unavailable')
        }
    }

    function toggleVisible() {
        if (!savedKeyLength) setShowDraft(!showDraft)
        else if (revealed) setRevealed(undefined)
        else void handleKeyAction('show')
    }

    useEffect(() => {
        if (status !== 'copied') return
        const timeout = setTimeout(() => setStatus(undefined), 2_000)
        return () => clearTimeout(timeout)
    }, [status])

    return <div>
        <label htmlFor={id}>{label}</label>
        <div className="api-key-input">
            <input {...props} id={id} type={visible ? 'text' : 'password'}
                   value={savedKeyLength ? revealed ?? mask : value} autoComplete="off" autoCapitalize="none" spellCheck={false}
                   onFocus={event => {
                       if (mask) event.target.select()
                   }}
                   onKeyDown={event => {
                       if (mask && (event.key === 'Backspace' || event.key === 'Delete')) {
                           event.preventDefault()
                           edit('')
                       }
                   }}
                   onChange={event => {
                       // Even a partial selection replaces the whole saved key.
                       const input = event.target.value
                       edit(mask ? input.replaceAll('•', '') : input, (event.nativeEvent as InputEvent).inputType === 'insertFromPaste')
                   }}/>
            <div className="api-key-actions">
                <button type="button" className="icon-button" aria-label="Copy API key"
                        title={status === 'copied' ? 'Copied!' : 'Copy API key'}
                        disabled={actionsDisabled} onClick={() => handleKeyAction('copy')}>
                    {status === 'copied' ? <Check className="ai-success" size={18} aria-hidden/> : <Copy size={17} aria-hidden/>}
                </button>
                <button type="button" className="icon-button" aria-label={action} title={action}
                        aria-controls={id} disabled={actionsDisabled} onClick={toggleVisible}>
                    <Icon size={18} aria-hidden/>
                </button>
            </div>
        </div>
        {status === 'failed' && <p role="alert">Couldn’t copy the key. Check clipboard access and try again.</p>}
        {status === 'unavailable' && <p role="alert">Couldn’t read the saved key. Enter it again.</p>}
    </div>
}

export function RememberKey({checked, onChange, disabled}: {
    checked: boolean
    onChange: (checked: boolean) => void
    disabled: boolean
}) {
    const hint = useId()
    return <div className="remember-key">
        <label>
            <input type="checkbox" checked={checked} disabled={disabled} aria-describedby={hint}
                   onChange={event => onChange(event.target.checked)}/>
            Remember API key on this device
        </label>
        <p id={hint} aria-live="polite" className={checked ? 'key-warning' : undefined}>
            {checked ? <><TriangleAlert size={16} aria-hidden/>Encrypted on this device. Anyone using your Chrome profile can reveal or copy this key.</>
                : 'Session only. Restarting Chrome or reloading the extension clears the key.'}
        </p>
    </div>
}
