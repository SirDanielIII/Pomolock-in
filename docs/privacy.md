# Data and permissions

Pomolock-in keeps timer and goal data in Chrome extension storage. Webcam tracking, site reminders and remote planning are optional. The extension has no Pomolock-in account or central server.

## What stays in Chrome

| Data | Where it goes |
| --- | --- |
| Focus duration, break duration and number of rounds | Chrome sync storage. Chrome can sync these settings across devices. |
| Timer deadline, session totals, goals, site lists, theme, sound, webcam sensitivity and handwritten notes preference | Local extension storage on the device |
| AI provider choice, custom base URL and model ID | Local extension storage. Keep credentials out of the URL. |
| API keys, rate-limit cooldown and active reminder | Chrome session storage. Restarting Chrome or reloading the extension clears them. |
| Webcam frames, face landmarks, head angles and eye signals | Processed in memory on the device. The extension does not save or upload them. |
| Calibration | Kept in the workspace tab’s memory for the selected camera. Changing cameras, reloading or closing the tab clears it. |
| Active tab URL and title | Checked locally during focus when site reminders are enabled. The extension does not save a browsing history or send these values to AI providers. |

Starting a preview opens the video feed. Choosing **Calibrate** also loads the model so you can test the live label. Preview never sends reminders. Tracking is opt-in for each workspace tab and runs only during focus. The [detector page](../detector.html) restricts network connections to packaged assets, including when a custom AI host has been allowed.

## When the extension connects to a server

- **Gemini API** sends a planning prompt, focus duration and either the selected goal or the full list to Google. Saving a Gemini key does not generate a request. A rate limit triggers local fallback and a cooldown.
- **Gemini Nano and templates** run locally. Chrome may download Nano when first used. If a remote provider fails, the planner tries Nano and then templates. It never automatically switches to a different remote provider.
- **OpenAI-compatible planning** sends the same planning inputs and any configured bearer key to the chosen server. The key is scoped to the full base URL. The extension refuses redirects. A custom server may run its own tools or use other providers. Check its policies before sending goals.
- **Model discovery and tests** use the configured server. Model discovery requests its model list. The required planning test uses a sample goal about solar eclipses. It tries Chat Completions first, then Responses if the operation is unsupported. The optional search test asks about the latest stable Python release. Neither test includes your own goals.
- **Plain-text search results** must include one Python version and a matching python.org download or release link. The extension makes an anonymous request for the [CPython tags](https://github.com/python/cpython/tags) on GitHub. It sends no key, cookies, model response or goals in this lookup. It never visits links selected by the model. A match verifies the cited answer. Plain text alone cannot prove which tool the model used.

Remove a saved key in **Settings → AI planning**. To revoke the key itself, use the provider’s account controls. Canceling a request stops the extension from using the result. A provider may already have processed the request.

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
