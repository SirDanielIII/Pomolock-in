// After npm run build, run node scripts/benchmark-camera.mjs. No webcam access.
import {readFile} from 'node:fs/promises'
import {launchExtension} from '../tests/browser/fixtures/extension.mjs'
import {poses} from '../tests/browser/fixtures/portrait.mjs'

let close
const {open} = await launchExtension({
    after: fn => {
        close = fn
    }
}, {
    args: ['--use-fake-device-for-media-stream'],
})
try {
    const page = await open('detector.html')
    // --close-up stresses re-acquisition on abrupt cuts to the extreme left pose.
    const results = await page.evaluate(async ({data, side}) => {
        const image = new Blob([Uint8Array.from(atob(data), c => c.charCodeAt(0))], {type: 'image/webp'})
        const frames = await Promise.all([0, 1, 2, 3].map(async pose => {
            const canvas = document.createElement('canvas')
            canvas.width = 640
            canvas.height = 480
            const bitmap = await createImageBitmap(image, pose * 224, 0, 224, 224)
            canvas.getContext('2d').drawImage(bitmap, 320 - side / 2, 240 - side / 2, side, side)
            bitmap.close()
            return canvas
        }))
        const detector = await window.createDetector()
        // Isolate the sampler. Score the raw transform against Balanced head limits
        // independently of any smoothing, UI updates or reminder timers.
        function classify(result) {
            const m = result.facialTransformationMatrixes[0]?.data
            if (!m) return -1
            const yaw = Math.atan2(m[8], m[10]) * 180 / Math.PI
            const pitch = Math.atan2(-m[9], Math.hypot(m[8], m[10])) * 180 / Math.PI
            return yaw > 26 ? 2 : yaw < -26 ? 3 : pitch > 21 ? 1 : 0
        }

        const sequence = [0, 1, 0, 2, 0, 3, 0]
        const rates = [5, 'adaptive', 10, 15]
        const results = {}
        for (const rate of rates) results[rate] = {times: [], first: [], confirmed: [], elapsed: 0}
        try {
            // Rotate test order and vary the phase of the cuts within a sample period.
            for (let round = 0; round < rates.length; round++) {
                const cuts = sequence.map((_, i) => i ? i * 1133 + round * 49 : 0)
                const duration = sequence.length * 1133
                for (const rate of rates) {
                    for (let i = 0; i < 8; i++) detector.detectForVideo(frames[0], performance.now())
                    const stats = results[rate]
                    const start = performance.now()
                    let index = 0, previous = 0, fastUntil = 0, hits = 0, first = false
                    while (performance.now() - start < duration) {
                        const now = performance.now()
                        if (now - start >= cuts[index + 1]) {
                            index++
                            hits = 0
                            first = false
                        }
                        const expected = sequence[index]
                        const result = detector.detectForVideo(frames[expected], now)
                        const end = performance.now()
                        stats.times.push(end - now)
                        const pose = classify(result)
                        if (pose !== previous) fastUntil = end + 600
                        previous = pose
                        if (index && hits < 2) {
                            hits = pose === expected ? hits + 1 : 0
                            const latency = end - start - cuts[index]
                            if (!first && hits) {
                                first = true
                                stats.first.push(latency)
                            }
                            if (hits === 2) stats.confirmed.push(latency)
                        }
                        // Mirror watchFace's setTimeout after synchronous inference.
                        const fps = rate === 'adaptive' ? (end < fastUntil ? 10 : 5) : rate
                        const remaining = Math.ceil(duration - (performance.now() - start))
                        await new Promise(resolve => setTimeout(resolve, Math.min(remaining, 1000 / fps)))
                    }
                    stats.elapsed += performance.now() - start
                }
                rates.push(rates.shift())
            }
            return results
        } finally {
            detector.close()
        }
    }, {data: await readFile(poses, {encoding: 'base64'}), side: process.argv.includes('--close-up') ? 480 : 352})

    const sum = xs => xs.reduce((a, b) => a + b, 0)
    const mean = xs => +(sum(xs) / xs.length).toFixed(2)
    const p95 = xs => Math.round(xs.sort((a, b) => a - b)[Math.ceil(xs.length * .95) - 1])
    console.table(Object.fromEntries(Object.entries(results).map(([rate, {times, elapsed, first, confirmed}]) =>
        [rate, {
            samples: times.length, fps: +(times.length * 1000 / elapsed).toFixed(2),
            meanMs: mean(times), p95Ms: p95(times), inferenceMsPerSec: Math.round(sum(times) * 1000 / elapsed),
            firstMs: mean(first), twoMs: mean(confirmed), twoP95Ms: p95(confirmed), confirmed: confirmed.length + '/24',
        }])))
} finally {
    await close()
}
