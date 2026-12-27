import {useState} from 'react'
import {usePanelHighlight} from '../shared/usePanelHighlight'
import {useTabState} from '../shared/useTabState'
import {Check, Plus, ShieldCheck, ShieldOff} from 'lucide-react'
import {defaultRules, resolveRules, setPreset, splitDomains} from './rules'
import {allowedPresets, defaultSites, sitePresets} from './presets'
import {useLocalValue} from '../shared/storage'
import './sites.css'

function Presets({groups, sites, onChange}: {
    groups: typeof sitePresets
    sites: Set<string>
    onChange: (list: string) => void
}) {
    return <div className="guard-presets">
        {groups.map(({name, domains}) => {
            const selected = domains.every(domain => sites.has(domain))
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
    const saved = resolveRules(useLocalValue('rules', defaultRules))
    const [pending, setPending] = useState<typeof saved>()
    const [error, setError] = useState('')
    const [expanded, setExpanded] = useTabState('manageSites', false)
    const [highlight, showHighlight] = usePanelHighlight()
    const rules = pending ?? saved
    const {blocked, allowed, checkGoals} = rules
    const sites = new Set(splitDomains(blocked))
    const selectedCount = defaultSites.filter(domain => sites.has(domain)).length
    const needsSetup = !sites.size && !checkGoals
    const setAllDefaults = (include: boolean) => save({blocked: setPreset(sites, defaultSites, include)})

    async function save(change: Partial<typeof rules>) {
        const next = {...rules, ...change}
        setPending(next)
        setError('')
        if (change.enabled && needsSetup) setExpanded(true)
        try {
            await chrome.storage.local.set({rules: next})
        } catch {
            setError('Could not save site reminders. Please try again.')
        } finally {
            // An earlier write can finish while the user is still typing.
            setPending(current => current === next ? undefined : current)
        }
    }

    return <section className="panel guard" data-highlight={highlight}>
        <div className="panel-header">
            <h2 className="panel-heading">
                {rules.enabled ? <ShieldCheck size={20}/> : <ShieldOff size={20}/>} Site Reminders
            </h2>
            <button className="panel-switch" role="switch" aria-checked={rules.enabled} aria-label="Site Reminders"
                    onClick={() => {
                        showHighlight()
                        void save({enabled: !rules.enabled})
                    }}/>
        </div>
        <p>{rules.enabled && needsSetup
            ? 'Choose a preset, enter sites, or enable goal reminders to get started.'
            : 'During focus, visiting a listed site closes the tab, pauses the timer, and shows a reminder. URL and title checks stay on this device.'}</p>
        <details open={expanded} onToggle={event => setExpanded(event.currentTarget.open)}>
            <summary>Manage Sites</summary>
            <div className="guard-editor">
                <div>
                    <div className="guard-list-heading">
                        <label htmlFor="blocked-sites">Close Tabs For</label>
                        <div className="guard-actions">
                            {selectedCount < defaultSites.length &&
                                <button type="button" onClick={() => setAllDefaults(true)}>Add all defaults</button>}
                            {selectedCount > 0 &&
                                <button type="button" onClick={() => setAllDefaults(false)}>Remove all defaults</button>}
                        </div>
                    </div>
                    <textarea id="blocked-sites" name="blocked" rows={5} value={blocked} spellCheck={false} placeholder="example.com"
                              aria-describedby="site-help" onChange={e => save({blocked: e.target.value})}/>
                </div>
                <Presets groups={sitePresets} sites={sites} onChange={blocked => save({blocked})}/>
                <label>Always Allow
                    <textarea name="allowed" rows={5} value={allowed} spellCheck={false} placeholder="work.example.com"
                              aria-describedby="site-help" onChange={e => save({allowed: e.target.value})}/>
                </label>
                <Presets groups={allowedPresets} sites={new Set(splitDomains(allowed))} onChange={allowed => save({allowed})}/>
                <small id="site-help">Separate domains with commas or line breaks. Subdomains match too. Allowed sites take priority. Changes save automatically.</small>
                <label className="guard-goals">
                    <input type="checkbox" name="checkGoals" checked={checkGoals}
                           onChange={e => save({checkGoals: e.target.checked})}/>
                    Remind me when a page title and domain share no keywords with open goals.
                </label>
            </div>
        </details>
        {error && <div role="alert">{error}</div>}
    </section>
}
