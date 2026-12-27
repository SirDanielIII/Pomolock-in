import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import test from 'node:test'
import {createTracker} from '../../src/camera/tracking.ts'
import {calibrateMainScreen} from './calibrate.mjs'
import {launchExtension} from './extension.mjs'
import {poses, usePortrait} from './portrait.mjs'

// Four renders of MediaPipe's 3D mesh textured with NASA's public-domain
// astronaut.png (see portrait.mjs). Rotate about the nose to keep it
// centered: front, 35° down, 52° right and 50° left. No webcam needed.
test('bundled detector distinguishes centered head poses and only excuses downward turns for notes', async t => {
  const {open} = await launchExtension(t)
  const page = await open('detector.html')
  const strip = await readFile(poses, 'base64')
  const frames = await page.evaluate(async data => {
    const blob = new Blob([Uint8Array.from(atob(data), c => c.charCodeAt(0))], {type: 'image/webp'})
    const detector = await window.createDetector()
    try {
      let now = 0
      const frames = []
      for (const index of [0, 1, 2, 3, 0]) {
        const image = await createImageBitmap(blob, index * 224, 0, 224, 224)
        // Let the video tracker settle after an abrupt cut between poses.
        let result
        for (let i = 0; i < 6; i++) result = detector.detectForVideo(image, now += 200)
        image.close()
        frames.push({result, now})
      }
      return frames
    } finally {
      detector.close()
    }
  }, strip)

  const track = createTracker()
  const notes = createTracker()
  const expected = ['Facing screen', 'Looking down', 'Looking sideways', 'Looking sideways', 'Facing screen']
  for (const [index, {result, now}] of frames.entries()) {
    const nose = result.faceLandmarks[0]?.[1]
    assert.ok(nose && Math.abs(nose.x - 0.5) < 0.1 && Math.abs(nose.y - 0.5) < 0.1, 'Centered nose in pose ' + index)
    assert.equal(result.facialTransformationMatrixes[0].data.length, 16)
    assert.ok(result.faceBlendshapes[0].categories.some(c => c.categoryName === 'eyeLookDownLeft'))
    assert.equal(track(result, now).status, expected[index])
    assert.equal(notes(result, now, {sensitivity: 'balanced', handwritten: true}).status,
      index === 1 ? 'Taking notes' : expected[index])
  }
})

test('workspace shows live head turns and reminds for sideways looks while allowing notes', async t => {
  const {context, open} = await launchExtension(t, {
    args:['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'], timeout:15_000,
  })
  const page = await open('workspace.html')
  await page.evaluate(() => chrome.storage.local.set({muted:true}))
  await usePortrait(page, true)
  const click = name => page.getByRole('button', {name, exact:true}).click()
  const look = async (index, status) => {
    await page.evaluate(i => { window.pose = i }, index)
    await page.getByText(status, {exact:true}).waitFor()
  }
  await click('Start preview')
  await calibrateMainScreen(page)
  await look(1, 'Looking down')
  await look(3, 'Looking sideways')
  await look(0, 'Facing screen')
  await page.getByRole('switch', {name:'Camera tracking'}).click()
  await click('Start focus')
  await page.locator('.camera-stats').waitFor()
  await page.getByText('Calibrated', {exact:true}).waitFor()
  await look(1, 'Looking down')
  await page.getByText('1s away', {exact:true}).waitFor()
  await page.getByRole('checkbox', {name:'Handwritten notes'}).check()
  await page.getByText('Taking notes', {exact:true}).waitFor()
  // Stay down past the actual alert threshold. No popup or away count is due.
  await page.waitForTimeout(11_000)
  const count = () => page.evaluate(async () => (await chrome.storage.local.get('timer')).timer.stats.away)
  assert.equal(await count(), 0)
  assert.equal(await page.getByText('Taking notes', {exact:true}).count(), 1)
  // Apply the new delay during focus without restarting the camera or session.
  const webcam = page.locator('#webcam')
  await webcam.locator('summary').filter({hasText:'Reminder timing'}).click()
  const away = webcam.getByRole('spinbutton', {name:/Looking away/})
  await away.fill('3')
  await away.blur()
  const popup = context.waitForEvent('page', {timeout:25_000})
  const start = performance.now()
  await look(2, 'Looking sideways')
  const reminder = await popup
  const elapsed = performance.now() - start
  assert.ok(elapsed >= 2800 && elapsed < 9000, 'Expected a 3s sideways-look alert, got ' + elapsed + ' ms')
  await reminder.getByRole('heading', {name:'Still there?'}).waitFor()
  assert.equal(await count(), 1)
  await page.bringToFront()
  await page.locator('.camera-reminder').filter({hasText:'Away for 3 seconds.'}).waitFor()
  await look(0, 'Facing screen')
  await page.locator('.camera-reminder').waitFor({state:'detached'})
  await click('Stop session')
})
