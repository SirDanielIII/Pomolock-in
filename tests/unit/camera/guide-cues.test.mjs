import assert from 'node:assert/strict'
import test from 'node:test'
import {createGuideCues} from '../../../src/camera/guide/guideCues.ts'

test('calibration waits for a local English voice and speaks after the beep or if audio is blocked', async t => {
  const {context, tone} = audioOutput(t)
  const voices = [{lang:'en-US', localService:false}, {lang:'fr-CA', localService:true}]
  const spoken = []
  const cancel = t.mock.fn()
  globalThis.speechSynthesis = {getVoices:() => voices, speak:prompt => spoken.push(prompt), cancel}
  globalThis.SpeechSynthesisUtterance = class { constructor(text) { this.text = text } }
  t.after(() => {
    delete globalThis.speechSynthesis
    delete globalThis.SpeechSynthesisUtterance
  })
  const cues = createGuideCues()
  cues.say('Eyes ahead')
  assert.equal(spoken.length, 0)

  const local = {lang:'en-CA', localService:true}
  voices.push(local)
  context.state = 'suspended'
  assert.equal(await cues.beep('Eyes closed'), true)
  assert.equal(spoken.length, 0)
  tone.onended()
  assert.equal(spoken[0].voice, local)

  context.state = 'suspended'
  context.resume = async () => { throw new Error('Audio blocked') }
  assert.equal(await cues.beep('Eyes open'), false)
  assert.equal(cancel.mock.callCount(), 1)
  assert.deepEqual(spoken.map(p => p.text), ['Eyes closed', 'Eyes open'])
  // A late completion for the old prompt must not prevent muting the current one.
  spoken[0].onend()
  cues.close()
  assert.equal(cancel.mock.callCount(), 2)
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
  return {context, tone}
}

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
