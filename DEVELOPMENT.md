# Developing Pomolock-in

Pomolock-in is a Manifest V3 Chrome extension built with React, TypeScript and Vite. The [README](README.md) covers setup for users, focus sessions and optional features.

## Build and load the extension

Use Node.js 24 or newer, npm and Chrome 120 or newer. Run these commands from the repository root.

```sh
npm ci
npm run build
```

Open `chrome://extensions`, enable **Developer mode**, choose **Load unpacked** and select `dist/`. Vite recreates this directory, so edit the source files. During development, use
`npm run dev` to rebuild on changes, then reload the extension card and reopen your workspace tabs.

## Where to make changes

| Area                | Start here                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
|---------------------|----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Popup and workspace | [app](src/app) mounts the two views with a shared header and settings dialog. [shared](src/shared) provides the theme, storage subscriptions, base styles and workspace navigation.                                                                                                                                                                                                                                                                                              |
| Countdown           | [timer/model.ts](src/timer/model.ts) defines transitions and migrates v1 settings. [useTimer.ts](src/timer/useTimer.ts) connects each view to the worker. Only the countdown subscribes to clock ticks.                                                                                                                                                                                                                                                                          |
| Background tasks    | [background/index.ts](src/background/index.ts) registers the timer and site guard. [background/timer.ts](src/background/timer.ts) serializes commands, restores alarms and dispatches notifications. [reminders](src/reminders) renders the reminder window and plays offscreen audio.                                                                                                                                                                                           |
| Goals and AI        | [goals](src/goals) manages tasks and reviews suggestions. [suggestGoals.ts](src/planning/suggestGoals.ts) handles generation and [usePlanning.ts](src/planning/usePlanning.ts) manages preferences and cancellation. Provider forms live in [settings](src/planning/settings). The [endpoint client](src/planning/endpoint) handles OpenAI-compatible requests, responses and citations.                                                                                         |
| Webcam              | [Camera.tsx](src/camera/Camera.tsx) contains the controls. [useCameraSource.ts](src/camera/useCameraSource.ts) pairs devices with stored calibrations and [capture.ts](src/camera/capture.ts) manages the stream. The [guide](src/camera/guide) runs calibration. [Tracking](src/camera/tracking) interprets head and eye movements and [tracker.ts](src/camera/tracking/tracker.ts) decides when to send reminders. See [face tracking](docs/face-model.md) for the thresholds. |
| Site reminders      | Edit domain groups in [presets.ts](src/sites/presets.ts), matching and migration in [rules.ts](src/sites/rules.ts), and tab handling in [background/sites.ts](src/background/sites.ts).                                                                                                                                                                                                                                                                                          |

The root HTML files are the entry points for the popup, workspace, detector, reminder and audio document. [Vite](vite.config.ts) builds them alongside the service worker and copies
the MediaPipe runtime. [public](public) supplies the manifest, model, icons, artwork and audio.

### Behavior to preserve

- The service worker owns the timer. A running phase uses an absolute deadline so closing the popup or suspending a tab can’t stop the countdown. Timer preferences sync across
  devices. Live session state stays local.
- Webcam frames stay on the device. The [detector page](detector.html) can load only bundled resources. Preview and calibration never send reminders. Save measurements only after
  the user accepts them.
- The planner sends goals only to the selected provider. Keep host permission prompts and credential checks tied to the configured endpoint. Use synthetic credentials in tests. See
  the [privacy policy](docs/privacy.md) for storage and data flows.

## Run the checks

Install the Playwright browser once. Stop the development watcher before running browser tests so it can’t replace files in `dist/` mid-test.

```sh
npx playwright install chromium --no-shell
npm run lint
npm test
npm run test:e2e
```

- `npm run lint` checks source, scripts, tests and Vite configuration. `npm run typecheck` runs TypeScript alone.
- `npm test` runs the [unit suite](tests/unit) with Node’s test runner. The [camera fixtures](tests/unit/camera/fixtures.mjs) construct deterministic face and eye measurements.
- `npm run test:e2e` type-checks and builds before running the [browser suite](tests/browser) in isolated Chromium profiles. Four test files run at a time to limit contention
  between camera and timing tests. [Browser fixtures](tests/browser/fixtures) contain the harness, simulated camera feeds and intercepted AI responses.

Both suites group tests under `camera/`, `planning/` and `workspace/`. The workspace tests cover the timer, goals, sites and shared extension state. Prefer unit tests for rules and
edge cases. Use browser tests for workflows such as resuming a session, reviewing generated goals and responding to a permission change.

For a narrower run, pass test files directly to Node. Rebuild before testing the extension in Chromium.

```sh
node --test tests/unit/workspace/timer.test.mjs tests/unit/workspace/timer-service.test.mjs
npm run build
node --test tests/browser/camera/reminder-delays.test.mjs tests/browser/camera/pose.test.mjs
```

The [background test](tests/browser/workspace/background.test.mjs) runs a 45-second focus and a 12-second break with both views closed.
The [gaze tests](tests/browser/camera/gaze.test.mjs) use the bundled model with simulated eye movements. Neither live API keys nor a physical webcam are needed. To compare sampling
strategies, follow the [camera benchmark](docs/camera-benchmark.md).

## Release checklist

1. Run the checks above. Verify camera permissions, audio, desktop notifications and the reminder window on real hardware.
2. Check that the versions in [package.json](package.json), the lockfile and [manifest.json](public/manifest.json) agree.
3. [Zip the contents of dist](https://developer.chrome.com/docs/webstore/prepare) with `manifest.json` at the archive root. Keep signing keys, local configuration and test assets
   outside the archive.
4. Publish the [privacy policy](docs/privacy.md) at a public URL and link it in the Chrome Web Store dashboard. Check the disclosures against the shipped build and describe the
   optional URL and title checks in the listing.
