# Pomolock-in Privacy Policy

Last updated December 27, 2026 · Chrome extension version 2.0.0

Pomolock-in helps you run focus sessions and plan tasks. You can use the timer and manage goals without an account. Webcam tracking, site reminders and remote AI planning are
optional. Pomolock-in has no central server and sends no analytics to the developers.

## How We Use Your Data

Pomolock-in uses your data only to provide the features you choose, as described below. We do not sell it, use it for advertising, build browsing profiles or share it with data
brokers. The developers do not receive your goals, camera feed, API keys or browsing activity.

Pomolock-in’s use and transfer of user data, including information received from Google APIs, complies with
the [Chrome Web Store User Data Policy, including its Limited Use requirements](https://developer.chrome.com/docs/webstore/program-policies/limited-use).

## What Stays in Chrome

| Data                                                                                                                                  | Where it goes                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
|---------------------------------------------------------------------------------------------------------------------------------------|-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Focus duration, break duration and number of rounds                                                                                   | Chrome sync storage. Chrome can sync these settings across devices.                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Timer deadline, session totals, goals, site lists, theme, sound, webcam sensitivity, reminder delays and handwritten notes preference | Local extension storage on the device                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| AI provider choice, custom base URL and model ID                                                                                      | Local extension storage. Keep credentials out of the URL.                                                                                                                                                                                                                                                                                                                                                                                                                           |
| API keys                                                                                                                              | In-memory session storage by default. If you choose **Remember API key on this device**, the extension encrypts that provider’s key before saving it locally. API keys never go to Chrome Sync.                                                                                                                                                                                                                                                                                     |
| Rate-limit cooldown, active reminder and toolbar popup settings in progress                                                           | Chrome session storage. Restarting Chrome or reloading the extension clears them.                                                                                                                                                                                                                                                                                                                                                                                                   |
| Open workspace panels, drafts, goal suggestions, selected camera and camera controls                                                  | Tab session storage lets you resume after refreshing that workspace. Unsaved API keys are excluded.                                                                                                                                                                                                                                                                                                                                                                                 |
| Webcam frames, face landmarks and individual tracking samples                                                                         | Processed in memory on your device. The extension does not save or upload them.                                                                                                                                                                                                                                                                                                                                                                                                     |
| Accepted calibration                                                                                                                  | Local extension storage in this Chrome profile. For each calibrated camera, Pomolock-in saves a camera identifier and median measurements of face position, head angles and eye signals, including horizontal and vertical iris positions. These can cover the center, four corners and four edge midpoints, closed eyes, gaze above and below the screen, and up to two extra monitor positions. They stay on this device until you replace or reset them or remove the extension. |
| Active tab URL and title                                                                                                              | When you enable site reminders and configure rules, the extension checks the active tab locally during focus. If the domain matches **Close Tabs For** and isn’t on **Always Allow**, the extension closes the tab, pauses the timer and shows a pop-up. The optional keyword check compares the domain and page title with unfinished goals. The extension skips incognito tabs, keeps no browsing history and sends none of this browsing data to providers.                      |

**Start preview** opens the camera and runs face detection locally to show a live status. **Calibrate** opens the camera if needed and closes it afterward unless you already had a
preview open. Preview and calibration never send reminders. Focus tracking is opt-in for each workspace tab. Refreshing that tab restores its camera controls and reconnects an
active camera. Opening a new workspace with a saved calibration does not start the camera. The [detector page](../detector.html) restricts network connections to packaged assets,
including when a custom AI host has been allowed.

When you select **Start preview**, the camera stays on across timer changes, including pauses, breaks and session completion. **Stop preview** hides the video. If **Tracking** is
enabled during focus, the camera continues processing frames locally for reminders even when the video is hidden. To release the camera, stop the preview and turn off tracking, or
close the workspace.

Before you choose a preview setting, tracking shows video during focus and releases the camera on pause or an automatic break. Skipping to a break or stopping the timer keeps a
visible tracking feed open as a local preview. Reminders run only during focus.

**Relaxed** can learn your head position when you face another screen. The extension does not detect monitors or capture screen contents. Only Relaxed uses the extra positions.
**Forget extra screens** removes them. Balanced and Strict use one screen and can use your optional eye calibration.

Calibration uses the local detector and keeps the results of each check in memory while you review them. **Use calibration** saves the new measurements for the selected camera.
**Reset calibration** deletes them and restores the built-in defaults for that camera. Optional voice cues use a local English voice to read fixed instructions. The extension never
requests microphone access.

## When the Extension Connects to a Server

- **Gemini API** automatically sends your key to Google with a sample goal about solar eclipses before you save it. The check starts immediately after you paste a key or 1.5
  seconds after you stop typing. When you request a plan, the prompt includes your focus duration and either the selected goal (including a draft) or all listed goals for a
  next-step suggestion. Rate limits trigger a cooldown.
- **Gemini Nano** runs locally. The extension checks Nano’s download status in Chrome and asks before initiating a download. If a remote provider fails, the planner asks before
  using Nano for that request, even if it’s already downloaded. The planner never automatically switches to another remote provider.
- **OpenAI-compatible planning** sends the same planning inputs and any configured bearer key to the chosen server. The key is scoped to the full base URL. The extension refuses
  redirects. A custom server may run its own tools or use other providers. Check its policies before sending goals.
- **Model discovery and tests** send the key you supply to the custom server, even before you save the settings. Selecting **Load models** requests the server’s model list. If the
  server lists only one model, the extension tests it immediately. Otherwise, the test starts when you pick a model. The test uses a sample goal about solar eclipses. It tries Chat
  Completions first, then Responses if the operation is unsupported. The optional search test asks about the latest stable Python release. Neither test includes your own goals.
- **Plain-text search results** must include one Python version and a matching python.org download link or official CPython tag or release link on GitHub. The extension also
  accepts these links in a separate citation list. It makes an anonymous request for the [CPython tags](https://github.com/python/cpython/tags) on GitHub. It sends no key, cookies,
  model response or goals in this lookup. It never visits links selected by the model. A match verifies the cited answer. Plain text alone cannot prove which tool the model used.

Custom servers support HTTPS and HTTP. Before connecting to a non-local HTTP server, you must confirm that you want to use an unencrypted connection. Anyone who can see the traffic
could read your key, prompts and responses. Saving that provider also uses HTTP for future plans. Choose HTTPS whenever possible.

Editing the URL preserves a key you’re typing. Changing the scheme, host or port requires confirmation before sending that draft key. Saved keys remain tied to their full base URL.

Servers you contact can see standard connection information such as your IP address. Their own policies govern how they process and retain requests. Canceling a request stops
Pomolock-in from using the result, but a provider may already have received it.

## How Remembered Keys Work

**Only remember keys on a private device.** The extension uses Web Crypto (AES-256-GCM) to encrypt each remembered credential. Chrome keeps a non-exportable encryption key in the
extension’s IndexedDB database, separate from the encrypted values in local extension storage. The extension can unlock them after a restart without a password. Anyone using that
profile can reveal, copy or use your saved keys. **AI Planning** masks saved keys by default and lets you replace or remove them. **Copy API key** puts the key on your system
clipboard even when it is masked. This encryption covers remembered API credentials. Goals, site lists and other settings use ordinary Chrome storage.

When you upgrade, the extension automatically encrypts keys you previously chose to remember. If it cannot encrypt a legacy key, it removes the old value and asks you to enter it
again when you next use that provider. The update cannot erase copies in older backups. If a saved key becomes unreadable, you can replace it in settings.

## Retention and Removal

In **Settings → AI Planning**, choose a provider to manage its key. Session keys expire when Chrome restarts or the extension reloads. Remembered keys stay until you replace or
remove them, turn off remembering and save, or remove the extension. Switching providers leaves the other provider’s key in place. Saving a new custom server replaces the previous
server’s credentials.

Uncheck **Remember API key on this device** and save to return to session-only storage. **Remove key** or **Remove endpoint key** clears the credential from both storage areas. To
revoke the key itself, use the provider’s account controls.

Local goals and preferences persist between sessions. You can edit or delete goals in the workspace, change or clear your lists under **Manage Sites**, and reset timer settings
under **Settings → Timer**. Uninstalling Pomolock-in removes its local extension data. Removing local data cannot withdraw information already sent to an AI provider.

## Why Chrome Asks for Access

| Permission                      | Use                                                                                                                                                                                |
|---------------------------------|------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Storage                         | Save settings, goals and session state                                                                                                                                             |
| Alarms                          | Advance the timer while the popup and workspace are closed                                                                                                                         |
| Notifications                   | Show timer changes and focus reminders                                                                                                                                             |
| Tabs                            | Check the active page, close tabs that match your site rules during focus and reuse existing workspace and reminder windows                                                        |
| Offscreen                       | Play bundled audio cues when there is no open extension page                                                                                                                       |
| Google Generative Language host | Connect to the Gemini API when selected and configured                                                                                                                             |
| Optional custom hosts           | Request access to the selected server on demand. Chrome grants access by scheme and hostname across ports. Manage grants on the extension’s details page at `chrome://extensions`. |
| Camera                          | Chrome prompts when capture is requested. The extension never requests a microphone.                                                                                               |

See the [manifest](../public/manifest.json) and [Chrome’s optional permissions guide](https://developer.chrome.com/docs/extensions/reference/api/permissions) for the permission
declarations.
