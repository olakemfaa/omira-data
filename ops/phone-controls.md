# Omira call controls

For each caller, install the reviewed phone-controls folder in their calling profile once. For a pilot on Chrome, open chrome://extensions, turn on Developer mode, select Load unpacked, and choose the folder containing manifest.json. Keep this copy in a stable location. For broad deployment use your organization's Chrome extension distribution process. Reload Omira when idle after installing or updating. Sign in to Zoom Phone and leave Zoom Workplace running for audio.

Manual dial shows **Controls connected** when the extension answers. On a call, use the in-call keypad. The auto dialer has a Keypad button. While that keypad is open, number keys send digits. Do not enter sensitive information on a recorded line.

When auto-dial is on, a result ends the call, logs it and starts the next lead after your preferred delay. Enter notes and required dates first. Stop auto-dial or press Escape to prevent the next dial. To change a follow-up choice before logging, stop auto-dial before choosing the result. Hang up on its own leaves the result to you.

The extension runs only on the embedded Zoom Phone page directly inside Omira. It uses visible English controls and the outbound number. A missing control, different number or second line can prevent hang-up or tones. Use the three-dot menu to check the actual phone. A button click alone cannot release the next call. The app waits for Zoom's end event and the saved result.

Zoom provides the audio. Where Zoom raises its desktop window at dial time, the extension can request focus back once for the original Chrome window. Windows may restrict this. The extension has no network requests or credential storage. Disable or remove it in Chrome and refresh Omira when idle to revert to the built-in Zoom controls.

## Automated checks

Run npm run build, install Chromium for Playwright with node node_modules/playwright-core/cli.js install chromium --no-shell, then run node tests/zoom.try.ts. The test runs a temporary profile and a simulated phone. It cannot validate the current vendor button layout, OS window behavior or actual tone delivery.
