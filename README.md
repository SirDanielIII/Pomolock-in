# Pomolock-in

Pomolock-in is a Pomodoro timer and task planner for Chrome that helps you **lock in on one task at a time**.

Set your own focus and break times, start a session from the toolbar, and check off tasks without leaving your tab. The timer keeps running in the background and lets you know when to take a break and when to get back to work.

Open the workspace to organize your goals or ask AI to break a big project into manageable steps. You can also choose which websites pause your timer and turn on webcam reminders when you look away. Your video stays on your device.

![A focus session in progress with a shared timer, on-device face tracking, five goals and site reminders](docs/screenshots/workspace.png)

[Light mode and goal planning](docs/screenshots/workspace-light.png) · [Site settings](docs/screenshots/sites.png) · [AI settings](docs/screenshots/endpoint.png) · [Privacy policy](docs/privacy.md)

## Get started

You’ll need Chrome 120 or newer. If you already have a release ZIP, unzip it and skip to step 1. To build from source, install Node.js 24 or newer with npm and run these commands from the repository root.

```sh
npm ci
npm run build
```

1. Open `chrome://extensions` and enable **Developer mode**.
2. Select **Load unpacked** and choose `dist/` or the unzipped folder containing `manifest.json`.
3. Pin Pomolock-in to the toolbar. You can start a timer right there or select **Open workspace** to plan your session.

The timer and goals work without an account, a server, or an AI key.

## Your first Pomodoro

<table>
<tr>
<td width="37%" valign="top">
<img src="docs/screenshots/popup.png" alt="The toolbar timer with pause, stop, skip, presets and the first unfinished goal" width="320">
</td>
<td valign="top">

**Pick one task.** Add your goals in the workspace. The first unfinished goal appears in the popup. Click a goal to edit it, or drag it to the top of the list. You can also select its handle and use the up and down arrow keys.

**Find your rhythm.** The default is three rounds of 40 minutes of focus and a 10-minute break. For a shorter session, try the 20 / 5 preset. Choose **Customize** to set your own pace.

**Lock in.** Click **Start focus** and get to work. The timer keeps running even if you close both the popup and the workspace. You can pause, resume, skip, or stop from either view.

**Take a breather.** Every round ends with a break, including the last one. **Session overview** counts completed rounds, webcam reminders, and pauses triggered by distracting sites. Skipped focus rounds don’t count.

</td>
</tr>
</table>

You can enter any positive number of minutes for focus and breaks, including decimals. For a quick test, try 0.5 minutes of focus and 0.25 minutes of rest. Set the number of rounds to a positive whole number. Saving new durations starts a fresh session. Resetting the timer restores the defaults and keeps your goals.

Pomolock-in starts in dark mode. Use the sun or moon to switch themes, or the speaker to mute sounds. Your choices carry over between views. Even when muted, you’ll still see [reminders](docs/screenshots/reminder.png). They share one window and disappear after 30 seconds. Press Escape or select **Dismiss** to close one sooner.

### A little help staying focused

If you tend to lose track of time on another site or wander away from your desk, you can turn on either of these reminders in the workspace. Both are off by default.

Click **Webcam** in the top bar to toggle tracking and jump to the camera controls. It works like the **Tracking** switch in the panel. If you enable tracking before a session, the camera opens when focus starts. You can start or stop a preview independently. The button turns green when either preview or tracking is on and shows a red crossed-out camera when both are off.

Choose your camera and select **Start preview**. For a better fit, click **Calibrate** and look at your screen as you normally would for three seconds. Then try looking down or to the side. You can check the live label without starting a timer or getting a reminder.

