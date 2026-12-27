import type {Goal} from '../goals/model.ts'

export const sitePresets = [
  {
    name: 'Social media',
    domains: [
      'tiktok.com', 'instagram.com', 'facebook.com', 'reddit.com', 'x.com', 'twitter.com',
      'threads.com', 'threads.net', 'bsky.app', 'snapchat.com', 'pinterest.com', 'tumblr.com',
      'discord.com', 'linkedin.com', 'mastodon.social', 'discord.gg', 'messenger.com',
      'web.whatsapp.com', 'web.telegram.org', 'nextdoor.com', 'bereal.com', 'weibo.com',
      'vk.com', 'douyin.com', 'xiaohongshu.com',
    ],
  },
  {
    name: 'Streaming',
    domains: [
      'youtube.com', 'youtu.be', 'twitch.tv', 'netflix.com', 'disneyplus.com', 'primevideo.com',
      'hulu.com', 'max.com', 'hbomax.com', 'tv.apple.com', 'paramountplus.com', 'peacocktv.com',
      'crave.ca', 'crunchyroll.com', 'kick.com', 'tubitv.com', 'gem.cbc.ca', 'pluto.tv',
      'dailymotion.com', 'vimeo.com', 'rumble.com', 'bilibili.com', 'viki.com', 'mubi.com',
      'britbox.com', 'discoveryplus.com', 'app.plex.tv', 'therokuchannel.roku.com',
    ],
  },
  {
    name: 'Gaming',
    domains: [
      'roblox.com', 'store.steampowered.com', 'steamcommunity.com', 'store.epicgames.com',
      'itch.io', 'poki.com', 'crazygames.com', 'coolmathgames.com', 'miniclip.com',
      'chess.com', 'lichess.org', 'geoguessr.com', 'agar.io', 'slither.io', 'y8.com',
    ],
  },
  {
    name: 'Entertainment',
    domains: [
      'imgur.com', '9gag.com', 'ifunny.co', 'knowyourmeme.com', 'boredpanda.com', 'buzzfeed.com',
      'imdb.com', 'rottentomatoes.com', 'letterboxd.com', 'fandom.com', 'webtoons.com', 'wattpad.com',
    ],
  },
]

export const defaultSites = sitePresets.flatMap(group => group.domains)

// Match the hosts users navigate to, including tenant subdomains. Keep unrelated
// services such as Google Search and Microsoft Rewards subject to normal rules.
export const allowedPresets = [
  {
    name: 'Google Workspace',
    domains: [
      'workspace.google.com', 'accounts.google.com', 'admin.google.com', 'vault.google.com',
      'mail.google.com', 'gmail.com', 'googlemail.com', 'calendar.google.com', 'calendar.app.google',
      'contacts.google.com', 'tasks.google.com', 'meet.google.com', 'chat.google.com',
      'groups.google.com', 'voice.google.com', 'classroom.google.com', 'keep.google.com',
      'drive.google.com', 'drive.usercontent.google.com', 'docs.googleusercontent.com',
      'drive.googleusercontent.com', 'docs.google.com', 'sheets.google.com',
      'slides.google.com', 'forms.google.com', 'forms.gle', 'drawings.google.com', 'sites.google.com',
      'vids.google.com', 'pics.google.com', 'script.google.com', 'appsheet.com', 'cloudsearch.google.com',
      'gemini.google.com', 'notebooklm.google.com', 'notebooklm.google', 'antigravity.google',
      'docs.new', 'sheets.new', 'slides.new', 'forms.new', 'meet.new',
    ],
  },
  {
    name: 'Microsoft 365',
    domains: [
      'microsoft365.com', 'cloud.microsoft', 'office.com', 'office365.com', 'office.microsoft.com',
      'office.live.com', 'officeapps.live.com', 'word.live.com', 'excel.live.com', 'powerpoint.live.com',
      'microsoftonline.com', 'login.microsoft.com', 'login.live.com',
      'account.microsoft.com', 'myaccount.microsoft.com', 'myapps.microsoft.com', 'account.live.com',
      'outlook.com', 'outlook.live.com', 'hotmail.com', 'teams.microsoft.com', 'teams.live.com',
      'onedrive.com', 'onedrive.live.com', 'onedrive.microsoft.com', '1drv.ms', 'sharepoint.com', 'sharepointonline.com',
      'onenote.com', 'onenote.live.com', 'forms.microsoft.com', 'lists.microsoft.com',
      'planner.microsoft.com', 'project.microsoft.com', 'loop.microsoft.com', 'whiteboard.microsoft.com',
      'to-do.live.com', 'to-do.microsoft.com', 'todo.microsoft.com', 'sway.com', 'clipchamp.com',
      'bookings.microsoft.com', 'stream.microsoft.com', 'microsoftstream.com', 'viva.microsoft.com',
      'yammer.com', 'copilot.microsoft.com', 'copilotstudio.microsoft.com',
      'powerapps.com', 'powerautomate.com', 'powerbi.com', 'powerplatform.microsoft.com',
    ],
  },
]

export const defaultRules = {
  enabled: false,
  blocked: '',
  allowed: '',
  allowListVersion: 2,
  checkGoals: false,
}

type SavedRules = Omit<typeof defaultRules, 'allowListVersion'> & {allowListVersion?: number}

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
  return {...saved, allowListVersion:defaultRules.allowListVersion, allowed:wasDefault ? defaultRules.allowed : saved.allowed}
}

function withoutRootDot(host: string) {
  return host.endsWith('.') && !host.endsWith('..') ? host.slice(0, -1) : host
}

export function splitDomains(list: string) {
  return list.toLowerCase().split(/[\s,]+/).map(withoutRootDot).filter(Boolean)
}

export function setPreset(current: string[], domains: string[], include: boolean) {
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

  const keywords = goals.filter(g => !g.completed).flatMap(g =>
    g.text.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? [])
  const page = (title + ' ' + host).toLowerCase()
  if (keywords.length && !keywords.some(word => page.includes(word))) return 'remind'
}
