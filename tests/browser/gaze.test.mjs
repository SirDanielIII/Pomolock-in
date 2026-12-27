import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import test from 'node:test'
import {createCalibration, readPose} from '../../src/camera/pose.ts'
import {createSample} from '../../src/camera/reference.ts'
import {createTracker} from '../../src/camera/tracking.ts'
import {calibrateMainScreen} from './calibrate.mjs'
import {launchExtension} from './extension.mjs'
import {installCameraStream, portrait, usePortrait} from './portrait.mjs'

// Keep the same pixels everywhere except the two eyes. The irises move
// under the lids, which follow partway during vertical looks.
async function prepareEyes(page) {
  await page.evaluate(async data => {
    const blob = new Blob([Uint8Array.from(atob(data), c => c.charCodeAt(0))], {type:'image/png'})
    const image = await createImageBitmap(blob)
    function frame(dx, dy, closed = false) {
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
        if (closed) {
          ctx.fillStyle = '#cc9578'
          ctx.beginPath()
          ctx.ellipse(0, 0, 10, 5, 0, 0, Math.PI*2)
          ctx.fill()
          ctx.strokeStyle = '#573123'
          ctx.lineWidth = 1.4
          ctx.beginPath()
          ctx.moveTo(-8, .3)
          ctx.bezierCurveTo(-3, 4, 5, 4, 8, .3)
          ctx.stroke()
          ctx.restore()
          continue
        }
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
    window.cameraFrames = [
      frame(0, 0), frame(0, 3), frame(-4, 0), frame(4, 0), frame(0, 1), frame(0, 0, true),
      frame(0, -4.5), frame(0, -1), // Upward gaze and a small glance toward the top of the screen.
      frame(2, -1.5), frame(-2, -1.5), // Top left and top right from the user's perspective.
      frame(2, 0), frame(-2, 0), frame(2, 1), frame(-2, 1), // Middle and bottom pairs.
    ]
    image.close()
  }, await readFile(portrait, 'base64'))
}

test('Calibrate alone guides Balanced through the eyes, beeps, finishes and releases the camera', {timeout:200_000}, async t => {
  const {open, restart} = await launchExtension(t, {
    persistent:true,
    args:['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--mute-audio'], timeout:15_000,
  })
  const page = await open('workspace.html')
  await usePortrait(page, true)
  await page.evaluate(() => { window.sidePose = window.cameraFrames[2] })
  await prepareEyes(page)
  await page.evaluate(() => {
    for (const image of [window.sidePose, null]) {
      const canvas = document.createElement('canvas')
      canvas.width = 640
      canvas.height = 480
      const ctx = canvas.getContext('2d')
      ctx.fillRect(0, 0, 640, 480)
      if (image) ctx.drawImage(image, 80, 0, 480, 480)
      window.cameraFrames.push(canvas)
    }
    if (window.speechSynthesis) window.speechSynthesis.getVoices = () => []
    window.tones = 0
    const start = OscillatorNode.prototype.start
    OscillatorNode.prototype.start = function(...args) {
      window.tones++
      return start.apply(this, args)
    }
  })
  const click = name => page.getByRole('button', {name, exact:true}).click()
  await click('Calibrate')
  const dialog = page.getByRole('dialog', {name:'Webcam calibration'})
  const track = await dialog.locator('video').evaluateHandle(el => el.srcObject.getVideoTracks()[0])
  await click('Test sound')
  await page.waitForFunction(() => window.tones === 1)
  await click('Start calibration')
  for (const [prompt, index] of [
    ['Face your main screen',0], ['Eyes closed',5], ['Eyes back to center',0],
    ['Eyes down to the keyboard',1], ['Eyes back to center',0],
    ['Eyes on the top dot',7], ['Eyes back to center',0],
    ['Eyes above the screen',6], ['Eyes back to center',0],
    ['Eyes on the bottom dot',4], ['Eyes back to center',0],
    ['Eyes on the top left dot',8], ['Eyes back to center',0],
    ['Eyes on the top right dot',9], ['Eyes back to center',0],
    ['Eyes on the left dot',10], ['Eyes back to center',0],
    ['Eyes on the right dot',11], ['Eyes back to center',0],
    ['Eyes on the bottom left dot',12], ['Eyes back to center',0],
    ['Eyes on the bottom right dot',13], ['Eyes back to center',0], ['Face the main screen again',0],
    ['Eyes closed again',5], ['Eyes back to center',0], ['Eyes down again',1], ['Eyes back to center',0],
    ['Eyes up',6], ['Eyes back to center',0],
    ['Eyes left',3], ['Eyes back to center',0], ['Eyes right',2], ['Eyes back to center',0],
    ['Turn your head',14], ['Back to center',0], ['Move out of view',15],
  ]) {
    await dialog.getByRole('heading', {name:prompt, exact:true}).waitFor()
    await page.evaluate(i => { window.pose = i }, index)
    if (prompt === 'Face your main screen' || prompt.endsWith(' dot')) {
      const [x, y] = await dialog.locator('.guide-dot').evaluate(dot => {
        const r = dot.getBoundingClientRect()
        return [(r.x + r.width / 2) / innerWidth, (r.y + r.height / 2) / innerHeight]
      })
      const targetX = prompt.includes('left') ? .05 : prompt.includes('right') ? .95 : .5
      const targetY = prompt.includes('top') ? .05 : prompt.includes('bottom') ? .95 : .5
      assert.ok(Math.abs(x - targetX) < .05, prompt + ' at ' + x)
      assert.ok(Math.abs(y - targetY) < .05, prompt + ' at ' + y)
    }
    if (prompt === 'Eyes down to the keyboard') assert.equal(await page.evaluate(() => window.tones), 2)
    if (prompt === 'Face the main screen again') assert.equal(await page.evaluate(() => window.tones), 12)
  }
  await dialog.getByText('Calibration complete', {exact:true}).waitFor()
  await dialog.getByText('9 of 9 screen points captured.', {exact:true}).waitFor()
  const scores = await dialog.locator('li b').allTextContents()
  assert.equal(scores.length, 8)
  for (const score of scores) {
    const [matched, total] = score.split('/').map(Number)
    assert.ok(total >= 4 && matched >= .7 * total, score)
  }
  await page.evaluate(() => { window.pose = 0 })
  await click('Retry Eyes up')
  await dialog.getByRole('heading', {name:'Eyes up', exact:true}).waitFor()
  await page.evaluate(() => { window.pose = 6 })
  await dialog.getByText('Calibration complete', {exact:true}).waitFor()
  const retried = await dialog.locator('li b').allTextContents()
  assert.deepEqual(retried.filter((_, i) => i !== 3), scores.filter((_, i) => i !== 3))
  const [up, count] = retried[3].split('/').map(Number)
  assert.ok(count >= 4 && up >= .7 * count)
  await click('Use calibration')
  const saved = await page.evaluate(async () => (await chrome.storage.local.get('cameraCalibration:portrait'))['cameraCalibration:portrait'])
  assert.ok(saved.eyes.top && saved.eyes.up && saved.eyes.bottom)
  for (const row of ['top', 'middle', 'bottom']) {
    const left = saved.eyes[row + 'Left'], right = saved.eyes[row + 'Right']
    assert.ok(left.left > left.right && right.right > right.left, row)
  }
  await page.getByText('Face and eyes calibrated').waitFor()
  assert.equal(await page.getByText('Try looking away').count(), 0)
  await page.waitForFunction(item => item.readyState === 'ended', track)
  assert.equal(await page.locator('video').count(), 0)
  assert.equal(await page.getByRole('switch', {name:'Camera tracking'}).getAttribute('aria-checked'), 'false')
  await page.reload()
  await page.getByText('Face and eyes calibrated').waitFor()
  await page.getByText('9 of 9 screen points', {exact:true}).waitFor()
  await page.getByRole('button', {name:'Recalibrate', exact:true}).waitFor()
  assert.equal(await page.locator('video').count(), 0)

  const restarted = await restart()
  const workspace = await restarted.open('workspace.html', page => page.addInitScript(() => {
    window.requests = 0
    navigator.mediaDevices.getUserMedia = async () => {
      window.requests++
      throw new Error('Unexpected camera request')
    }
  }))
  const points = workspace.getByText('9 of 9 screen points', {exact:true})
  await points.waitFor()
  await workspace.getByRole('switch', {name:'Camera tracking'}).click()
  await workspace.getByRole('button', {name:'Strict', exact:true}).click()
  await points.waitFor()
  const tip = workspace.getByText(/reading near the edges of your screen/)
  assert.equal(await tip.count(), 0)
  const restored = await workspace.evaluate(async () =>
    (await chrome.storage.local.get('cameraCalibration:portrait'))['cameraCalibration:portrait'])
  assert.deepEqual(restored, saved)
  await workspace.getByRole('button', {name:'Reset calibration'}).click()
  await tip.waitFor()
  assert.equal(await workspace.evaluate(() => window.requests), 0)
})

async function detectEyes(open, shots) {
  const page = await open('detector.html')
  await prepareEyes(page)
  const detector = await page.evaluateHandle(() => window.createDetector())
  const sequence = []
  let time = 0
  try {
    // Send one hold at a time so the full landmark sequence never crosses Playwright in one message.
    for (const [index, length] of shots) {
      const frames = await detector.evaluate((model, {index, length, time}) =>
        Array.from({length}, () => {
          const result = model.detectForVideo(window.cameraFrames[index], time += 200)
          return {result, now:time}
        }), {index, length, time})
      sequence.push({index, frames})
      time = frames.at(-1).now
    }
    return sequence
  } finally {
    await detector.evaluate(model => model.close())
  }
}

test('real Face Landmarker distinguishes vertical and lateral glances with a stationary head', async t => {
  const {open} = await launchExtension(t)
  const sequence = await detectEyes(open, [0, 4, 1, 0, 2, 0, 3, 0, 7, 6, 0].map(index => [index, 16]))
  const calibrate = createCalibration()
  let baseline
  for (const {result, now} of sequence[0].frames) baseline = calibrate(result, now).baseline
  assert.ok(baseline)
  const expected = ['Facing screen', 'Looking down', 'Looking sideways', 'Looking sideways', 'Facing screen',
    'Eyes closed', 'Looking up', 'Facing screen']
  for (const reference of [undefined, baseline]) {
    const track = createTracker()
    const strict = createTracker()
    const relaxed = createTracker()
    for (const {index, frames} of sequence) {
      for (const [i, {result, now}] of frames.entries()) {
        const pose = readPose(result)
        assert.ok(pose && Math.abs(pose.yaw - baseline.yaw) < 4 && Math.abs(pose.pitch - baseline.pitch) < 4)
        assert.ok(Math.abs(pose.x - .5) < .05 && Math.abs(pose.y - .5) < .05)
        assert.equal(relaxed(result, now, {sensitivity:'relaxed', handwritten:false}).status, 'Facing screen')
        const sample = track(result, now, {sensitivity:'balanced', handwritten:false, baseline:reference})
        const sensitive = strict(result, now, {sensitivity:'strict', handwritten:false, baseline:reference})
        if (i < 8) continue
        if (index === 6) {
          assert.ok(pose.up > baseline.up + .1)
          assert.ok(pose.leftIrisY < baseline.leftIrisY - .05 && pose.rightIrisY < baseline.rightIrisY - .05)
        }
        const details = JSON.stringify({index, i, pose, reference})
        if (index === 6 || index === 7 || index === 0) assert.equal(sensitive.status, expected[index], details)
        assert.equal(sample.status, expected[index], details)
      }
    }
  }
})

test('Face Landmarker stays focused at all eight edge dots and alerts beyond the display with and without calibration', async t => {
  const {open} = await launchExtension(t)
  const targets = {top:7, up:6, bottom:4, topLeft:8, topRight:9, middleLeft:10, middleRight:11, bottomLeft:12, bottomRight:13}
  // Fresh 12-second holds at each dot, past the edge and back.
  const checks = [[7,6], [4,1], [8,3], [9,2], [10,3], [11,2], [12,3], [13,2]]
  const [center, closed, down, ...steps] = await detectEyes(open, [
    [0,16], [5,21], [1,21], ...Object.values(targets).map(index => [index,21]),
    [0,16], ...checks.flatMap(([edge, away]) => [[edge,61], [away,61], [edge,61]]),
  ])
  function collect(step, measure) {
    return step.frames.map(({result, now}) => measure(result, now)).at(-1)
  }
  const {baseline} = collect(center, createCalibration())
  assert.ok(baseline)
  const shut = collect(closed, createSample('closed', baseline)).sample
  const glance = collect(down, createSample('down', baseline, shut)).sample
  assert.ok(shut && glance)
  baseline.eyes = {closed:shut, down:glance}
  for (const target of Object.keys(targets)) {
    const {sample, message} = collect(steps.shift(), createSample(target, baseline))
    assert.ok(sample, message)
    baseline.eyes[target] = sample
  }
  const outside = {1:'Looking down', 2:'Looking sideways', 3:'Looking sideways', 6:'Looking up'}
  for (const [sensitivity, reference] of [
    ['balanced', undefined], ['strict', undefined], ['balanced', baseline], ['strict', baseline],
  ]) {
    const track = createTracker()
    for (const {index, frames} of steps) {
      const expected = outside[index] ?? 'Facing screen'
      const focused = expected === 'Facing screen'
      const details = sensitivity + (reference ? ' calibrated' : ' default') + ' frame ' + index
      const readings = frames.map(({result, now}) => track(result, now, {baseline:reference, sensitivity, handwritten:false}))
      assert.equal(readings.filter(r => r.notify).length, focused ? 0 : 1, details)
      for (const reading of readings.slice(8)) {
        assert.equal(reading.status, expected, details)
        if (focused) assert.ok(reading.awaySeconds === 0 && !reading.alert, details)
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
  await calibrateMainScreen(page)
  await look(1, 'Looking down')
  await look(0, 'Facing screen')
  await look(6, 'Looking up')
  await look(7, 'Facing screen')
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
  await page.locator('.camera-reminder').filter({hasText:'Away for 10 seconds.'}).waitFor()
  await look(0, 'Facing screen')
  await page.locator('.camera-reminder').waitFor({state:'detached'})
  await click('Stop session')
})
