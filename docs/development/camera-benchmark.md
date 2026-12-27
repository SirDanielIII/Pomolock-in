# Camera sampling benchmark

[Developer guide](README.md) · [Face tracking and calibration](face-model.md)

Run `npm run build` and then `node scripts/benchmark-camera.mjs` from the project root. The [benchmark](../../scripts/benchmark-camera.mjs) runs for about two minutes in an isolated,
headless Chromium profile. It feeds the bundled MediaPipe detector [rendered portraits](../../tests/browser/fixtures/portrait.mjs) directly. It never opens a webcam.

## What the test measures

Each sampling schedule sees the same seven poses over 7.93 seconds. The face starts centered and returns to center after each turn down, right and left. Four rounds rotate the
schedule order and shift the timing of the cuts, for 24 transitions per schedule. Each run starts with eight unmeasured warm-up frames.

The fixed schedules wait 200, 100 or about 67 ms after each detector call. The adaptive schedule waits 200 ms while steady and 100 ms for 600 ms after the detected pose changes or
the face disappears or returns. The detector and browser timers add to each interval.

**First match** and **two matches** measure the mean time from a cut to the first correct result and to two consecutive correct results. The benchmark checks raw head angles using
the Balanced limits of 26° sideways and 21° down. It excludes app smoothing, eye movement, reminders, camera capture and UI rendering. Detector time per second is the wall time
spent inside synchronous inference calls. CPU use and battery drain require separate measurements.

## Results

Windows x64, AMD Ryzen 9 9950X3D, Playwright 1.66.1, 352 px portrait centered on a 640 × 480 canvas. Timing varies with hardware and system load.

| Schedule | Measured FPS | Mean ms per frame | Detector ms per second | First match (ms) | Two matches (ms) | Two matches p95 (ms) | Confirmed |
|----------|--------------|-------------------|------------------------|------------------|------------------|----------------------|-----------|
| 5 FPS    | 4.66         | 9.00              | 42                     | 178              | 395              | 565                  | 24/24     |
| Adaptive | 6.33         | 9.78              | 62                     | 179              | 304              | 532                  | 24/24     |
| 10 FPS   | 8.19         | 10.04             | 82                     | 114              | 237              | 345                  | 24/24     |
| 15 FPS   | 12.41        | 9.95              | 123                    | 72               | 153              | 249                  | 24/24     |

Adaptive sampling confirmed a change about 90 ms sooner than the 5 FPS schedule, with similar time to the first match. It used an extra 20 ms of detector time per second, about
halfway between the 5 and 10 FPS schedules. The faster bursts only begin after a change is observed. Long steady periods should stay closer to the cost of 5 FPS.

With `--close-up`, the same portrait fills the canvas height. In that stress test MediaPipe sometimes lost the face on the abrupt cut to the 50° left profile. The 5 FPS schedule
confirmed 20 of 24 transitions, adaptive confirmed 22 and both faster schedules confirmed all 24. These synthetic cuts test recovery from sudden motion. A live webcam check is
still needed for natural movements, lighting and eye tracking.

## Eye movement comparison

A separate timing simulation used the [eye test frames](../../tests/browser/camera/gaze.test.mjs), the bundled detector and the Balanced tracker with its 600 ms dwell. Each of five
runs alternated center with down, left, right and up. The pose changed every 1,543 ms, with the first change shifted by 41 ms per run. The simulated clock allowed 10 ms per
detector call. The adaptive schedule sampled at 10 FPS for 600 ms after a paired gaze or blink score changed by at least 0.08 or face visibility changed.

| Schedule | Detector calls | Mean time to correct gaze label | Mean time back to center |
|----------|----------------|---------------------------------|--------------------------|
| 5 FPS    | 335            | 749 ms                          | 319 ms                   |
| Adaptive | 463            | 779 ms                          | 224 ms                   |
| 10 FPS   | 635            | 730 ms                          | 177 ms                   |
| 15 FPS   | 905            | 671 ms                          | 129 ms                   |

All schedules detected 20 of 20 glances and 20 of 20 returns. The adaptive schedule shortened the return to center but took 38% more samples and didn’t improve the first gaze
label. The extension keeps its 5 FPS limit. These results describe clean, abrupt eye movements under a simulated clock. They cannot establish how often reminders will fire on a
noisy webcam.
