import type { TimerEvent } from '../timer/model.ts'

export type Cue = Exclude<TimerEvent, 'start' | 'pause' | 'stop'>

let opening: Promise<void> | undefined

export async function playCue(cue: Cue) {
  if (!chrome.offscreen || (await chrome.storage.local.get('muted')).muted) return
  const contexts = await chrome.runtime.getContexts({
    contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
  })
  if (!contexts.length) {
    opening ??= chrome.offscreen.createDocument({
      url: 'audio.html',
      reasons: [chrome.offscreen.Reason.AUDIO_PLAYBACK],
      justification: 'Play timer and attention alerts when the popup is closed.',
    }).finally(() => { opening = undefined })
  }
  await opening
  await chrome.runtime.sendMessage({target: 'audio', cue})
}
