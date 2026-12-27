// Create on a button click so Chrome can start audio. Visual prompts still
// work when sound output or an English voice is unavailable.
export function createGuideCues() {
    let audio: AudioContext | undefined
    try {
        if (globalThis.AudioContext) {
            audio = new AudioContext()
            void audio.resume().catch(() => {
            })
        }
    } catch { /* Audio output unavailable. */
    }

    const speech = globalThis.speechSynthesis
    let current: SpeechSynthesisUtterance | undefined
    let tone: OscillatorNode | undefined
    let generation = 0
    let closed = false

    function stopCue() {
        generation++
        if (tone) {
            tone.onended = null
            tone.stop()
            tone = undefined
        }
        if (!current) return
        current = undefined
        speech.cancel()
    }

    function say(text: string) {
        if (closed) return
        stopCue()
        if (!speech || !globalThis.SpeechSynthesisUtterance) return
        // Chrome can populate the voice list after the first prompt. Never
        // leave voice selection to the browser, which may pick a remote voice.
        const voice = speech.getVoices().find(v => v.localService && /^en(-|$)/i.test(v.lang))
        if (!voice) return
        const prompt = new SpeechSynthesisUtterance(text)
        prompt.voice = voice
        prompt.lang = voice.lang
        prompt.onend = prompt.onerror = () => {
            if (current === prompt) current = undefined
        }
        current = prompt
        speech.speak(prompt)
    }

    function play(context: AudioContext, text?: string) {
        const pulse = context.createOscillator()
        const gain = context.createGain()
        const now = context.currentTime
        pulse.frequency.value = 880
        // Two sustained pulses are easier to hear than a very short decaying
        // click, especially when the output device is waking up from silence.
        for (const start of [now, now + .24]) {
            gain.gain.setValueAtTime(0, start)
            gain.gain.linearRampToValueAtTime(.14, start + .01)
            gain.gain.setValueAtTime(.14, start + .12)
            gain.gain.linearRampToValueAtTime(0, start + .17)
        }
        pulse.connect(gain).connect(context.destination)
        pulse.onended = () => {
            if (tone !== pulse) return
            tone = undefined
            if (text) say(text)
        }
        pulse.start(now)
        pulse.stop(now + .42)
        tone = pulse
    }

    // Report whether a beep was scheduled, so the user can test sound before
    // closing their eyes. A local voice can still work if Web Audio is blocked.
    async function beep(text?: string) {
        if (closed) return false
        stopCue()
        const id = generation
        let timeout: ReturnType<typeof setTimeout> | undefined
        try {
            if (audio?.state === 'suspended') {
                await Promise.race([
                    audio.resume(),
                    new Promise(resolve => {
                        timeout = setTimeout(resolve, 750)
                    }),
                ])
            }
            if (id !== generation) return false
            if (audio?.state === 'running') {
                play(audio, text)
                return true
            }
        } catch { /* Keep the walkthrough usable with visual and speech cues. */
        } finally {
            clearTimeout(timeout)
        }
        if (text && id === generation) say(text)
        return false
    }

    function close() {
        if (closed) return
        closed = true
        stopCue()
        void audio?.close().catch(() => {
        })
    }

    return {say, beep, stopCue, close}
}
