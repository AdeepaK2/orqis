# Personal assistant

Open **Assistant** in Orqis Studio and choose **Set up assistant**. Setup installs a separate, signed
CPython 3.12 runtime, CPU speech dependencies, English voice models, and Qwen3-VL 4B in Orqis's private
Ollama store. It checks speech, desktop imports, vision inference, and memory use before reporting ready.
Ollama 0.12.7 or newer is required. Downloads total about 4 GB. The first GPU request can be slow while
the runtime prepares kernels; subsequent requests use the warmed model.

All inference runs locally. Setup downloads public model files; browser tasks use the internet when requested.
No cloud AI service or API key is used.

## Talking

- Choose **Start listening**, then say **Hey Orquis** (pronounced “hey or-kiss”).
- **Talk now** starts a request immediately, without waiting for the wake phrase. The input meter shows
  whether microphone audio reaches the engine. If it stays flat, end the session and select the correct
  **Microphone input** under **Voice & memory**, then start listening again.
- Speak a request, wait for the spoken response, and continue without repeating the wake phrase for 30 seconds.
- Interrupt by speaking, choose **Stop action**, or press **Ctrl+Alt+Backspace**. Stop prevents further tool calls;
  actions that already completed are not undone.
- **Ctrl+Shift+Space** starts or ends listening. **Go to sleep** returns to wake-phrase detection.
- Mute stops microphone transmission. End session releases the microphone and workers. Closing Orqis stops
  listening. Locking or suspending Windows also ends the session.
- The floating panel follows the conversation while the main window is minimized.
- Under **Voice & memory**, preview voices, test your microphone without executing actions, choose another
  two-word English wake phrase, and adjust sensitivity and speaking speed.

English is supported first. Echo cancellation, noise suppression and voice activity detection are local.
Speech recognition uses Whisper small.en with quantized CPU weights. It allows a one-second pause
between words before ending a request. This prioritizes understanding over the faster base.en model;
recognition can take a little longer. Existing installations need to run setup once to download the
updated recognizer (about 375 MB); the other installed speech models are reused.
Wake detection accepts common pronunciations of the product name. A local speech-recognition fallback
checks speech for the wake phrase when the fast keyword detector misses it; speech without a matching
prefix is discarded and cannot execute a request. Background audio is never saved or sent to a cloud service.
The assistant uses text transcription and local speech synthesis, rather than a cloud speech-to-speech model.
Spoken replies normalize English numbers, decimals, currency and percentages, and read math operators
such as ×, ÷ and ≈ aloud. The transcript keeps the original numeric values and renders Markdown formatting.
Headphones can help in noisy rooms. Voice approval is not speaker identification: an explicit nearby spoken
response during the pending approval can approve it.

## Browser and Windows actions

For your existing Chrome or Edge tabs:

1. Choose **Open extension folder** in Assistant.
2. Open `chrome://extensions` or `edge://extensions`, enable Developer mode, and select **Load unpacked**.
3. Select the Orqis extension folder, choose **Connect browser** in Orqis, then enter its two-minute pairing
   code in the extension popup.
4. Chrome/Edge displays its debugging indicator while a tab is being controlled. **Revoke connection** in
   Orqis removes the saved pairing. The extension reconnects to its paired local engine after a restart.

The extension uses typed page operations, accessible controls and screenshots. It does not expose browser
cookies, arbitrary JavaScript or raw debugging commands to the model. Browser settings pages, incognito,
passwords, other extensions, and protected browser pages require direct user interaction.

Windows tools inspect accessible controls and capture a bounded screenshot when visual interaction is needed.
They can discover registered applications, open apps (optionally with a document, given its full path), focus
windows, wait for a window or dialog to appear, and read a control's text. Actions: click, invoke (press a button
without the mouse), double-click, right-click, select a list or menu item, replace an edit field's text, type
keystrokes into the focused control, drag, scroll, and key combinations of Ctrl, Alt and Shift with one key.
Grounded coordinate actions are available when accessibility controls are missing. Move covering windows out of the
way when requested. Launched applications remain open after the assistant stops. Elevated/security windows,
authentication dialogs and unsupported controls may require manual takeover. Shortcuts that act outside the target
window (Windows-key shortcuts, Alt+Tab, Ctrl+Shift+Esc, Ctrl+Alt+Del) are never sent.

Reading, waiting, navigation and identifiable preparation run automatically. Sending, buying, deletion, unclear
clicks, double-clicks that open items, drags, visual coordinate actions, typing a line break, shortcuts that are not
plain navigation or copying, opening a document, and arbitrary Python/shell code require approval. Existing stricter
tool permissions and connected-folder rules still apply. Read the proposed action, then choose **Approve** or say
**approve** after the assistant finishes reading it. **Cancel**, denial and expired approvals never authorize
execution. Approvals are bound to one action; changed controls must be inspected again. The assistant cannot operate
its own approval UI, and only one task at a time can act on the desktop.

## History and memory

Assistant conversations appear in History and reopen in Assistant. Preferences are learned only from new user
messages with supporting evidence, never from pages, screenshots or tool output. Passwords and credentials
are excluded. Preference learning runs after the response is ready and yields to a new request.

In **Voice & memory**, disable automatic learning, correct preferences, forget one, or forget them all.
Forgetting does not rescan old messages. Deleting a source conversation deletes its learned preferences.
Raw microphone audio and screenshots are temporary and are not saved to history.

Local state follows `ORQIS_DATA_DIR` and `ORQIS_MODELS_DIR`, including installed-app locations:

| State | Location under the data/model directory |
|---|---|
| Settings | `assistant.json` |
| Preferences | `assistant_memories` table in `orqis.db` |
| Browser pairing | `assistant-browser.json` (token hash and extension origin) |
| Separate speech/desktop Python | `assistant-runtime/` |
| Speech models | `assistant-voice/` under the models directory |
| Native vision model | Private Ollama store; `assistant.ollama.json` caches registry metadata |

## Development checks

```powershell
.venv\Scripts\python -m pytest -p no:cacheprovider
node --test tests/assistant_frontend.test.cjs
cd apps\desktop
npm.cmd run typecheck
npm.cmd run build
```

For local speech and vision checks without accessing the microphone or operating user apps:

```powershell
.venv\Scripts\python scripts\check-assistant.py --setup-speech
.venv\Scripts\python scripts\check-assistant.py --model --skip-speech
```

The second command temporarily serves the same private model store on port 11501; run it while other GPU
jobs are idle. Reports and synthetic voice previews go into `.orqis/assistant-validation/`. Tests use fake
inference and automation, plus independent microphone resampling and event-reconnection checks.

Manual acceptance: wake and converse; interrupt playback and an active task; summarize an existing browser
tab; fill a form without submitting; reject and approve a submission; open an app; operate a custom interface
visually; verify display scaling; and learn, correct and delete a preference. A packaged build includes the
extension under `resources/browser-extension` and installs its speech runtime on demand.
