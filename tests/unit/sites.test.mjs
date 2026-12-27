import test from 'node:test'
import assert from 'node:assert/strict'
import {checkSite, defaultRules, resolveRules, setPreset, splitDomains} from '../../src/sites/rules.ts'
import {allowedPresets, defaultSites, sitePresets} from '../../src/sites/presets.ts'

const suiteDomains = allowedPresets.flatMap(group => group.domains)

test('turning on reminders alone selects no sites and runs no goal checks', () => {
  assert.equal(defaultRules.enabled, false)
  assert.equal(defaultRules.checkGoals, false)
  assert.equal(defaultRules.blocked, '')
  assert.equal(defaultRules.allowed, '')
  const rules = {...defaultRules, enabled:true}
  for (const host of defaultSites) {
    assert.equal(checkSite(rules, 'https://' + host, 'Videos', [{text:'Read physics'}]), undefined, host)
  }
})

test('site reminders require opt-in and respect hostname boundaries and allowed sites', () => {
  const rules = {...defaultRules, enabled:true, blocked:'tiktok.com', allowed:'work.tiktok.com'}
  const check = (url, prefs=rules) => checkSite(prefs, url, '', [])
  assert.equal(check('https://tiktok.com', {...rules, enabled:false}), undefined)
  assert.equal(check('https://www.tiktok.com/watch'), 'pause')
  assert.equal(check('https://nottiktok.com'), undefined)
  assert.equal(check('https://work.tiktok.com'), undefined)
  assert.equal(check('chrome-extension://test/workspace.html'), undefined)
})

test('one DNS root dot on either side preserves pause, allow and keyword rules', () => {
  for (const suffix of ['', '.']) {
    const rules = {...defaultRules, enabled:true, checkGoals:true,
      blocked:'YouTube.com' + suffix, allowed:'Music.YouTube.com' + suffix}
    const check = host => checkSite(rules, 'https://' + host + '/watch', 'Videos', [{text:'Read physics'}])
    for (const dot of ['', '.']) {
      assert.equal(check('youtube.com' + dot), 'pause')
      assert.equal(check('www.youtube.com' + dot), 'pause')
      assert.equal(check('music.youtube.com' + dot), undefined)
      assert.equal(check('www.music.youtube.com' + dot), undefined)
      assert.equal(check('notmusic.youtube.com' + dot), 'pause')
      assert.equal(check('notyoutube.com' + dot), 'remind')
      assert.equal(check('music.youtube.com.example.org' + dot), 'remind')
      assert.equal(check('physics.example' + dot), undefined)
    }
    assert.equal(check('youtube.com..'), 'remind')
  }
  assert.deepEqual(splitDomains('YouTube.com., example.com.\n.'), ['youtube.com', 'example.com'])
})

test('each preset covers its own sites when selected alone', () => {
  const examples = {
    'Social media': ['reddit.com', 'www.instagram.com', 'x.com', 'bsky.app', 'messenger.com'],
    Streaming: ['www.youtube.com', 'm.youtube.com', 'youtu.be', 'www.twitch.tv', 'netflix.com',
      'disneyplus.com', 'tv.apple.com', 'dailymotion.com', 'pluto.tv'],
    Gaming: ['roblox.com', 'store.steampowered.com', 'poki.com'],
    Entertainment: ['imgur.com', '9gag.com'],
  }
  for (const [name, hosts] of Object.entries(examples)) {
    const preset = sitePresets.find(group => group.name === name)
    assert.ok(preset, name)
    const rules = {...defaultRules, enabled:true, blocked:setPreset([], preset.domains, true)}
    for (const host of hosts) {
      assert.equal(checkSite(rules, 'https://' + host, '', []), 'pause', name + ' ' + host)
    }
  }
})

test('adding all defaults includes every preset domain once and matches only that host and its subdomains', () => {
  const domains = sitePresets.flatMap(group => group.domains)
  assert.equal(new Set(domains).size, domains.length)
  const rules = {...defaultRules, enabled:true, blocked:setPreset([], defaultSites, true)}
  assert.deepEqual(splitDomains(rules.blocked).sort(), domains.sort())
  const check = host => checkSite(rules, 'https://' + host, '', [])
  for (const domain of domains) {
    assert.equal(check(domain), 'pause', domain)
    assert.equal(check('sub.' + domain), 'pause', domain)
    assert.equal(check(domain + '.example.org'), undefined, domain)
  }
  for (const host of ['notreddit.com', 'notyoutube.com', 'notroblox.com', 'notimgur.com', 'apple.com', 'amazon.com']) {
    assert.equal(check(host), undefined, host)
  }
})

test('saved custom and empty lists override defaults, including after editing presets', () => {
  const rules = {...defaultRules, enabled:true, blocked:'', allowed:''}
  const check = host => checkSite(rules, 'https://' + host, '', [])
  const presetHosts = ['reddit.com', 'youtube.com', 'roblox.com', 'imgur.com']
  for (const host of presetHosts) assert.equal(check(host), undefined, host)
  rules.blocked = 'news.example,\nX.com github.com'
  for (const host of presetHosts) assert.equal(check(host), undefined, host)
  assert.equal(check('github.com'), 'pause')
  const social = sitePresets.find(group => group.name === 'Social media')
  const streaming = sitePresets.find(group => group.name === 'Streaming')
  rules.blocked = setPreset(splitDomains(rules.blocked), social.domains, true)
  assert.equal(check('reddit.com'), 'pause')
  assert.equal(check('news.example'), 'pause')
  assert.equal(check('youtube.com'), undefined)
  assert.equal(splitDomains(rules.blocked).filter(site => site === 'x.com').length, 1)
  rules.blocked = setPreset(splitDomains(rules.blocked), streaming.domains, true)
  rules.blocked = setPreset(splitDomains(rules.blocked), social.domains, false)
  assert.equal(check('reddit.com'), undefined)
  assert.equal(check('youtube.com'), 'pause')
  assert.equal(check('news.example'), 'pause')
})

