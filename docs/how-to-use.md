# How to use Pomolock-in

[Overview](../README.md) · [Install](#install-in-chrome) · [Timer and goals](#your-first-session) · [Webcam](#webcam-reminders) · [Sites](#site-reminders) · [AI planning](ai-planning.md) · [Privacy](privacy.md)

## Install in Chrome

1. Use **Chrome 120 or newer**. Download the Pomolock-in extension ZIP under **Assets** on the [latest release](https://github.com/SirDanielIII/Pomolock-in/releases/latest). The files labeled *Source code* are for [building from source](development/README.md#build-and-load-the-extension).
2. Extract the ZIP into a folder you plan to keep. The extension folder contains `manifest.json`.
3. Open `chrome://extensions`, turn on **Developer mode**, then select **Load unpacked** and choose that folder.
4. Pin Pomolock-in from Chrome’s Extensions menu. Click the tomato in the toolbar to open the timer.

The timer and goals work without an account, a server or an AI key. Webcam tracking and Site Reminders start off.

## Your first session

1. Select **Open Workspace** in the popup. Add a goal you can finish in one round, such as “Sketch the Moon’s shadow.” Press Enter or select **+**.
2. Pick a focus and break preset. The default is three rounds of 40 minutes of focus and a 10-minute break. Try **20 / 5** for a shorter round.
3. Select **Start focus**. Go back to your work and check off tasks from the popup. The timer keeps running even if you close the popup and workspace.
4. Take a break when the reminder appears. Each round includes a break, even the last one. The next focus round starts automatically if you have rounds left.

**Session Overview** counts completed focus rounds, webcam alerts and pauses triggered by site rules. Skipping a focus phase won’t count it as completed.

### Change the timer

- Use either view to pause, resume, skip the current phase or stop the session. **Stop session** returns to round one with your selected durations.
- Pause before changing the timer. Select **Customize** or **Settings → Timer**. Focus and break lengths accept positive minutes, including decimals. Rounds must be a positive whole number.
- **Save settings** starts you back at round one. For a quick trial, try 0.5 minutes of focus and 0.25 minutes of rest. **Reset to defaults** ends the session and restores the original schedule. Your goals stay saved.

### Organize goals

Click a goal to edit it. Press Enter to save or Escape to cancel. Drag its handle to reorder it, or focus the handle and press the up or down arrow key. Check a completed goal again to reopen it.

The popup shows up to five unfinished goals at a time, oldest first. Scroll to see the rest. Reordering the workspace keeps the popup in creation order.

**Open Workspace** returns to the existing workspace tab. Refreshing that tab restores goal drafts, open panels, camera controls and your place in AI suggestions. Saved goals stay in your Chrome profile between sessions.

For help turning a larger goal into smaller tasks, see [Plan with AI](ai-planning.md).

### Appearance and sound

Pomolock-in starts in dark mode. The sun or moon switches themes. The speaker mutes sounds already playing and keeps visual reminders on. Both choices apply to the popup and workspace.

Reminder windows close after 30 seconds. Select **Dismiss** or press Escape to close one early, or select **Open workspace** to return to your goals.

<p align="center">
  <img src="screenshots/reminder.png" width="408" alt="A break reminder with Open workspace and Dismiss buttons">
</p>

## Webcam reminders

Choose a camera in the workspace. **Preview** and **Tracking** have separate controls. Video stays on your device.

| What you want | What to do |
| --- | --- |
| Check the camera angle | Select **Start preview** and allow camera access. Preview alone sends no reminders. A manually started preview stays open through pauses, breaks and session completion. |
| Receive reminders during focus | Turn on **Tracking** in the Webcam panel or select **Webcam** in the header. Leave the workspace tab open. The green switch means tracking is enabled for focus rounds. |
| Hide the video while tracking | Select **Stop preview**. The camera continues to check your face during focus if tracking is on. |
| Release the camera | Turn off tracking and stop the preview, or close the workspace tab. |

Until you choose a preview setting, tracking shows video during focus. Pausing or reaching an automatic break releases the camera. Skipping to a break or stopping the timer can keep an already visible feed open with reminders off.

### Set reminder delays

By default, **Looking Away** triggers after 10 seconds and **No Face Detected** after 30 seconds. Switching between the two starts a fresh delay. A continuous absence triggers one reminder. Your focus timer keeps running.

Open **Settings → Reminders** in either view. Enter the delay in seconds, then press Enter or leave the field to save. Both delays apply to all sensitivity modes in this profile. **Reset to defaults** on this tab restores only these delays.

### Choose a sensitivity

| Mode | Best for |
| --- | --- |
| **Balanced** (default) | Working on one screen. Checks head direction, sustained glances and closed eyes. |
| **Strict** | Working on one screen with less tolerance for small head turns and short glances. |
| **Relaxed** | Switching between up to three monitors. Strong eye movements or closed eyes must last four seconds to count. |

The **Handwritten Notes** toggle starts off. Turn it on to classify downward looks as **Taking notes**. This time doesn’t count as facing the screen in the percentage below the preview. Other away alerts still apply, and the no-face timer still runs if you move out of view.

### Calibrate your camera

Calibration is optional. Balanced and Strict estimate your resting eye position automatically. If reading near a corner registers as looking away, try the guided setup.

1. With the timer idle, sit where you normally work. Maximize the workspace on the screen with your webcam. Select **Calibrate** and, if you like, **Test sound**.
2. In Balanced or Strict, follow the green dot across the center, corners and edges of the window. When a prompt starts with **Eyes**, keep your head still. In Relaxed, choose your screen count and turn toward each monitor when prompted.
3. Review your results and retry any checks you want to repeat. **Finish early** lets you review partial results. Select **Use calibration** to save or **Cancel** to keep your previous settings.

Refreshing during setup restarts the guide. Calibration stays in this Chrome profile for the selected camera. Use **Recalibrate** after moving the camera or changing the laptop angle. In Relaxed, **Forget extra screens** keeps the main screen calibration. **Reset calibration** clears all saved measurements for that camera.

## Site Reminders

Turn on **Site Reminders** in the workspace and expand **Manage Sites**. Both lists start empty. The switch alone won’t close tabs. Changes save automatically and apply during active focus rounds.

- **Close Tabs For** closes the active tab, pauses the timer and shows a reminder when the domain matches. Enter domains separated by commas or line breaks. Subdomains match too.
- Choose a group or use **Add all defaults** to include 80 built-in domains. **Remove all defaults** removes those domains and keeps custom entries outside the defaults.
- **Always Allow** takes priority over both checks. Add individual domains or select **Google Workspace** or **Microsoft 365**. For example, allowing `work.example.com` keeps it open even if you listed `example.com` under **Close Tabs For**.
- The **keyword checkbox** enables a separate reminder. If your unfinished goals contain words of four or more characters and none appear in the page title or domain, the reminder asks whether the page is relevant. This check leaves the tab open and the timer running.

Checks run on your device, skip incognito tabs and keep no browsing history. See the [privacy policy](privacy.md) for details.

<p align="center">
  <img src="screenshots/sites.png" width="376" alt="Manage Sites with selected domains to close, exceptions for work sites and the optional keyword checkbox">
</p>

## Credits

Pomolock-in started at [QHacks 2025](https://devpost.com/software/pomolock-in) as a Chrome extension and a [companion website](https://github.com/RakOnTrack/Pomolock-in_Website).
[The v2.0.0 unification update](https://github.com/SirDanielIII/Pomolock-in/releases/tag/v2.0.0) brought the two together in one extension. Both original projects are on the [v1.0.0 branch](https://github.com/SirDanielIII/Pomolock-in/tree/v1.0.0).

The screenshots use sample goals, a simulated AI response and a simulated webcam with the [public-domain NASA portrait from scikit-image](https://scikit-image.org/docs/stable/api/skimage.data.html#skimage.data.astronaut).
The portrait and the rotated 3D face renders used in tests stay out of the extension package.
