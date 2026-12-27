# Pomolock-in

Pomolock-in is a Pomodoro timer and task planner for Chrome that helps you **lock in on one task at a time**.

Set your own focus and break times, start a session from the toolbar, and check off tasks without leaving your tab. The timer keeps running in the background and lets you know when to take a break and when to get back to work.

Open the workspace to organize your goals or ask AI to break a big project into manageable steps. You can also choose which sites close automatically during focus and turn on webcam reminders when you look away. Your video stays on your device.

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

Click **Webcam** in the top bar to toggle tracking and jump to the camera controls. It works like the **Tracking** switch in the panel. If you enable tracking before a session, the camera opens when focus starts. The button turns green when either preview or tracking is on and shows a red crossed-out camera when both are off.

**Start preview** shows live face landmarks and a status such as **Facing screen** or **Looking sideways**. Try reading a tab near the corner of your screen. If the preview says you’re looking away, calibration can help the tracker learn where your screen ends. Preview runs independently of the timer and never sends reminders.

You can start without calibrating. In Balanced and Strict, the tracker estimates your resting eye position when you face forward for about a second. That estimate stays in memory while tracking is active. If you’ve saved a calibration for this camera, Pomolock-in uses it automatically.

Choose your camera and click **Calibrate**. Set your laptop lid or webcam to its usual angle. Turn on **Sound cues** and select **Test sound** to check that you can hear the double beep. You’ll also hear the prompts if your device has a local English voice.

Maximize the workspace on the screen with your webcam and select **Start calibration**. Face the center of the screen for three seconds. The guide advances automatically. Whenever a prompt starts with **Eyes**, keep your head still. **Eyes back to center** is your cue to return at the double beep. With sound off, count four seconds.

When you see **Calibration complete**, review how often the tracker recognized each movement. The arrow beside a result repeats just that check. Select **Use calibration** to save the measurements, **Finish early** to review only the completed steps, or **Cancel** to keep your previous calibration. The camera closes unless you already had a preview open. Recalibrate if you move the camera or change the screen angle.

- **Balanced** is the default for one screen. It checks head direction, sustained glances and closed eyes. **Strict** also uses one screen and picks up smaller turns and shorter glances.
- **Balanced** and **Strict** use nine points to learn where your screen ends. A green dot appears at the center, the four corners and the midpoint of each edge, one position at a time. If a side or corner is hard to measure, choose **Retry step** or **Skip step**. The review shows how many points you captured. **Eyes above the screen** means about a hand’s width above the display. **Eyes down to the keyboard** helps distinguish a downward glance from closed eyes.
- **Relaxed** gives you time to glance between screens. A strong eye movement or closed eyes must last four seconds to count. Choose up to three screens when you calibrate, then turn toward each one when prompted. Pomolock-in learns your head positions without detecting or capturing your displays.
- **Handwritten notes** lets you look down to write. If the camera sees you tilt your head down and then loses sight of your face, Balanced and Relaxed can keep showing **Taking notes** for up to 15 seconds. This time counts toward the no-face delay and doesn’t count as facing the screen.

**Use calibration** saves the measurements for that camera in this Chrome profile. Balanced and Strict share the same nine points, even after you restart Chrome. Older calibrations still work. Choose **Recalibrate** to add missing points or adjust to a new camera angle.

**Reset calibration** removes that camera’s measurements and restores the defaults. It keeps your sensitivity and handwritten notes settings. Only Relaxed uses the saved monitor positions. **Clear monitors** removes just those extra positions.

Turn on **Tracking** and keep the workspace open during focus. By default, you’ll get a pop-up after **10 seconds looking away** or **30 seconds without a face in view**. Each delay starts from zero when the camera switches between the two. You’ll get one reminder until you return to the screen. The focus timer keeps running.

Open **Webcam → Reminder timing** to change either delay in seconds. Press Enter or leave the field to save. Your settings apply to all three sensitivity modes and stay in this Chrome profile. **Reset to defaults** restores just these two delays.

The video label shows the current estimate. The percentage below it summarizes time facing the screen since tracking started. The camera turns off when you pause, take a break, stop the session or close the workspace.

**Site reminders** close the active tab, pause the timer and show a pop-up when you visit a listed site during focus. The extension checks the tab’s URL and title on your device without saving your browsing history. The list starts empty. Turn on reminders to open **Manage sites**, then pick a group or enter domains under **Close tabs for**. Changes save automatically. Subdomains count too.

