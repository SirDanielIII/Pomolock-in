import type {Goal} from '../goals/model.ts'
import {allowedPresets} from './presets.ts'

export const defaultRules = {
    enabled: false,
    blocked: '',
    allowed: '',
    allowListVersion: 2,
    checkGoals: false,
}

type SavedRules = Omit<typeof defaultRules, 'allowListVersion'> & { allowListVersion?: number }

// Older releases saved their defaults even when only the switch changed.
// Match the exact list from each release so custom lists and later opt-ins survive.
const previousAllowLists = [
    'github.com, docs.google.com, notion.so',
    ['github.com', 'notion.so', ...allowedPresets.flatMap(group => group.domains)].join(', '),
]

export function resolveRules(saved: SavedRules) {
    const version = saved.allowListVersion ?? 0
    if (version >= defaultRules.allowListVersion) return saved
    const wasDefault = saved.allowed === previousAllowLists[version]
    return {...saved, allowListVersion: defaultRules.allowListVersion, allowed: wasDefault ? defaultRules.allowed : saved.allowed}
}

function withoutRootDot(host: string) {
    return host.endsWith('.') && !host.endsWith('..') ? host.slice(0, -1) : host
}

export function splitDomains(list: string) {
    return list.toLowerCase().split(/[\s,]+/).map(withoutRootDot).filter(Boolean)
}

export function setPreset(current: Iterable<string>, domains: string[], include: boolean) {
    const sites = new Set(current)
    for (const domain of domains) {
        if (include) sites.add(domain)
        else sites.delete(domain)
    }
    return [...sites].join(', ')
}

function matches(host: string, domains: string) {
    return splitDomains(domains).some(name => host === name || host.endsWith('.' + name))
}

export function checkSite(rules: SavedRules, url: string, title: string, goals: Goal[]) {
    if (!rules.enabled || !/^https?:\/\//.test(url)) return
    const host = withoutRootDot(new URL(url).hostname)
    if (matches(host, resolveRules(rules).allowed)) return
    if (matches(host, rules.blocked)) return 'pause'
    if (!rules.checkGoals || !title) return

    // Stop at the first match. Goals with no eligible words should never trigger a nudge.
    const page = (title + ' ' + host).toLowerCase()
    let hasKeywords = false
    for (const goal of goals) {
        if (goal.completed) continue
        const words = goal.text.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu)
        if (!words) continue
        if (words.some(word => page.includes(word))) return
        hasKeywords = true
    }
    if (hasKeywords) return 'remind'
}
