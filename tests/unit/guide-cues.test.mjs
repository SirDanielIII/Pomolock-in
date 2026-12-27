import assert from 'node:assert/strict'
import test from 'node:test'
import {createGuideCues} from '../../src/camera/guideCues.ts'

test('guide speaks only through a local English voice and cancels overlapping prompts', t => {
  const voices = [{lang:'en-US', localService:false}, {lang:'fr-CA', localService:true}]
  const spoken = []
  const cancel = t.mock.fn()
  globalThis.speechSynthesis = {getVoices:() => voices, speak:prompt => spoken.push(prompt), cancel}
  globalThis.SpeechSynthesisUtterance = class {
    constructor(text) { this.text = text }
  }
  t.after(() => {
    delete globalThis.speechSynthesis
    delete globalThis.SpeechSynthesisUtterance
  })
  const cues = createGuideCues()
  cues.say('Eyes ahead')
  assert.equal(spoken.length, 0)

  const local = {lang:'en-CA', localService:true}
  voices.push(local)
  cues.say('Eyes closed')
  assert.equal(spoken[0].voice, local)
  assert.equal(spoken[0].lang, local.lang)
  cues.say('Eyes back to center')
  assert.equal(cancel.mock.callCount(), 1)
  spoken[0].onend()
  cues.close()
  cues.close()
  cues.say('Eyes down')
  assert.equal(cancel.mock.callCount(), 2)
  assert.deepEqual(spoken.map(p => p.text), ['Eyes closed','Eyes back to center'])
})

function audioOutput(t) {
  const tone = {frequency:{}, connect:node => node, start:t.mock.fn(), stop:t.mock.fn()}
  const gain = {setValueAtTime:t.mock.fn(), linearRampToValueAtTime:t.mock.fn()}
  const context = {
    state:'running', currentTime:1, close:t.mock.fn(async () => {}),
    resume:t.mock.fn(async () => { context.state = 'running' }),
    createOscillator:() => tone,
    createGain:() => ({gain, connect:() => {}}),
  }
  globalThis.AudioContext = class { constructor() { return context } }
  t.after(() => { delete globalThis.AudioContext })
  return {context, tone, gain}
}

test('the return beep resumes suspended audio and plays two distinct pulses without speech', async t => {
  const {context, tone, gain} = audioOutput(t)
  const cues = createGuideCues()
  context.state = 'suspended'
  assert.equal(await cues.beep(), true)
  assert.equal(context.state, 'running')
  assert.equal(tone.start.mock.callCount(), 1)
  assert.equal(tone.stop.mock.calls[0].arguments[0], 1.42)
  assert.deepEqual(gain.linearRampToValueAtTime.mock.calls.map(call => call.arguments[0]), [.14,0,.14,0])
  tone.onended()
  cues.close()
  cues.close()
  assert.equal(await cues.beep(), false)
  assert.equal(context.close.mock.callCount(), 1)
})

test('voice follows the beep without talking over it, even when previewed before calibration', async t => {
  const {context, tone} = audioOutput(t)
  const spoken = []
  globalThis.speechSynthesis = {
    getVoices:() => [{lang:'en-US', localService:true}],
    speak:prompt => spoken.push(prompt.text), cancel() {},
  }
  globalThis.SpeechSynthesisUtterance = class { constructor(text) { this.text = text } }
  t.after(() => {
    delete globalThis.speechSynthesis
    delete globalThis.SpeechSynthesisUtterance
  })
  const cues = createGuideCues()
  assert.equal(await cues.beep('Eyes back to center'), true)
  assert.deepEqual(spoken, [])
  tone.onended()
  assert.deepEqual(spoken, ['Eyes back to center'])
  context.state = 'suspended'
  context.resume = async () => { throw new Error('Audio blocked') }
  assert.equal(await cues.beep('Eyes open'), false)
  assert.deepEqual(spoken, ['Eyes back to center', 'Eyes open'])
  cues.close()
})

test('canceling a pending resume or active preview prevents any late cues', async t => {
  const {context, tone} = audioOutput(t)
  const cues = createGuideCues()
  await cues.beep('Preview')
  context.state = 'suspended'
  const pending = cues.beep('Eyes open')
  assert.equal(tone.onended, null)
  cues.close()
  assert.equal(await pending, false)
  assert.equal(tone.start.mock.callCount(), 1)
})