- **Balanced** is the default for one screen. It checks head direction, sustained glances and closed eyes. **Strict** also uses one screen and picks up smaller turns and shorter glances.
- **Tune eyes** personalizes Balanced and Strict after calibration. Close your eyes until the beep, then select **Calibrate downward gaze**. Keep your head still and look down with just your eyes for four seconds, until the next beep.
- **Relaxed** ignores eye-only movements and supports up to two extra monitors. In preview, calibrate facing your main screen. Select **Add monitor**, turn toward the other screen and hold still for four seconds. Repeat for a third screen. Pomolock-in learns your head positions without detecting or capturing your displays.
- **Handwritten notes** lets you look down to write. In Balanced and Relaxed, if the camera sees you tilt your head down and then loses sight of your face, you have 15 seconds before the usual away timer starts. Time marked **Taking notes** doesn’t count as facing the screen.

Switching modes keeps your monitor positions in this tab. Only Relaxed uses them. **Clear monitors** removes the extra positions. Changing cameras, recalibrating your main screen or reloading the tab clears your calibration.

Turn on **Tracking** and keep the workspace open during focus. You’ll get one reminder after ten continuous seconds away. In Strict, three continuous seconds with no face in view trigger a reminder, even with handwritten notes on. The video label shows the current estimate. The percentage below it summarizes time facing the screen since tracking started. The camera turns off when you pause, take a break, stop the session or close the workspace.

**Site reminders** pause your focus timer when you visit a site on your pause list. During focus, the extension checks the active tab’s URL and title on your device. It doesn’t save your browsing history. The list starts empty. Turn on reminders to open **Manage sites**, then pick a group or enter individual domains and select **Save sites**. Subdomains count too.

- **Add all defaults** selects all 80 built-in domains. **Remove all defaults** clears those domains and keeps your custom sites.
- **Always allow** also starts empty. Add individual domains or select **Google Workspace** or **Microsoft 365** to skip both pauses and keyword reminders on those sites.
- The optional keyword check gives you a reminder if neither the page title nor the domain shares a keyword with your unfinished goals. The timer keeps running.

### Plan with AI

If a goal feels too big for one Pomodoro, open **Plan with AI** in the workspace. Pick a saved goal or your current draft under **Goal to break down**, then choose **Break down goal**. To get a suggestion based on your whole list, choose **Suggest next step**. Both use your focus time. You can cancel while the model is working or add and skip suggestions as you review them.

The planner shows your current provider. Select **Change provider** beside its name to switch models or update a key. You can also get there from **Settings → AI planning**.

