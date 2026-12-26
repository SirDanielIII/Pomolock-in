import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import test from 'node:test'
import {createCalibration, readPose} from '../../src/camera/pose.ts'
import {createTracker} from '../../src/camera/tracking.ts'
import {launchExtension} from './extension.mjs'
import {installCameraStream, portrait} from './portrait.mjs'

// Keep the same pixels everywhere except the two eyes. The irises move
// under the lids, which follow partway during downward looks.
async function prepareEyes(page) {
  await page.evaluate(async data => {
    const blob = new Blob([Uint8Array.from(atob(data), c => c.charCodeAt(0))], {type:'image/png'})
    const image = await createImageBitmap(blob)
    function frame(dx, dy) {
      const canvas = document.createElement('canvas')
      canvas.width = 640
      canvas.height = 480
      const ctx = canvas.getContext('2d')
      ctx.setTransform(3, 0, 0, 3, 320 - 225 * 3, 240 - 130 * 3)
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(image, 0, 0)
      for (const [x, y, tilt] of [[203, 101, .13], [247, 103, -.03]]) {
        ctx.save()
        ctx.translate(x, y)
        ctx.rotate(tilt)
        const opening = new Path2D()
        opening.moveTo(-8, .55)
        opening.bezierCurveTo(-5, -4.5 + dy, 4, -4 + dy, 8, .9)
        opening.bezierCurveTo(4, 4.3 + .6 * dy, -4, 4.3 + .6 * dy, -8, .55)
        const white = ctx.createRadialGradient(0, .5, 1, 0, .5, 8)
        white.addColorStop(0, '#ede4db')
        white.addColorStop(1, '#a28270')
        ctx.fillStyle = white
        ctx.fill(opening)
        ctx.strokeStyle = '#553526'
        ctx.lineWidth = .9
        ctx.stroke(opening)
        ctx.clip(opening)
        ctx.translate(dx, dy)
        for (const [radius, color] of [[3.8, '#543820'], [1.9, '#20150e'], [.8, '#fff9']]) {
          ctx.beginPath()
          ctx.fillStyle = color
          ctx.arc(radius < 1 ? -.9 : 0, radius < 1 ? -.8 : 0, radius, 0, 2 * Math.PI)
          ctx.fill()
        }
        ctx.restore()
      }
      return canvas
    }
    window.cameraFrames = [frame(0, 0), frame(0, 3), frame(-4, 0), frame(4, 0), frame(0, 1)]
    image.close()
  }, await readFile(portrait, 'base64'))
}

test('real Face Landmarker detects eye-only down and both lateral looks with a stationary head', async t => {
  const {open} = await launchExtension(t)
  const page = await open('detector.html')
  await prepareEyes(page)
  const sequence = await page.evaluate(async () => {
    const detector = await window.createDetector()
    try {
      let now = 0
      return [0, 4, 1, 0, 2, 0, 3, 0].map(index => {
        const frames = Array.from({length:16}, () => {
          const result = detector.detectForVideo(window.cameraFrames[index], now += 200)
          return {result, now}
        })
        return {index, frames}
      })
    } finally {
      detector.close()
    }
  })
  const calibrate = createCalibration()
  let baseline
  for (const {result, now} of sequence[0].frames) baseline = calibrate(result, now).baseline
  assert.ok(baseline)
  const expected = ['Facing screen', 'Looking down', 'Looking sideways', 'Looking sideways', 'Facing screen']
  for (const reference of [undefined, baseline]) {
    const track = createTracker()
    const relaxed = createTracker()
    for (const {index, frames} of sequence) {
      for (const [i, {result, now}] of frames.entries()) {
        const pose = readPose(result)
        assert.ok(pose && Math.abs(pose.yaw - baseline.yaw) < 4 && Math.abs(pose.pitch - baseline.pitch) < 4)
        assert.ok(Math.abs(pose.x - .5) < .05 && Math.abs(pose.y - .5) < .05)
        assert.equal(relaxed(result, now, {sensitivity:'relaxed', handwritten:false}).status, 'Facing screen')
        const sample = track(result, now, {sensitivity:'balanced', handwritten:false, baseline:reference})
        if (i >= 8) assert.equal(sample.status, expected[index], JSON.stringify({index, i, pose, reference}))
      }
    }
  }
})

test('eye-only gaze drives live labels, handwritten notes and one reminder in the workspace', async t => {
  const {context, open} = await launchExtension(t, {
    args:['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'], timeout:15_000,
  })
  const page = await open('workspace.html')
  await page.evaluate(() => chrome.storage.local.set({muted:true}))
  await prepareEyes(page)
  await installCameraStream(page)
  const click = name => page.getByRole('button', {name, exact:true}).click()
  const look = async (index, status) => {
    await page.evaluate(i => { window.pose = i }, index)
    await page.getByText(status, {exact:true}).waitFor()
  }
  await click('Start preview')
  await click('Calibrate')
  await page.getByText('Calibrated', {exact:true}).waitFor()
  await look(1, 'Looking down')
  await look(0, 'Facing screen')
  await look(2, 'Looking sideways')
  await look(0, 'Facing screen')
  await look(3, 'Looking sideways')
  await look(0, 'Facing screen')
  await page.getByRole('switch', {name:'Camera tracking'}).click()
  await click('Start focus')
  await page.locator('.camera-stats').waitFor()
  await page.getByRole('checkbox', {name:'Handwritten notes'}).check()
  await look(1, 'Taking notes')
  await page.getByRole('checkbox', {name:'Handwritten notes'}).uncheck()
  await look(1, 'Looking down')
  const reminder = await context.waitForEvent('page', {timeout:20_000})
  await reminder.getByRole('heading', {name:'Still there?'}).waitFor()
  assert.equal(await page.evaluate(async () => (await chrome.storage.local.get('timer')).timer.stats.away), 1)
  await page.bringToFront()
  await look(0, 'Facing screen')
  await page.locator('.camera-reminder').waitFor({state:'detached'})
  await click('Stop session')
})
