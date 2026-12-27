# Pomolock-in

Pomolock-in is a Pomodoro timer and task planner for Chrome that helps you **lock in on one task at a time**.

Set your own focus and break times, start a session from the toolbar, and check off tasks without leaving your tab. The timer keeps running in the background and lets you know when
to take a break and when to get back to work.

Open the workspace to organize your goals or ask AI to break a big project into manageable steps. You can also choose which sites close automatically during focus and turn on
webcam reminders when you look away. Your video stays on your device.

![A focus session in progress with a shared timer, on-device face tracking, five goals and site reminders](docs/screenshots/workspace.png)

[Light mode and goal planning](docs/screenshots/workspace-light.png) · [Site settings](docs/screenshots/sites.png) · [AI settings](docs/screenshots/endpoint.png) · [Privacy policy](docs/privacy.md)

## Get Started

You’ll need Chrome 120 or newer. Unzip your copy of the extension or follow the [build instructions](DEVELOPMENT.md#build-and-load-the-extension) to create one from source.

1. Open `chrome://extensions` and enable **Developer mode**.
2. Select **Load unpacked** and choose the folder containing `manifest.json`.
3. Pin Pomolock-in to the toolbar. Start a timer there or choose **Open Workspace** to plan your session.

The timer and goals work without an account, a server, or an AI key.

## Your First Pomodoro

<table>
<tr>
<td>
<img src="docs/screenshots/popup.png" alt="The toolbar timer with pause, stop, skip, presets and a goal">
</td>
<td>

**Pick one task.** Add your goals in the workspace. The popup shows up to five unfinished goals at a time, oldest first. Scroll the list to see the rest or check off a goal to
remove it from the popup. In the workspace, click a goal to edit it, drag it to reorder it, or select its handle and use the up and down arrow keys. Reordering the workspace keeps
the popup in creation order.

**Find your rhythm.** The default is three rounds of 40 minutes of focus and a 10-minute break. For a shorter session, try the 20 / 5 preset. Choose **Customize** to set your own
pace.

**Lock in.** Click **Start focus** and get to work. The timer keeps running even if you close both the popup and the workspace. You can pause, resume, skip, or stop from either
view.

**Take a breather.** Every round ends with a break, including the last one. **Session Overview** counts completed rounds, webcam reminders, and pauses triggered by distracting
sites. Skipped focus rounds don’t count.

</td>
</tr>
</table>

You can enter any positive number of minutes for focus and breaks, including decimals. For a quick test, try 0.5 minutes of focus and 0.25 minutes of rest. Set the number of rounds
to a positive whole number. Saving new durations starts a fresh session. Resetting the timer restores the defaults and keeps your goals.

Pomolock-in starts in dark mode. Use the sun or moon to switch themes, or the speaker to mute sounds. Your choices carry over between views. Even when muted, you’ll still
see [reminders](docs/screenshots/reminder.png). They share one window and disappear after 30 seconds. Press Escape or select **Dismiss** to close one sooner.

## Staying Focused

Webcam tracking and site reminders are both optional and start turned off. You can use either one on its own.

### Webcam Reminders

Choose a camera in the workspace and select **Start preview** to check your position. The preview stays open through pauses, breaks and the end of a session until you select **Stop
preview**. Refreshing the same workspace tab restores open panels, goal drafts and your preview choice. If you refresh during calibration, the guide reopens at the start. You can
start a session without calibrating.

Use **Webcam** in the top bar or **Tracking** in the panel to enable reminders during focus. Keep the workspace open. **Stop preview** hides the video while tracking continues. To
release the camera, turn off tracking and stop the preview, or close the workspace.

Until you choose a preview setting, tracking shows video during focus. Pausing or reaching an automatic break releases the camera. Skipping to a break or stopping the timer keeps a
visible feed open with reminders off.

By default, you’ll get a pop-up after **10 seconds looking away** or **30 seconds without a face in view**. Each delay starts from zero when the camera switches between the two.
You’ll get one reminder until you return to the screen. The focus timer keeps running.

Open **Settings → Reminders** in the workspace or popup to change either delay in seconds. Press Enter or leave the field to save. Your settings apply to all three sensitivity
modes and stay in this Chrome profile. **Reset to defaults** restores just these two delays.

| Sensitivity        | Best for                                                                                                     |
|--------------------|--------------------------------------------------------------------------------------------------------------|
| Balanced (default) | Working on one screen. Checks head direction, sustained glances and closed eyes.                             |
| Strict             | Working on one screen with less tolerance for small turns and short glances.                                 |
| Relaxed            | Switching between up to three monitors. Strong eye movements or closed eyes must last four seconds to count. |

Turn on **Handwritten Notes** to look down while writing. The percentage below the preview shows how much time you’ve spent facing the screen. Writing time doesn’t count toward
that percentage. If the camera loses sight of you while you’re writing, the no-face timer still starts.

<details>
<summary>Calibrate for Your Camera and Screen Layout</summary>

Balanced and Strict estimate your resting eye position automatically. If reading a tab near a corner registers as looking away, try the guided setup.

1. Sit where you normally work. Maximize the workspace on the screen with your webcam. Select **Calibrate** and, if you like, **Test sound**.
2. In Balanced or Strict, follow the green dot across the center, corners and edges of the window. When a prompt starts with **Eyes**, keep your head still. In Relaxed, choose how
   many screens you use and turn toward each one when prompted.
3. Review the results and retry any checks you want to repeat. **Finish early** lets you review a partial calibration. Choose **Use calibration** to save it or **Cancel** to keep
   your previous settings.

Your calibration stays in this Chrome profile for the selected camera. Use **Recalibrate** after moving the camera or changing your laptop’s angle. In Relaxed, **Forget extra
screens** removes the extra screen positions and keeps your main screen calibrated. **Reset calibration** removes all saved calibration for the selected camera.

</details>

### Site Reminders

**Site Reminders** close the active tab, pause the timer and show a pop-up when you visit a listed site during focus. The extension checks the tab’s URL and title on your device
without saving your browsing history. The list starts empty. Turn on reminders to open **Manage Sites**, then pick a group or enter domains under **Close Tabs For**. Changes save
automatically. Subdomains count too.

- **Add all defaults** selects all 80 built-in domains. **Remove all defaults** clears those domains and keeps your custom sites.
- **Always Allow** also starts empty. Add individual domains or select **Google Workspace** or **Microsoft 365** to keep those tabs open and skip all site reminders for them.
- The optional keyword check gives you a reminder if neither the page title nor the domain shares a keyword with your unfinished goals. The timer keeps running.

## Plan with AI

If a goal feels too big for one Pomodoro, open **Plan with AI** in the workspace. Pick an unfinished goal or your current **[Draft]** under **Goal to Break Down**, then choose
**Break down goal**. To get a suggestion based on your whole list, choose **Suggest next step**. Both use your focus time. You can cancel while the model is working or add and skip
suggestions as you review them.

The planner shows your current provider. Select **Change provider** beside its name to switch models or update a key. You can also get there from **Settings → AI Planning**.

| Provider             | Setup                                                                                                                                                                                                               |
|----------------------|---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Gemini API (default) | Enter your own [Gemini key](https://aistudio.google.com/apikey). Pomolock-in sends Google a sample goal immediately after you paste a key or 1.5 seconds after you stop typing. Usage limits and charges may apply. |
| Gemini Nano          | Select Nano to see whether it’s downloaded, downloading, available to download, or unavailable. If needed, choose **Download and test Gemini Nano** to let Chrome start the download.                               |
| OpenAI-Compatible    | Enter a trusted HTTP or HTTPS URL and an optional key. Select **Load models**.                                                                                                                                      |

The planner asks new models for two short tasks to prepare a presentation about solar eclipses. Once the check passes, select **Save key** or **Save preference**. A failed check
leaves your previous settings in place.

If a request fails and Chrome supports Nano, you can try it for that request or cancel. Your saved provider stays the same. AI suggestions require a working model.

**Test web search** is optional. It asks the model to find the latest stable Python release and cite its source. For models that give plain links to python.org or the official
CPython repository on GitHub, Pomolock-in checks the version against current CPython tags. A failed or canceled search won’t prevent you from saving your settings.

<details>
<summary>Connect a Custom Server</summary>

For a custom server, paste the base URL (such as `http://localhost:11434/v1`) or the full `/chat/completions` URL.

- Paste the key on its own or with the Bearer prefix. Editing the URL keeps your draft key. Changing the scheme, host, or port requires confirmation to send that key.
- Prefer HTTPS. For HTTP outside your computer, confirm **Use unencrypted HTTP**. Anyone who can see the traffic could read your key and goals.
- Select **Load models** and grant Chrome access to the host if prompted. A single model is tested automatically. If there are several, pick one to start the check.
- If the list is empty, check the URL and make sure the server has a model available.

</details>

### Keys and Local Models

By default, restarting Chrome or reloading the extension clears your API keys. To keep a key across restarts, check **Remember API key on this device** before saving. Gemini and
OpenAI-compatible servers have separate settings. You can uncheck the box and save to switch back to session-only storage, or remove the key immediately in **AI Planning**.

**Only remember keys on a private device.** Pomolock-in encrypts remembered keys and unlocks them automatically in the same Chrome profile. Anyone using that profile can reveal or
copy a saved key in **AI Planning**. Keys never go to Chrome Sync. Use **Show API key** to view the key or **Copy API key** to copy it without revealing it. Select the dots to
replace a saved key or use the remove button to delete it. The [privacy policy](docs/privacy.md) explains where your data goes and how to remove it.

**Removing Gemini Nano.** Chrome manages the model download, so switching providers leaves it in place. Open **Settings → AI Planning → Gemini Nano → Manage Gemini Nano → Open
Chrome AI settings** and turn off **On-device AI** if available. [Chrome removes its on-device generative AI models](https://support.google.com/chrome/answer/16961953?hl=en) and
prevents new downloads while this setting is off. Other Chrome features that use these models will also be affected.

## Contributing

See [DEVELOPMENT.md](DEVELOPMENT.md) for the project layout, build steps, tests and release checklist.

## Credits

Pomolock-in started at [QHacks 2025](https://devpost.com/software/pomolock-in) as a Chrome extension and a [companion website](https://github.com/RakOnTrack/Pomolock-in_Website).
Version 2.0.0 brings them together in one Manifest V3 extension. You can still find both original projects on
the [v1.0.0 branch](https://github.com/SirDanielIII/Pomolock-in/tree/v1.0.0).

The screenshots show sample goals and a simulated webcam using
the [public-domain NASA portrait from scikit-image](https://scikit-image.org/docs/stable/api/skimage.data.html#skimage.data.astronaut). The portrait and the rotated 3D face renders
used in the tests stay out of the extension package.
