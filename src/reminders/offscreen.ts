import type {Cue} from '../background/audio.ts'

const clips: Record<Cue, string> = {
    reset: 'STAHP', work: 'exposed2', complete: 'congratulations',
    break: 'congratulations', away: 'exposed1', distracted: 'STAHP',
}
const player = new Audio()
chrome.runtime.onMessage.addListener((message, _sender, respond) => {
    if (message.target !== 'audio') return
    if (message.stop) {
        player.pause()
        player.currentTime = 0
        respond(true)
        return
    }
    player.src = '/audio/' + clips[message.cue as Cue] + '.mp3'
    player.play().then(() => respond(true), () => respond(false))
    return true
})