- **Add all defaults** selects all 80 built-in domains. **Remove all defaults** clears those domains and keeps your custom sites.
- **Always allow** also starts empty. Add individual domains or select **Google Workspace** or **Microsoft 365** to keep those tabs open and skip all site reminders for them.
- The optional keyword check gives you a reminder if neither the page title nor the domain shares a keyword with your unfinished goals. The timer keeps running.

### Plan with AI

If a goal feels too big for one Pomodoro, open **Plan with AI** in the workspace. Pick a saved goal or your current draft under **Goal to break down**, then choose **Break down goal**. To get a suggestion based on your whole list, choose **Suggest next step**. Both use your focus time. You can cancel while the model is working or add and skip suggestions as you review them.

The planner shows your current provider. Select **Change provider** beside its name to switch models or update a key. You can also get there from **Settings → AI planning**.

| Provider | Setup |
| --- | --- |
| Gemini API (default) | Enter your own [Gemini key](https://aistudio.google.com/apikey). Pomolock-in waits 1.5 seconds after you stop typing, then sends Google a sample goal to check your key. Usage limits and charges may apply. |
| Gemini Nano | Select Nano to see whether it’s downloaded, downloading, available to download, or unavailable. If needed, choose **Download and test Gemini Nano** to let Chrome start the download. |
| OpenAI-compatible | Enter a trusted HTTP or HTTPS URL and an optional key. Select **Load models**. |

For a custom server, paste the base URL (such as `http://localhost:11434/v1`) or the full `/chat/completions` URL.

- Paste the key on its own or with the Bearer prefix. Editing the URL keeps your draft key. Changing the scheme, host, or port requires confirmation to send that key.
- Prefer HTTPS. For HTTP outside your computer, confirm **Use unencrypted HTTP**. Anyone who can see the traffic could read your key and goals.
- Select **Load models** and grant Chrome access to the host if prompted. A single model is tested automatically. If there are several, pick one to start the check.
- If the list is empty, check the URL and make sure the server has a model available.

The planner automatically checks new models with a sample presentation about solar eclipses. It looks for at least two distinct tasks. Once the check passes, select **Save key** or **Save preference**. A failed check leaves your previous settings in place.

If a request fails and Chrome supports Nano, you can try it for that request or cancel. Your saved provider stays the same. AI suggestions require a working model.

**Test web search** is optional. It asks the model to find the latest stable Python release and cite its source. For plain-text citations, Pomolock-in checks the answer against current CPython tags. You can still save your settings if the search fails or you cancel it.

By default, restarting Chrome or reloading the extension clears your API keys. To keep a key across restarts, check **Remember API key on this device** before saving. Gemini and OpenAI-compatible servers have separate settings. You can uncheck the box and save to switch back to session-only storage, or remove the key immediately in **AI planning**.

**Only remember keys on a private device.** Pomolock-in encrypts remembered keys and unlocks them automatically in the same Chrome profile. Anyone using that profile can still make requests with the saved key. Keys never go to Chrome Sync. In **AI planning**, you can reveal or copy a new key before saving. Once saved, select the dots to replace it or use the remove button to delete it. The [privacy policy](docs/privacy.md) explains where your data goes and how to remove it.

**Removing Gemini Nano.** Chrome manages the model download, so switching providers leaves it in place. Open **Settings → AI planning → Gemini Nano → Manage Gemini Nano → Open Chrome AI settings** and turn off **On-device AI** if available. [Chrome removes its on-device generative AI models](https://support.google.com/chrome/answer/16961953?hl=en) and prevents new downloads while this setting is off. Other Chrome features that use these models will also be affected.

## Where to find the code

| Directory | Responsibility |
| --- | --- |
| [src/app](src/app) | Popup and workspace entry points, shared header and settings dialog |
| [src/timer](src/timer) | Pure timer transitions, v1 migration, countdown hook and timer controls |
| [src/background](src/background) | Service worker entry, serialized timer commands, alarm recovery, tab checks, reminder windows and audio requests |
| [src/goals](src/goals) | Goal storage, ordering and suggestion review |
| [src/planning](src/planning) | Provider settings, prompts, API clients, citation checks and on-device planning |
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
