import {useEffect, useId, useState} from 'react'
import {Check, Copy, Eye, EyeOff, TriangleAlert} from 'lucide-react'

type Props = {
  label: string
  value: string
  placeholder: string
  savedKeyLength?: number
  maxLength: number
  disabled: boolean
  onChange: (value: string, pasted: boolean) => void
}

export default function ApiKeyInput({label, value, savedKeyLength, onChange, ...props}: Props) {
  const id = useId()
  const [visible, setVisible] = useState(false)
  const [copyStatus, setCopyStatus] = useState<'copying' | 'copied' | 'failed'>()
  const action = visible ? 'Hide API key' : 'Show API key'
  const Icon = visible ? EyeOff : Eye
  // The input contains selectable dots, never the actual stored credential.
  const mask = savedKeyLength ? '•'.repeat(savedKeyLength) : ''
  const showActions = !!value.trim() && !mask

  function edit(next: string, pasted = false) {
    if (!next) setVisible(false)
    setCopyStatus(undefined)
    onChange(next, pasted)
  }

  async function copyKey() {
    setCopyStatus('copying')
    try {
      await navigator.clipboard.writeText(value)
      setCopyStatus('copied')
    } catch {
      setCopyStatus('failed')
    }
  }

  useEffect(() => {
    if (copyStatus !== 'copied') return
    const timeout = setTimeout(() => setCopyStatus(undefined), 2_000)
    return () => clearTimeout(timeout)
  }, [copyStatus])

  return <div>
    <label htmlFor={id}>{label}</label>
    <div className="api-key-input">
      <input {...props} id={id} type={visible && !mask ? 'text' : 'password'}
        value={mask || value} autoComplete="off" autoCapitalize="none" spellCheck={false}
        onFocus={event => { if (mask) event.target.select() }}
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
      {showActions && <div className="api-key-actions">
        <button type="button" className="icon-button" aria-label="Copy API key"
          title={copyStatus === 'copied' ? 'Copied!' : 'Copy API key'}
          disabled={props.disabled || copyStatus === 'copying'} onClick={copyKey}>
          {copyStatus === 'copied' ? <Check size={18} aria-hidden/> : <Copy size={17} aria-hidden/>}
        </button>
        <button type="button" className="icon-button" aria-label={action} title={action}
          aria-controls={id} disabled={props.disabled} onClick={() => setVisible(!visible)}>
          <Icon size={18} aria-hidden/>
        </button>
      </div>}
    </div>
    {copyStatus === 'failed' && <p role="alert">Couldn’t copy the key. Check clipboard access and try again.</p>}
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
      {checked ? <><TriangleAlert size={16} aria-hidden/>Encrypted on this device. Anyone using your Chrome profile can still use this key. Avoid shared devices.</>
        : 'Session only. Restarting Chrome or reloading the extension clears the key.'}
    </p>
  </div>
}