test('removing all presets clears the default list and preserves custom sites', () => {
  for (const custom of ['', 'news.example']) {
    let blocked = setPreset(splitDomains(custom), defaultSites, true)
    assert.equal(setPreset(splitDomains(blocked), defaultSites, false), custom)
    for (const {domains} of sitePresets) {
      blocked = setPreset(splitDomains(blocked), domains, false)
    }
    assert.equal(blocked, custom)
  }
})

test('multiline allowed domains override presets and keyword reminders', () => {
  const rules = {...defaultRules, enabled:true, checkGoals:true, blocked:'youtube.com', allowed:'work.example\nMusic.YouTube.com'}
  const check = host => checkSite(rules, 'https://' + host, 'Videos', [{text:'Read physics'}])
  assert.equal(check('music.youtube.com'), undefined)
  assert.equal(check('www.music.youtube.com'), undefined)
  assert.equal(check('youtube.com'), 'pause')
  assert.equal(check('work.example'), undefined)
})

test('Google Workspace and Microsoft 365 only override pauses and keyword reminders after opt-in', () => {
  assert.equal(suiteDomains.length, new Set(suiteDomains).size)
  const hosts = [
    'mail.google.com', 'docs.google.com', 'drive.google.com', 'meet.google.com', 'calendar.google.com',
    'classroom.google.com', 'sheets.google.com', 'slides.google.com', 'forms.google.com', 'chat.google.com',
    'word.cloud.microsoft', 'excel.cloud.microsoft', 'powerpoint.cloud.microsoft', 'outlook.office.com',
    'teams.microsoft.com', 'tenant.sharepoint.com', 'onedrive.live.com', 'forms.office.com', 'm365.cloud.microsoft',
  ]
  const rules = {...defaultRules, enabled:true, checkGoals:true}
  const optedIn = {...rules, allowed:setPreset([], suiteDomains, true)}
  for (const host of hosts) {
    const check = prefs => checkSite(prefs, 'https://' + host, 'Inbox', [{text:'Read physics'}])
    assert.equal(check(rules), 'remind', host)
    assert.equal(check({...rules, blocked:host}), 'pause', host)
    assert.equal(check(optedIn), undefined, host)
    assert.equal(check({...optedIn, blocked:host}), undefined, host)
  }
})

test('only untouched defaults from their original release are cleared, and users can opt back in', () => {
  const base = {enabled:true, blocked:'docs.google.com, teams.microsoft.com', checkGoals:true}
  const original = 'github.com, docs.google.com, notion.so'
  const full = ['github.com', 'notion.so', ...suiteDomains].join(', ')
  const check = rules => checkSite(rules, 'https://docs.google.com', 'Meeting', [{text:'Lecture'}])
  for (const previous of [{...base, allowed:original}, {...base, allowed:full, allowListVersion:1}]) {
    assert.equal(check(previous), 'pause')
    const upgraded = resolveRules(previous)
    assert.deepEqual(upgraded, {...defaultRules, ...base})
    const restored = {...upgraded, allowed:previous.allowed}
    assert.equal(resolveRules(restored).allowed, previous.allowed)
    assert.equal(check(restored), undefined)
    for (const allowed of ['', 'work.example.com', previous.allowed + ', example.com', allowedPresets[0].domains.join(', ')]) {
      assert.equal(resolveRules({...previous, allowed}).allowed, allowed)
    }
  }
  assert.equal(resolveRules({...base, allowed:original, allowListVersion:1}).allowed, original)
})

test('selected work site exceptions exclude lookalikes, search and unrelated sites', () => {
  const rules = {...defaultRules, enabled:true, checkGoals:true, blocked:'youtube.com', allowed:suiteDomains.join(', ')}
  const check = path => checkSite(rules, 'https://' + path, 'Videos', [{text:'Read physics'}])
  for (const path of [
    'notdocs.google.com', 'docs.google.com.example.org', 'notsharepoint.com', 'tenant.sharepoint.com.example.org',
    'google.com/search?q=videos', 'www.google.com/search?q=videos', 'www.microsoft.com', 'rewards.microsoft.com',
  ]) {
    assert.equal(check(path), 'remind', path)
  }
  assert.equal(check('www.youtube.com/watch'), 'pause')
})

test('goal comparison ignores completed goals and only suggests a reminder', () => {
  const check = title => checkSite({...defaultRules, enabled:true, checkGoals:true},
    'https://example.com', title, [{text:'Read physics'}, {text:'Shopping', completed:true}])
  assert.equal(check('Physics notes'), undefined)
  assert.equal(check('Shopping'), 'remind')
  assert.equal(check(''), undefined)
})
