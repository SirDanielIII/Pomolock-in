import {useRef, useState} from 'react'
import {Check, Plus, ShieldCheck} from 'lucide-react'
import {allowedPresets, defaultRules, defaultSites, resolveRules, setPreset, sitePresets, splitDomains} from './rules'
import {useLocalValue} from '../shared/useLocalValue'
import './sites.css'

function Presets({groups, sites, onChange}: {
  groups: typeof sitePresets
  sites: string[]
  onChange: (list:string) => void
}) {
  return <div className="guard-presets">
    {groups.map(({name, domains}) => {
      const selected = domains.every(domain => sites.includes(domain))
      const Icon = selected ? Check : Plus
      return <button type="button" key={name} aria-pressed={selected}
        title={`${selected ? 'Remove' : 'Add'} ${name} sites`}
        onClick={() => onChange(setPreset(sites, domains, !selected))}>
        <Icon size={15} aria-hidden/>{name}
      </button>
    })}
  </div>
}

export default function SiteGuard() {
  const rules = resolveRules(useLocalValue('rules', defaultRules))
  const [draft, setDraft] = useState<Partial<typeof rules>>({})
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const editor = useRef<HTMLDetailsElement>(null)
  const {blocked, allowed, checkGoals} = {...rules, ...draft}
  const sites = splitDomains(blocked)
  const selectedCount = defaultSites.filter(domain => sites.includes(domain)).length
  const needsSetup = !rules.blocked && !rules.checkGoals

  function setAllDefaults(include: boolean) {
    setDraft({...draft, blocked:setPreset(sites, defaultSites, include)})
  }

  function closeEditor() {
    setDraft({})
    if (editor.current) editor.current.open = false
  }

  async function save(change: Partial<typeof rules>, close = false) {
    setSaving(true)
    setError('')
    try {
      await chrome.storage.local.set({rules: {...rules, ...change}})
      if (close) closeEditor()
      else if (change.enabled && needsSetup && editor.current) editor.current.open = true
    } catch {
      setError('Could not save site reminders. Please try again.')
    } finally {
      setSaving(false)
    }
  }

  return <section className="panel guard">
    <div className="panel-header">
      <h2 className="panel-heading"><ShieldCheck size={20}/> Site reminders</h2>
      <button className="panel-switch" role="switch" aria-checked={rules.enabled} aria-label="Site reminders"
        disabled={saving} onClick={() => save({enabled: !rules.enabled})}/>
    </div>
    <p>{rules.enabled && needsSetup
      ? 'Choose a preset, enter sites, or enable goal reminders to get started.'
      : 'During focus, the active tab’s URL and title are checked on this device to pause or remind you.'}</p>
    <details ref={editor}>
      <summary>Manage sites</summary>
      <form onSubmit={event => {
        event.preventDefault()
        void save({blocked: blocked.trim(), allowed: allowed.trim(), checkGoals}, true)
      }}>
        <div>
          <div className="guard-list-heading">
            <label htmlFor="pause-sites">Pause on</label>
            <div className="guard-actions">
              {selectedCount < defaultSites.length &&
                <button type="button" onClick={() => setAllDefaults(true)}>Add all defaults</button>}
              {selectedCount > 0 &&
                <button type="button" onClick={() => setAllDefaults(false)}>Remove all defaults</button>}
            </div>
          </div>
          <textarea id="pause-sites" name="blocked" rows={4} value={blocked} spellCheck={false} placeholder="example.com"
            aria-describedby="site-help" onChange={e => setDraft({...draft, blocked: e.target.value})}/>
        </div>
        <Presets groups={sitePresets} sites={sites} onChange={blocked => setDraft({...draft, blocked})}/>
        <label>Always allow
          <textarea name="allowed" rows={4} value={allowed} spellCheck={false} placeholder="work.example.com"
            aria-describedby="site-help" onChange={e => setDraft({...draft, allowed: e.target.value})}/>
        </label>
        <Presets groups={allowedPresets} sites={splitDomains(allowed)} onChange={allowed => setDraft({...draft, allowed})}/>
        <small id="site-help">Separate domains with commas or line breaks. Subdomains match too. Allowed sites take priority.</small>
        <label className="guard-goals">
          <input type="checkbox" name="checkGoals" checked={checkGoals}
            onChange={e => setDraft({...draft, checkGoals: e.target.checked})}/>
          Remind me when a page title and domain share no keywords with open goals.
        </label>
        <div className="guard-actions">
          <button type="button" className="secondary" disabled={saving} onClick={closeEditor}>Cancel</button>
          <button className="primary" disabled={saving}>Save sites</button>
        </div>
      </form>
    </details>
    {error && <div role="alert">{error}</div>}
  </section>
}
