import type {TimerEvent} from '../timer/model.ts'

export type Cue = Exclude<TimerEvent, 'start' | 'pause' | 'stop'>

let opening: Promise<void> | undefined
let muteGeneration = 0

chrome.storage.local.onChanged.addListener(({muted}) => {
    if (!muted?.newValue) return
    muteGeneration++
    // The offscreen document can't listen to storage and may already be closed.
    void chrome.runtime.sendMessage({target: 'audio', stop: true}).catch(() => {
    })
})

export async function playCue(cue: Cue) {
    const generation = muteGeneration
    if (!chrome.offscreen || (await chrome.storage.local.get('muted')).muted) return
    const contexts = await chrome.runtime.getContexts({
        contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
    })
    if (!contexts.length) {
        opening ??= chrome.offscreen.createDocument({
            url: 'audio.html',
            reasons: [chrome.offscreen.Reason.AUDIO_PLAYBACK],
            justification: 'Play timer and attention alerts when the popup is closed.',
        }).finally(() => {
            opening = undefined
        })
    }
    await opening
    // A mute during startup cancels this cue even if the user already unmuted.
    if (generation !== muteGeneration) return
    await chrome.runtime.sendMessage({target: 'audio', cue})
}
