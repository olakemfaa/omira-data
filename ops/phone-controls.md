# Omira call controls

Callers can download the add-on from Manual dial or the dialer, under **Hang up and use the keypad without the Zoom panel**. For each caller, install the reviewed phone-controls folder in their calling profile once. For a pilot on Chrome, open chrome://extensions, turn on Developer mode, select Load unpacked, and choose the folder containing manifest.json. Keep this copy in a stable location. For broad deployment use your organization's Chrome extension distribution process. Reload Omira when idle after installing or updating. Sign in to Zoom Phone and leave Zoom Workplace running for audio.

Manual dial shows **Controls connected** when the extension answers. On a call, use the in-call keypad. The auto dialer has a Keypad button. While that keypad is open, number keys send digits. Do not enter sensitive information on a recorded line.

When auto-dial is on, a result ends the call, logs it and starts the next lead after your preferred delay. Enter notes and required dates first. Stop auto-dial or press Escape to prevent the next dial. To change a follow-up choice before logging, stop auto-dial before choosing the result. Hang up on its own leaves the result to you.

The extension runs only on the embedded Zoom Phone page directly inside Omira. It uses visible English controls and the outbound number. A missing control, different number or second line can prevent hang-up or tones. Use the three-dot menu to check the actual phone. A button click alone cannot release the next call. The app waits for Zoom's end event and the saved result.

Zoom provides the audio. Only the separate Windows helper (1.2.1) attempts to return focus at launch. Windows may refuse or select another window. The extension (1.0.2) never requests focus. Older versions fall back to the embedded panel. If a keypad digit fails, check what reached the recipient before resetting. An already sent prefix cannot be recalled. The extension has no network requests or credential storage. Disable or remove it in Chrome and refresh Omira when idle to revert to the built-in Zoom controls.

## Recovering a missing end

Check the actual line in the embedded phone. If its status is unclear, check Zoom Workplace. A timeout never confirms a hang-up. Use **Already ended in Zoom?** only when you have verified the line ended. This pauses auto-dial and preserves the call for a result. A later matching Zoom end can correct timing. Use Resume deliberately. Check other connected lines individually.

Canceling after dispatch keeps the attempt. Close pending prompts and verify idle before making other calls. To retry the same number, open **Review redial** in the phone dock. Check the number, start time and Zoom history. Select **Zoom never placed this** only if the call never went out. Select **It rang, then ended** only if you verified that happened. For an end confirmed earlier without an ID, verify the history before allowing redial. The caller and time of this decision are retained. This never selects another lead or files an outcome.

A released attempt with no Zoom ID makes a redial to this number uncertain for ten minutes after the attempt started. After that, once the caller has closed it, calls to the number work as usual. The embedded phone panel and explicit end confirmation are required during those ten minutes. Automatic controls stay restricted for that caller and destination until then. A missing signal never proves a hang-up. Check older open calls individually.

## Recording review

Check Connections → Zoom for held counts, reasons, ages and expired signatures. A verified browser miss still files automatically. A cancellation or network connection alone needs a person to choose the result. Talk time can remain unknown. A recording's length is not talk time.

For a recording found only by sync, verify the recording ID, caller, business, number and start time in the provider's history. As owner, open the exact completed outbound call in Calls and reviews and expand **Match a held Zoom recording**. Enter the recording ID and confirm only after verifying all details. Conflicting IDs, incompatible callers or possible matches in another workspace require separate investigation. Never clear these by deleting records. Additional recordings are playable on the same call. The first recording triggers scoring.

Matching uses the provider ID and consistent metadata. Without an ID on the existing call, only one plausible attempt across both workspaces can qualify. The local ten-minute start window is a conservative filter, not a delivery deadline. Whole-second timestamps can cover the entire second. The recordings list's receipt time never identifies a call. No call-history permission is requested.

## Release hold

Keep dialers paused for any rollback. Preserve the database, media, queues and the additive recovery, evidence and recording tables. Older builds do not enforce these guards. Before resuming on any version, verify the deployed revision, backup recoverability, storage mounts, outstanding calls, held media and queue state. Never revert the database to clear a line.

## Pending live verification

Use only the authorized test destination in the isolated owner test, with no lead queue. Compare the dialed and reported numbers for both dialers, including country prefix, separators and extensions. Stop on a mismatch and verify the Zoom call ID against recording metadata before relying on automatic filing.

## Automated checks

Run npm run build, install Chromium for Playwright with node node_modules/playwright-core/cli.js install chromium --no-shell, then run node tests/zoom.try.ts. The test runs a temporary profile and a simulated phone. It cannot validate the current vendor button layout, OS window behavior or actual tone delivery.
