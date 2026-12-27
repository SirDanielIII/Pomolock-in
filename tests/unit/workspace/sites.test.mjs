import test from 'node:test'
import assert from 'node:assert/strict'
import {checkSite, defaultRules, resolveRules, setPreset, splitDomains} from '../../../src/sites/rules.ts'
import {allowedPresets, defaultSites} from '../../../src/sites/presets.ts'

const suiteDomains = allowedPresets.flatMap(group => group.domains)

test('site reminders require opt-in and match only selected hosts and subdomains', () => {
    const rules = {...defaultRules, blocked: 'YouTube.com.', allowed: 'work.example\nMusic.YouTube.com'}
    const check = url => checkSite({...rules, enabled: true}, url, '', [])
    assert.equal(checkSite(rules, 'https://youtube.com', '', []), undefined)
    assert.equal(check('https://youtube.com'), 'pause')
    assert.equal(check('https://m.youtube.com./watch'), 'pause')
    assert.equal(check('https://notyoutube.com'), undefined)
    assert.equal(check('https://youtube.com.example.org'), undefined)
    assert.equal(check('https://music.youtube.com'), undefined)
    assert.equal(check('https://www.music.youtube.com.'), undefined)
    assert.equal(check('https://notmusic.youtube.com'), 'pause')
    assert.equal(check('chrome-extension://youtube.com/workspace.html'), undefined)
})

test('editing presets deduplicates sites and preserves custom domains', () => {
    const custom = 'news.example'
    const selected = setPreset([custom, defaultSites[0]], defaultSites, true)
    const sites = splitDomains(selected)
    assert.equal(sites.length, new Set(sites).size)
    assert.ok(sites.includes('youtube.com') && sites.includes('reddit.com'))
    assert.equal(setPreset(sites, defaultSites, false), custom)
})

test('site checks prioritize allowed domains, then blocks, then matching unfinished goals', () => {
    const rules = {...defaultRules, enabled: true, checkGoals: true, blocked: 'docs.google.com'}
    const allowed = {...rules, allowed: setPreset([], suiteDomains, true)}
    const goals = [{id: '1', text: 'Read physics', completed: false}, {id: '2', text: 'Shopping', completed: true}]
    const check = (host, prefs = allowed, title = 'Inbox') => checkSite(prefs, 'https://' + host, title, goals)
    assert.equal(check('docs.google.com', rules), 'pause')
    assert.equal(check('docs.google.com'), undefined)
    assert.equal(check('tenant.sharepoint.com', rules), 'remind')
    assert.equal(check('tenant.sharepoint.com'), undefined)
    assert.equal(check('docs.google.com.example.org'), 'remind')
    assert.equal(check('www.google.com'), 'remind')
    assert.equal(check('example.com', rules, 'Physics notes'), undefined)
    assert.equal(check('example.com', rules, 'Shopping'), 'remind')
    assert.equal(check('example.com', rules, ''), undefined)
})

test('only untouched defaults from their original release are cleared, and users can opt back in', () => {
    const base = {enabled: true, blocked: 'docs.google.com, teams.microsoft.com', checkGoals: true}
    const original = 'github.com, docs.google.com, notion.so'
    const full = ['github.com', 'notion.so', ...suiteDomains].join(', ')
    const check = rules => checkSite(rules, 'https://docs.google.com', 'Meeting', [{id: '1', text: 'Lecture', completed: false}])
    for (const previous of [{...base, allowed: original}, {...base, allowed: full, allowListVersion: 1}]) {
        assert.equal(check(previous), 'pause')
        const upgraded = resolveRules(previous)
        assert.deepEqual(upgraded, {...defaultRules, ...base})
        const restored = {...upgraded, allowed: previous.allowed}
        assert.equal(resolveRules(restored).allowed, previous.allowed)
        assert.equal(check(restored), undefined)
        for (const allowed of ['', 'work.example.com', previous.allowed + ', example.com', allowedPresets[0].domains.join(', ')]) {
            assert.equal(resolveRules({...previous, allowed}).allowed, allowed)
        }
    }
    assert.equal(resolveRules({...base, allowed: original, allowListVersion: 1}).allowed, original)
})
