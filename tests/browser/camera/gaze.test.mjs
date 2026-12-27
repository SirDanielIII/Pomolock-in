import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import test from 'node:test'
import {createCalibration} from '../../../src/camera/tracking/pose.ts'
import {createSample} from '../../../src/camera/tracking/reference.ts'
import {createTracker} from '../../../src/camera/tracking/tracker.ts'
import {openCamera, finishEarly, startCalibration} from '../fixtures/camera.mjs'
import {launchExtension} from '../fixtures/extension.mjs'
import {installCameraStream, portrait} from '../fixtures/portrait.mjs'

// Keep the same pixels everywhere except the two eyes. The irises move
// under the lids, which follow partway during vertical looks.
async function prepareEyes(page) {
    await page.evaluate(async data => {
        const blob = new Blob([Uint8Array.from(atob(data), c => c.charCodeAt(0))], {type: 'image/png'})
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
                    ctx.ellipse(0, 0, 10, 5, 0, 0, Math.PI * 2)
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
                for (const {radius, color} of [{radius: 3.8, color: '#543820'}, {radius: 1.9, color: '#20150e'}, {radius: .8, color: '#fff9'}]) {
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

test('eye calibration saves completed steps and releases the camera when finished early', async t => {
    const {page, look} = await openCamera(t)
    await prepareEyes(page)
    await installCameraStream(page)
    const dialog = await startCalibration(page)
    const track = await dialog.locator('video').evaluateHandle(el => el.srcObject.getVideoTracks()[0])
    for (const [prompt, index] of [
        ['Eyes Closed', 5], ['Eyes Back to Center', 0],
        ['Eyes Down to the Keyboard', 1], ['Eyes Back to Center', 0],
    ]) {
        await dialog.getByRole('heading', {name: prompt, exact: true}).waitFor()
        await look(index)
    }
    await finishEarly(dialog)
    await page.getByText('Face and eyes calibrated').waitFor()
    await page.waitForFunction(item => item instanceof MediaStreamTrack && item.readyState === 'ended', track)
    await page.reload()
    await page.getByText('Face and eyes calibrated').waitFor()
    assert.equal(await page.locator('video').count(), 0)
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
                    return {result, now: time}
                }), {index, length, time})
            sequence.push({index, frames})
            time = frames.at(-1).now
        }
        return sequence
    } finally {
        await detector.evaluate(model => model.close())
    }
}

test('Face Landmarker stays focused at all eight edge dots and alerts beyond the display with and without calibration', async t => {
    const {open} = await launchExtension(t)
    const targets = {top: 7, up: 6, bottom: 4, topLeft: 8, topRight: 9, middleLeft: 10, middleRight: 11, bottomLeft: 12, bottomRight: 13}
    // Fresh 12-second holds at each dot, past the edge and back.
    const checks = [[7, 6], [4, 1], [8, 3], [9, 2], [10, 3], [11, 2], [12, 3], [13, 2]]
    const [center, closed, down, ...steps] = await detectEyes(open, [
        [0, 16], [5, 21], [1, 21], ...Object.values(targets).map(index => [index, 21]),
        [0, 16], ...checks.flatMap(([edge, away]) => [[edge, 61], [away, 61], [edge, 61]]),
    ])

    function collect(step, measure) {
        return step.frames.map(({result, now}) => measure(result, now)).at(-1)
    }

    const {baseline} = collect(center, createCalibration())
    assert.ok(baseline)
    const shut = collect(closed, createSample('closed', baseline)).sample
    const glance = collect(down, createSample('down', baseline, shut)).sample
    assert.ok(shut && glance)
    baseline.eyes = {closed: shut, down: glance}
    for (const target of Object.keys(targets)) {
        const {sample, message} = collect(steps.shift(), createSample(target, baseline))
        assert.ok(sample, message)
        baseline.eyes[target] = sample
    }
    const outside = {1: 'Looking down', 2: 'Looking sideways', 3: 'Looking sideways', 6: 'Looking up'}
    for (const [sensitivity, reference] of [
        ['balanced', undefined], ['strict', undefined], ['balanced', baseline], ['strict', baseline],
    ]) {
        const track = createTracker()
        for (const {index, frames} of steps) {
            const expected = outside[index] ?? 'Facing screen'
            const focused = expected === 'Facing screen'
            const details = sensitivity + (reference ? ' calibrated' : ' default') + ' frame ' + index
            const readings = frames.map(({result, now}) => track(result, now, {baseline: reference, sensitivity, handwritten: false}))
            assert.equal(readings.filter(r => r.notify).length, focused ? 0 : 1, details)
            for (const reading of readings.slice(8)) {
                assert.equal(reading.status, expected, details)
                if (focused) assert.ok(reading.awaySeconds === 0 && !reading.alert, details)
            }
        }
    }
})
