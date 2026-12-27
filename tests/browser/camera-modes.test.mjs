import assert from 'node:assert/strict'
import test from 'node:test'
import {launchExtension} from './extension.mjs'

test('webcam delays persist across modes and reloads, alert once for a missing face and reset independently', {timeout:40_000}, async t => {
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
  const webcam = page.locator('#webcam')
  const timing = webcam.locator('summary').filter({hasText:'Reminder timing'})
  const away = webcam.getByRole('spinbutton', {name:/Looking away/})
  const missing = webcam.getByRole('spinbutton', {name:/No face detected/})
  const delays = () => Promise.all([away.inputValue(), missing.inputValue()])
  const notes = webcam.getByRole('checkbox', {name:'Handwritten notes'})
  await timing.click()
  assert.deepEqual(await delays(), ['10', '30'])
  await away.fill('1')
  await away.press('Enter')
  await missing.fill('4')
  await missing.blur()
  await button('Relaxed').click()
  assert.deepEqual(await delays(), ['1', '4'])
  await page.reload()
  await webcam.getByRole('button', {name:'Relaxed', pressed:true}).waitFor()
  await timing.click()
  assert.deepEqual(await delays(), ['1', '4'])
  await button('Strict').click()
  await notes.check()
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
  assert.ok(elapsed >= 3800 && elapsed < 6500, 'Expected a 4s missing-face alert, got ' + elapsed + ' ms')

  // Keep the camera running through another full alert interval after dismissal.
  await Promise.all([reminder.waitForEvent('close'), reminder.getByRole('button', {name:'Dismiss'}).click()])
  await page.bringToFront()
  await button('Dismiss reminder').click()
  await page.locator('.camera-status').getByText(/(?:[89]|\d{2,})s away/).waitFor()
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

  await webcam.getByRole('button', {name:'Reset to defaults'}).click()
  assert.deepEqual(await delays(), ['10', '30'])
  await page.reload()
  await webcam.getByRole('button', {name:'Strict', pressed:true}).waitFor()
  assert.equal(await notes.isChecked(), true)
  await timing.click()
  assert.deepEqual(await delays(), ['10', '30'])
  assert.equal((await timer()).timerRunning, true)
})
