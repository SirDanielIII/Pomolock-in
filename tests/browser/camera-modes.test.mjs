import assert from 'node:assert/strict'
import test from 'node:test'
import {launchExtension} from './extension.mjs'

test('Strict alerts once for a missing face even with handwritten notes on', {timeout:40_000}, async t => {
  // Chromium's synthetic video contains no face. Run the bundled detector on it.
  const {context, open} = await launchExtension(t, {
    args:['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
    timeout:15_000,
  })
  const page = await open('workspace.html')
  await page.evaluate(() => chrome.storage.local.set({muted:true}))
  const button = name => page.getByRole('button', {name, exact:true})
  const tracking = button('Webcam tracking')
  const timer = () => page.evaluate(async () => (await chrome.storage.local.get('timer')).timer)
  await page.getByRole('group', {name:'Sensitivity'}).getByRole('button', {name:'Strict'}).click()
  await page.getByRole('checkbox', {name:'Handwritten notes'}).check()
  await tracking.click()

  // Measure from the detector's first result to exclude camera and model startup.
  // Use the page clock so Playwright scheduling cannot skew the two timestamps.
  await page.evaluate(() => {
    const panel = document.querySelector('#webcam')
    const observer = new MutationObserver(() => {
      if (panel.querySelector('.camera-status [role=status]')?.textContent !== 'No face detected') return
      window.missingSince ??= performance.now()
      if (panel.querySelector('.camera-reminder')) {
        window.alertDelay = performance.now() - window.missingSince
        observer.disconnect()
      }
    })
    observer.observe(panel, {childList:true, subtree:true, characterData:true})
  })
  const popup = context.waitForEvent('page', {timeout:25_000})
  await button('Start focus').click()
  await page.locator('.camera-status').getByText('No face detected', {exact:true}).waitFor()
  const track = await page.locator('video').evaluateHandle(v => v.srcObject.getVideoTracks()[0])
  assert.equal(await track.evaluate(item => item.readyState), 'live')
  const reminder = await popup
  await reminder.waitForURL('**/reminder.html')
  await reminder.getByRole('heading', {name:'No face detected', exact:true}).waitFor()
  await page.locator('.camera-reminder').filter({hasText:'No face detected'}).waitFor()
  const elapsed = await page.evaluate(() => window.alertDelay)
  assert.ok(elapsed >= 2800 && elapsed < 5500, 'Expected a 3s missing-face alert, got ' + elapsed + ' ms')

  // Keep the camera running through another full alert interval after dismissal.
  await Promise.all([reminder.waitForEvent('close'), reminder.getByRole('button', {name:'Dismiss'}).click()])
  await page.bringToFront()
  await button('Dismiss reminder').click()
  await page.locator('.camera-status').getByText(/(?:[6-9]|\d{2,})s away/).waitFor()
  assert.equal((await timer()).stats.away, 1)
  assert.equal(await page.locator('.camera-reminder').count(), 0)
  assert.equal(context.pages().filter(p => p.url().endsWith('/reminder.html')).length, 0)

  await tracking.click()
  await page.locator('video').waitFor({state:'detached'})
  await page.locator('iframe[src$="detector.html"]').waitFor({state:'detached'})
  await page.waitForFunction(item => item.readyState === 'ended', track)
  await track.dispose()
  assert.equal(await tracking.getAttribute('aria-pressed'), 'false')
  assert.equal((await timer()).timerRunning, true)
})
