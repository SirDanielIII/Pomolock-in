import test from 'node:test'
import assert from 'node:assert/strict'
import {allowedPresets, checkSite, defaultRules, resolveRules, setPreset, sitePresets, splitDomains} from '../../src/sites/rules.ts'

test('site reminders require opt-in and respect hostname boundaries and allowed sites', () => {
  const rules = {...defaultRules, enabled:true, allowed:'work.tiktok.com'}
  const check = (url, prefs=rules) => checkSite(prefs, url, '', [])
  assert.equal(check('https://tiktok.com', defaultRules), undefined)
  assert.equal(check('https://www.tiktok.com/watch'), 'pause')
  assert.equal(check('https://nottiktok.com'), undefined)
  assert.equal(check('https://work.tiktok.com'), undefined)
  assert.equal(check('chrome-extension://test/workspace.html'), undefined)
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

test('defaults include every preset domain once and match only that host and its subdomains', () => {
  const domains = sitePresets.flatMap(group => group.domains)
  assert.equal(new Set(domains).size, domains.length)
  assert.deepEqual(splitDomains(defaultRules.blocked).sort(), domains.sort())
  const rules = {...defaultRules, enabled:true}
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
    let blocked = defaultRules.blocked + ' ' + custom
    for (const {domains} of sitePresets) {
      blocked = setPreset(splitDomains(blocked), domains, false)
    }
    assert.equal(blocked, custom)
  }
})

test('multiline allowed domains override presets and keyword reminders', () => {
  const rules = {...defaultRules, enabled:true, checkGoals:true, allowed:'work.example\nMusic.YouTube.com'}
  const check = host => checkSite(rules, 'https://' + host, 'Videos', [{text:'Read physics'}])
  assert.equal(check('music.youtube.com'), undefined)
  assert.equal(check('www.music.youtube.com'), undefined)
  assert.equal(check('youtube.com'), 'pause')
  assert.equal(check('work.example'), undefined)
})

test('default Google Workspace and Microsoft 365 exceptions override pauses and keyword reminders', () => {
  const domains = splitDomains(defaultRules.allowed)
  assert.equal(domains.length, new Set(domains).size)
  for (const group of allowedPresets) {
    for (const host of group.domains) assert.ok(domains.includes(host), host)
  }
  const hosts = [
    'mail.google.com', 'docs.google.com', 'drive.google.com', 'meet.google.com', 'calendar.google.com',
    'classroom.google.com', 'sheets.google.com', 'slides.google.com', 'forms.google.com', 'chat.google.com',
    'word.cloud.microsoft', 'excel.cloud.microsoft', 'powerpoint.cloud.microsoft', 'outlook.office.com',
    'teams.microsoft.com', 'tenant.sharepoint.com', 'onedrive.live.com', 'forms.office.com', 'm365.cloud.microsoft',
  ]
  const rules = {...defaultRules, enabled:true, checkGoals:true}
  for (const host of hosts) {
    const check = prefs => checkSite(prefs, 'https://' + host, 'Inbox', [{text:'Read physics'}])
    assert.equal(check(rules), undefined, host)
    assert.equal(check({...rules, blocked:host}), undefined, host)
    assert.equal(check({...rules, allowed:''}), 'remind', host)
  }
})

test('only the untouched legacy allow list upgrades, and later edits remain effective', () => {
  const previous = {
    enabled:true, blocked:'mail.google.com, teams.microsoft.com', checkGoals:true,
    allowed:'github.com, docs.google.com, notion.so',
  }
  const check = rules => checkSite(rules, 'https://teams.microsoft.com', 'Meeting', [{text:'Lecture'}])
  assert.equal(check(previous), undefined)
  const upgraded = resolveRules(previous)
  assert.equal(upgraded.allowed, defaultRules.allowed)
  assert.equal(upgraded.blocked, previous.blocked)
  assert.equal(check({...upgraded, allowed:previous.allowed}), 'pause')
  for (const allowed of ['', 'work.example.com', previous.allowed + ', example.com']) {
    assert.equal(resolveRules({...previous, allowed}).allowed, allowed)
    assert.equal(check({...previous, allowed}), 'pause')
  }
})

test('default work site exceptions exclude lookalikes, search and unrelated sites', () => {
  const rules = {...defaultRules, enabled:true, checkGoals:true}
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