| Provider | Setup |
| --- | --- |
| Gemini API (default) | Enter your own [Gemini key](https://aistudio.google.com/apikey). Pomolock-in automatically uses a lightweight Gemini model. Usage limits and charges may apply. |
| Gemini Nano | Plan on your device if your computer and Chrome support it. Chrome may need to download the model first. |
| OpenAI-compatible | Enter a trusted HTTPS base URL or use HTTP on `localhost` or `127.0.0.1`. Add a key if needed. Select **Load models** or enter a model ID. |
| Offline templates | If a remote model is unavailable, Pomolock-in tries Nano first, then uses built-in templates. |

For a custom endpoint, enter the base URL, such as `http://localhost:11434/v1`. Leave off `/chat/completions`. Choose **Run AI test** and allow access to the host if Chrome asks. The test asks the model to break a sample presentation into at least two distinct tasks. Once it passes, select **Save preference**. Run the test again if you change the URL, model, or key.

**Test web search** is optional. It asks the model to find the latest stable Python release and cite its source. For plain-text citations, Pomolock-in checks the answer against current CPython tags. You can still save your settings if the search fails or you cancel it.

By default, restarting Chrome or reloading the extension clears your API keys. To keep a key across restarts, check **Remember API key on this device** before saving. Gemini and OpenAI-compatible servers have separate settings. You can uncheck the box and save to switch back to session-only storage, or remove the key immediately in **AI planning**.

**Only remember keys on a private device.** Pomolock-in encrypts remembered keys and unlocks them automatically in the same Chrome profile. Anyone using that profile can still use the keys. They never go to Chrome Sync. The [privacy policy](docs/privacy.md) explains where your data goes and how to remove it.

**Removing Gemini Nano.** Chrome manages the model download, so switching providers leaves it in place. Open **Settings → AI planning → Manage Gemini Nano → Open Chrome AI settings** and turn off **On-device AI** if available. [Chrome removes its on-device generative AI models](https://support.google.com/chrome/answer/16961953?hl=en) and prevents new downloads while this setting is off. Other Chrome features that use these models will also be affected. Pomolock-in can still use offline templates.

## Where to find the code

| Directory | Responsibility |
| --- | --- |
| [src/app](src/app) | Popup and workspace entry points, shared header and settings dialog |
| [src/timer](src/timer) | Pure timer transitions, v1 migration, countdown hook and timer controls |
| [src/background](src/background) | Service worker entry, serialized timer commands, alarm recovery, tab checks, reminder windows and audio requests |
| [src/goals](src/goals) | Goal storage, ordering and suggestion review |
| [src/planning](src/planning) | Provider settings, prompts, API clients, citation checks and offline fallback |
| [src/camera](src/camera) | Device selection, preview, local detector, calibration and tracking rules |
| [src/sites](src/sites) | Domain presets, matching rules and editor |
| [src/reminders](src/reminders) | Reminder window and offscreen sound playback |
| [src/shared](src/shared) | Shared styles, storage and theme hooks, workspace navigation |

The HTML files in the repository root are the extension’s entry points. [Vite](vite.config.ts) builds them alongside the service worker and copies the face detector runtime. The [public folder](public) contains the manifest, icons, illustrations, audio, and [face model](docs/face-model.md).

## Development and testing

| Command | Purpose |
| --- | --- |
| `npm run dev` | Rebuild on file changes. Reload the extension to see them. |
| `npm run lint` | Check application code, tests and build configuration. |
| `npm test` | Run [unit tests](tests/unit) for state transitions, migration, provider behavior and tracking rules. |
| `npx playwright install chromium --no-shell` | Install the Chromium browser used by the extension tests. |
| `npm run test:e2e` | Type-check, build and run the [browser suite](tests/browser) in isolated profiles. Stop the build watcher first. |

After rebuilding, select **Reload** on the extension card in `chrome://extensions` and reopen any workspace tabs.

The background timer test takes just over two minutes because it runs a one-minute Pomodoro and a one-minute break with both views closed. The suite also checks browser restarts, decimal durations, reminders, camera shutdown, and canceled AI requests. It uses simulated cameras, intercepted API requests, and test credentials.

The [pose tests](tests/browser/pose.test.mjs) feed the bundled detector front, downward and sideways views of the same face with the nose centered. The [eye tracking tests](tests/browser/gaze.test.mjs) keep the head still and move just the eyes. They check the live label, calibration, handwritten notes and the reminder popup.

Before release, check camera permissions, audio and desktop notifications on real hardware. Confirm the versions in `package.json` and `public/manifest.json` match. After a passing build, [zip the contents of dist](https://developer.chrome.com/docs/webstore/prepare) with `manifest.json` at the archive root. Keep signing keys and local configuration outside the archive.

Publish the [privacy policy](docs/privacy.md) at a public URL and link it in the Chrome Web Store dashboard. Check that the dashboard disclosures match the shipped version. Include the optional URL and title checks in the store listing so people can see how site reminders work before installing.

## Credits

Pomolock-in started at [QHacks 2025](https://devpost.com/software/pomolock-in) as a Chrome extension and a [companion website](https://github.com/RakOnTrack/Pomolock-in_Website). Version 2.0.0 brings them together in one Manifest V3 extension. You can still find both original projects on the [v1.0.0 branch](https://github.com/SirDanielIII/Pomolock-in/tree/v1.0.0).

The screenshots show sample goals and a simulated webcam using the [public-domain NASA portrait from scikit-image](https://scikit-image.org/docs/stable/api/skimage.data.html#skimage.data.astronaut). The portrait and the rotated 3D face renders used in the tests stay out of the extension package.
