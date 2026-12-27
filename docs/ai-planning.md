# Plan with AI

[Overview](../README.md) · [How to use Pomolock-in](how-to-use.md) · [Privacy policy](privacy.md)

The planner is optional. It uses your focus duration to suggest tasks that fit a round. You can use the timer and edit goals without setting up AI.

## Ask for a plan

Open the workspace and select **Plan with AI**. If you haven’t set up a provider, [choose one below](#choose-a-provider).

- **Break down goal** asks for smaller steps. Under **Goal to Break Down**, select a saved unfinished goal or **[Draft]** to use the text in the goal box.
- **Suggest next step** asks for one new task based on the full saved list, including completed goals.

Select **Add suggestion** or **Skip** as you review each step. You can cancel while the model is working. If a remote request fails and Chrome supports Gemini Nano, you can try Nano for that request without changing your saved provider.

<p align="center">
  <img src="screenshots/planner.png" width="376" alt="The first of three example steps with Add suggestion and Skip controls">
</p>

## Choose a provider

Select **Change provider** in the planner or open **Settings → AI Planning**. New providers get a sample planning check using a presentation about solar eclipses. The check uses sample tasks, so you can test the connection before sharing a personal goal. A failed check keeps your previous settings.

When you request a plan, a remote provider receives your focus duration and the selected goal or full list. Gemini Nano keeps those inputs on your device.

### Gemini API

Enter your own [Gemini API key](https://aistudio.google.com/apikey). This is the default provider. The extension sends the key and sample request to Google immediately after you paste a validly formatted key or 1.5 seconds after you stop typing. Usage limits and charges may apply.

After the check passes, select **Save key**. See [Manage API keys](#manage-api-keys) to keep a key across restarts.

### Gemini Nano

Choose **Gemini Nano** to see whether Chrome has downloaded the model, is downloading it, can download it or doesn’t support it on this device. Nano runs locally without an API key.

If a download is needed, select **Download and test Gemini Nano**. Once the model passes the check, select **Save preference**.

Switching providers leaves the download in place. To remove it, expand **Manage Gemini Nano**, select **Open Chrome AI settings** and turn off **On-device AI** if available.
[Chrome removes its on-device generative AI models](https://support.google.com/chrome/answer/16961953?hl=en) and prevents new downloads while this setting is off. This also affects other Chrome features that use those models.

### OpenAI-compatible server

1. Select **OpenAI-Compatible**. Enter a trusted server’s base URL, such as `http://localhost:11434/v1`, or its full `/chat/completions` URL. Enter an API key if required. You can paste the key alone or with the `Bearer` prefix.
2. Select **Load models**. Grant access to the host if Chrome prompts you. This sends the key to the server before you save the settings.
3. Choose a model to start the sample check. If the server lists only one model, the check starts automatically. If there are none, check the URL and confirm that the server has a model available.
4. Once the check passes, select **Save preference**.

<p align="center">
  <img src="screenshots/endpoint.png" width="420" alt="OpenAI-Compatible settings with a localhost server, masked sample key and Load models button">
</p>

Prefer HTTPS for remote servers. For non-local HTTP, the extension asks you to confirm **Use unencrypted HTTP**. Anyone who can see the traffic could read your key and goals.

Editing the URL keeps your draft key. Changing the scheme, host or port requires confirmation before the extension sends that key. Saved credentials are tied to the full base URL.

**Test web search** is optional. It asks the model to find the latest stable Python release and cite its source. For plain links to python.org or the official CPython repository on GitHub, the extension checks the version against CPython tags. A failed or canceled search won’t prevent you from saving your settings.

## Manage API keys

Keys last for the browser session by default. Restarting Chrome or reloading the extension clears session keys. Gemini and OpenAI-compatible servers have separate settings.

- **Remember API key on this device** opts into encrypted local storage. Only use it on a private device. Anyone using the same Chrome profile can reveal or copy the key. Keys never go to Chrome Sync.
- **Show API key** reveals a masked key. **Copy API key** copies it to the clipboard without revealing it. Select the dots to enter a replacement.
- To return to session-only storage, uncheck **Remember API key on this device** and save. To delete a key immediately, select **Remove key** or **Remove endpoint key** in AI Planning.

The [privacy policy](privacy.md) explains what each provider receives, how the extension stores keys and how to remove your data.
