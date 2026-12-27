import {useId} from 'react'
import {TriangleAlert} from 'lucide-react'

export default function RememberKey({checked, onChange, disabled}: {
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
