# Pomolock-in privacy policy

Last updated December 26, 2026 · Chrome extension version 2.0.0

Pomolock-in helps you run focus sessions and plan tasks. You can use the timer and manage goals without an account. Webcam tracking, site reminders and remote AI planning are optional. Pomolock-in has no central server and sends no analytics to the developers.

## How we use your data

Pomolock-in uses your data only to provide the features you choose, as described below. We do not sell it, use it for advertising, build browsing profiles or share it with data brokers. The developers do not receive your goals, camera feed, API keys or browsing activity.

Pomolock-in’s use and transfer of user data, including information received from Google APIs, complies with the [Chrome Web Store User Data Policy, including its Limited Use requirements](https://developer.chrome.com/docs/webstore/program-policies/limited-use).

## What stays in Chrome

| Data | Where it goes |
| --- | --- |
| Focus duration, break duration and number of rounds | Chrome sync storage. Chrome can sync these settings across devices. |
| Timer deadline, session totals, goals, site lists, theme, sound, webcam sensitivity and handwritten notes preference | Local extension storage on the device |
| AI provider choice, custom base URL and model ID | Local extension storage. Keep credentials out of the URL. |
| API keys | In-memory session storage by default. If you choose **Remember API key on this device**, the extension encrypts that provider’s key before saving it locally. API keys never go to Chrome Sync. |
| Rate-limit cooldown and active reminder | Chrome session storage. Restarting Chrome or reloading the extension clears them. |
| Webcam frames, face landmarks, head angles and eye signals | Processed in memory on the device. The extension does not save or upload them. |
| Calibration | The workspace tab keeps median measurements for your neutral pose, optional eye tuning and up to two extra monitor positions in memory. Changing cameras, recalibrating the main screen, reloading or closing the tab clears them. |
| Active tab URL and title | When you enable site reminders and configure rules, the extension checks the active tab locally during focus. The domain can pause the timer. The optional keyword check compares the domain and page title with unfinished goals. The extension skips incognito tabs, keeps no browsing history and sends none of this browsing data to providers. |

Starting a preview opens the video feed. Choosing **Calibrate** also loads the model so you can test the live label. Preview never sends reminders. Tracking is opt-in for each workspace tab and runs only during focus. The [detector page](../detector.html) restricts network connections to packaged assets, including when a custom AI host has been allowed.

**Add monitor** uses the webcam to learn your head position when you face another screen. The extension does not detect monitors or capture screen contents. Switching modes keeps those positions in the tab, but only Relaxed uses them. **Clear monitors** removes the extra positions. Balanced and Strict use one screen and can use your optional eye calibration.

## When the extension connects to a server

- **Gemini API** sends your API key to Google for authentication when you request a plan. The prompt includes your focus duration and either the selected goal (including a draft) or all listed goals for a next-step suggestion. Saving a Gemini key does not generate a request. A rate limit triggers local fallback and a cooldown.
- **Gemini Nano and templates** run locally. Chrome may download Nano when first used. If a remote provider fails, the planner tries Nano and then templates. It never automatically switches to a different remote provider.
- **OpenAI-compatible planning** sends the same planning inputs and any configured bearer key to the chosen server. The key is scoped to the full base URL. The extension refuses redirects. A custom server may run its own tools or use other providers. Check its policies before sending goals.
- **Model discovery and tests** send the key you supply to the custom server, even before you save the settings. Model discovery requests its model list. The required planning test uses a sample goal about solar eclipses. It tries Chat Completions first, then Responses if the operation is unsupported. The optional search test asks about the latest stable Python release. Neither test includes your own goals.
- **Plain-text search results** must include one Python version and a matching python.org download or release link. The extension makes an anonymous request for the [CPython tags](https://github.com/python/cpython/tags) on GitHub. It sends no key, cookies, model response or goals in this lookup. It never visits links selected by the model. A match verifies the cited answer. Plain text alone cannot prove which tool the model used.

Remote connections use HTTPS. You can also connect to a server on your own machine over HTTP using `localhost` or `127.0.0.1`. Servers you contact can see standard connection information such as your IP address. Their own policies govern how they process and retain requests. Canceling a request stops Pomolock-in from using the result, but a provider may already have received it.

## How remembered keys work

**Only remember keys on a private device.** The extension uses Web Crypto (AES-256-GCM) to encrypt each remembered credential. Chrome keeps a non-exportable encryption key in the extension’s IndexedDB database, separate from the encrypted values in local extension storage. The extension can unlock them after a restart without a password. Someone who controls your Chrome profile or device may still use or recover your keys. This encryption covers remembered API credentials. Goals, site lists and other settings use ordinary Chrome storage.

When you upgrade, the extension automatically encrypts keys you previously chose to remember. If it cannot encrypt a legacy key, it removes the old value and asks you to enter it again when you next use that provider. The update cannot erase copies in older backups. If a saved key becomes unreadable, you can replace it in settings.

## Retention and removal

In **Settings → AI planning**, choose a provider to manage its key. Session keys expire when Chrome restarts or the extension reloads. Remembered keys stay until you replace or remove them, turn off remembering and save, or remove the extension. Switching providers leaves the other provider’s key in place. Saving a new custom server replaces the previous server’s credentials.

Uncheck **Remember API key on this device** and save to return to session-only storage. **Remove key** or **Remove endpoint key** clears the credential from both storage areas. To revoke the key itself, use the provider’s account controls.

Local goals and preferences persist between sessions. You can edit or delete goals in the workspace, change or clear your lists under **Manage sites**, and reset timer settings under **Settings → Timer**. Uninstalling Pomolock-in removes its local extension data. Removing local data cannot withdraw information already sent to an AI provider.

## Why Chrome asks for access

| Permission | Use |
| --- | --- |
| Storage | Save settings, goals and session state |
| Alarms | Advance the timer while the popup and workspace are closed |
| Notifications | Show timer changes and focus reminders |
| Tabs | Check the active page for enabled site rules and reuse existing workspace and reminder windows |
| Offscreen | Play bundled audio cues when there is no open extension page |
| Google Generative Language host | Connect to the Gemini API when selected and configured |
| Optional custom hosts | Request access to the selected server on demand. Chrome grants access by scheme and hostname across ports. Manage grants on the extension’s details page at `chrome://extensions`. |
| Camera | Chrome prompts when capture is requested. The extension never requests a microphone. |

See the [manifest](../public/manifest.json) and [Chrome’s optional permissions guide](https://developer.chrome.com/docs/extensions/reference/api/permissions) for the permission declarations.
