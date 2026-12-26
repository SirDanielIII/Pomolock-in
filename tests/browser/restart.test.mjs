import test from 'node:test'
import assert from 'node:assert/strict'
import {launchExtension} from './extension.mjs'

test('a browser restart restores the deadline and theme, clears AI keys and supports offscreen audio', {timeout:30000}, async t => {
  const browser = await launchExtension(t, {persistent:true, timeout:30_000})
  const popup = await browser.open('index.html')
  await popup.getByRole('button', {name:'Switch to light mode'}).click()
  await popup.locator('html[data-theme=light]').waitFor()
  const deadline = await popup.evaluate(async () => {
    await chrome.storage.session.set({
      geminiKey:'synthetic', geminiRetryAt:Date.now()+60000,
      endpointKey:{baseUrl:'http://localhost:11434/v1',key:'synthetic'},
    })
    await chrome.runtime.sendMessage({action:'start'})
    await chrome.runtime.sendMessage({action:'skip'})
    return (await chrome.storage.local.get('timer')).timer.endsAt
  })
  // Chrome lists an offscreen document before its script starts listening.
  await popup.waitForFunction(async () => {
    const docs = await chrome.runtime.getContexts({contextTypes:['OFFSCREEN_DOCUMENT']})
    return docs.length && await chrome.runtime.sendMessage({target:'audio',cue:'work'}) === true
  }, undefined, {polling:300, timeout:5000})
  const restarted = await browser.restart()
  const next = await restarted.open('index.html')
  await next.getByText('Break',{exact:true}).waitFor({timeout:5000})
  const restored = await next.evaluate(async () => ({
    timer:(await chrome.storage.local.get('timer')).timer,
    alarm:await chrome.alarms.get('phase-end'),
    theme:document.documentElement.dataset.theme,
    credentials:await chrome.storage.session.get(['geminiKey','geminiRetryAt','endpointKey']),
  }))
  assert.equal(restored.theme,'light')
  assert.deepEqual(restored.credentials,{})
  assert.equal(restored.timer.endsAt,deadline)
  assert.equal(restored.timer.timerRunning,true)
  assert.equal(restored.alarm.scheduledTime,deadline)
})
