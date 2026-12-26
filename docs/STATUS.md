# Status

## Android and browser review

The source baseline is Android 0.3.3 (39dc418). The browser target is 120 received
frames per second. Keep the original Android FR-17 target (240 fps) separate.
Neither configured frame rates nor simulation prove camera performance.
The evaluation build is for synthetic data and must not accept real patient records.
Phases 09 and 10 remain open. See the [hospital evaluation plan](ROADMAP.md#hospital-evaluation)
for the evidence and review needed before any patient use.

On Android 0.4.0, a locked chart can be retried without deleting the vault.
Missing encryption keys and invalid collections block updates. The manifest
excludes overlay, external storage and microphone permissions.

Run `npm run web` for the loopback-only simulation. This separate browser
entry has no dependency on Camera2, credentials or record storage. Use
`npm run test:review` to exercise the six-test set, retakes and separate
NPC on Chromium. Also run `node scripts/checkReview.mjs --webkit --mobile`.
Three synthetic signals per test use the Android metric engine. Missing
signal never creates a score. Each English or Vietnamese PDF page is labelled.
NPC timing is withheld if an interruption conceals the event. Run
`npm run test:camera` with Playwright Chromium installed for a separate
synthetic camera check. A 20 fps fake track was below the 120 fps web target.
No hardware rate or clinical accuracy has been established.

Android and the browser share the test illustrations, labels, trace colours
and missing-signal breaks. The native sign-in, test list, results and chart
layouts have been checked with simulated records in a browser harness. The
Android device, TalkBack and VoiceOver checks remain open. A short local
confirmation sound is opt-in. It does not play during eye alignment or recording.

## Reviewer access

The separately deployed review uses a Cloudflare Worker. It checks the code
and an expiring 30-minute session on the server for all 11 files, including PDF
assets. The Worker rejects camera use and does not accept patient or test data.
It has no application logging. Only a host-only cookie holds the signed session.
Reloading clears samples. Downloads on the reviewer’s device are independent.

Use `npm run test:access` for the local gate and `npm run build:review` to
pack the simulation. To exercise a deployed version, pass the HTTPS origin
as `REVIEW_URL` to `node scripts/checkReview.mjs` with only the code on stdin.
Use `--webkit --mobile` for the mobile layout. Never publish a code or a key.

## Clinician browser preview

The hosted camera preview runs client `3223dfa836e7be14` (Worker
`cf7483c63a324820`). It includes the alignment and interrupted-recording
fixes through `992c5c54`. Check the web build in Settings after reopening
online. The separate simulation and Android 0.4.0 beta are unchanged.

The separate hosted preview has its own 30-minute code and a verified account
step. All 20 assets pass through the server gate. The code, signed cookie and
session key stay out of the URL and offline files. Only a verified login
installs the hosted offline cache. Settings shows its availability. A mismatched
asset blocks installation. Explicit logout clears the preview files and locks
the account. Only a confirmed local wipe is allowed to delete the charts.

Use `npm run test:preview -- --stale` with Chromium and add `--webkit` for WebKit.
For a deployed build, `node scripts/verifyHosted.mjs preview` checks every file
with and without a session. Supply the code on stdin. The `review` and `stage`
checks compare with the latest local `npm run build:web` output. Never log stdin.

`npm run web:clinic` serves the separate clinician preview on localhost.
It reads only the six public Firebase fields from the Android setup. Use test
accounts and fictional records only. The first verified user of this browser
is its local admin. Roles do not synchronise across devices. Inactive sessions
expire in 15 minutes. Optional passkey re-entry uses a supported platform
authenticator and its PRF extension within a still-valid session.

The offline cache contains only build assets. Encrypted charts use a
non-extractable AES-GCM key in IndexedDB and revision checks across tabs.
Losing site storage can permanently remove the chart and key. Local encryption
does not protect against malicious same-origin code or an unlocked browser.
The optional cloud transfer accepts only the fixed sample. Feedback is text
submitted explicitly. The simulation has a separate origin and no chart access.

Use `npm run test:clinic`, `npm run test:records` and their `-- --webkit`
variants for isolated Firebase responses and offline tests. Use
`npm run test:vault` for both browser stores and `npm run test:android-store`
for the JS storage adapter. The latter also accepts the old source directory
after `--` to use its writer. These tests do not exercise a physical upgrade.

## Browser camera checks

Under load, synthetic trials have lost alignment samples or exceeded the
display timing limit. The app blocked those attempts. Keep failed runs in
the evaluation and measure completion rates on the target devices. A successful
retry does not establish reliability under sustained load.

Start a test with a consenting tester and fictional details only. A secure
origin and explicit video permission are required. Select Frame timing in the
preview to save aggregate timings after ten seconds. Compare received, configured
and analysed rates separately. Record the actual device and browser separately.
A display callback cannot certify capture. The software never marks hardware or
clinical accuracy as verified.

The browser can re-estimate a live track's frame rate during alignment. Compare
setting changes to the initial alignment with a tolerance below 0.01 fps only
for identifying the same configuration. A larger change, new camera, change
of facing direction or viewport requires realignment. The measured-rate gate
still compares unrounded timestamps against 120 fps. No tolerance applies
to it. When a generated source fluctuated by more than this amount Chrome
required realignment. Hardware behaviour is still unverified.

For the ten-second session, check the camera and detector through the end
of the trial, including before the first fresh analysis and after the last.
A gap over 400 ms on either the media or arrival clock invalidates the take,
even if the live watchdog has not yet fired. The 30 fresh analyses per second
minimum is separate from 120 received FPS. A new frame with a blink still
has to pass the existing eye-signal rules. Do not count repeated images or
late results as fresh. An invalid take has no metrics, manual NPC entry
or temporary video replay. The prior result survives a failed repeat.

The camera worker runs a pinned, local Face Landmarker model for eye boundaries.
Dark-pixel detection uses the original resolution. Nine points check observation
coverage. The optional five further positions test the mapping. The full fit
requires a reported camera mode. An unsuccessful fit requires explicit consent
for relative movement only. The NPC distance comes from a ruler. A pause drops
the interrupted take. Optional silent replay is temporary. Only processed results
can enter the encrypted chart. Unfinished results expire after 24 hours, on
the next chart access.

Use Playwright Chromium and WebKit with synthetic inputs only:

- `npm run test:vision` and `npm run test:camera-layout` check interruptions,
  the aggregate export, eye labels and controls.
- `npm run test:live -- --model --offline` runs the production model on a drawn
  face. The tests below supply fixed eyelid contours to isolate pupil processing.
- `npm run test:live -- --full --strict`, `npm run test:live -- --npc --strict`
  and `npm run test:live-set -- --recover --strict` cover mapping, replay,
  notes, retakes, recovery, setting fluctuations and a 120-to-60 change.
  Append `--webkit` to the Node commands or pass it after `--` through npm.
  Strict tests fail if a good fixture loses coverage under machine load.
- `npm run test:live -- --strict --lost-countdown --failed-retake` also checks
  tracking loss before and after capture starts. A failed repeat preserves
  the previous result and note without keeping the failed clip.
- `npm run test:live -- --strict --freeze-end` stops the synthetic image
  source in the final second while keeping its track live. Repeat with
  `--npc --webkit` to check manual entry, history and replay suppression.

## Android clinician build

The clinician app includes a six-test set, individual tests and a separate NPC
test. Accounts and local patient history support Vietnamese and English. Reports
open from results and saved history, with comparable trends, PDF printing and
Android sharing.

- Repeating a saved item in a set replaces that slot after confirmation. An
  invalid retake cannot overwrite an earlier usable recording. Independent
  tests stay separate. A successful NPC requires a manual 0–40 cm reading.
- Before each test, the normal flow records nine points and saves an observation
  summary. The optional full calibration runs the unchanged fit and independent
  checks. Only a valid mapping for the same camera and viewport can be used.
  Missing values are shown as unavailable. The technical replay tools remain
  separate from routine recordings.
- All six tests use the same 9:16 framing as calibration. Face alignment and
  pupil tracking have separate indicators. One-eye recording requires explicit
  confirmation in the six-test set. Before recording, the app checks that the
  accepted eye signal is still current. Admins can review counts and gaps for
  framing, countdown and recording within the current attempt.
- When calibrated metrics are unavailable, recorded eye signals can produce
  labeled relative metrics and timing estimates. The six-test summary opens
  after the last test and supports retaking a test and exporting the set.
- Clinical recordings use the front camera and report measured encoded FPS. The
  Redmi front mode is nominally 120 fps. Earlier hardware probing found a
  nominal rear 720p240 mode with about 227 encoded fps. Stimulus timing uses
  actual presentation commits with an estimated video start offset.
- Slow playback is available during review of the current test. The cached
  video is removed on leaving review. The saved chart retains processed trace
  and metrics. The encrypted vault uses AES-256-GCM, a SecureStore key and
  atomic Android writes. Android OS backup is disabled.
- FR-32 is off by default. The backup collection stores only the fixed synthetic sample,
  scoped to each verified account. Actual patient records and test results stay
  on the device. A hosted smoke test verified backup, restore, cross-account
  denial, verification and the sample payload rules. Demo measurements do not
  enter the vault.
- FR-41 sends text feedback from Settings to a separate, private Firestore
  inbox. Project maintainers can read `clinicFeedback` in Firebase Console.
  Verified app users can submit or retry an identical report. The app retains
  the open form after a failed send and shows success after acknowledgment.

## Evidence and next acceptance

The technical calibration history remains in [Batch 3 validation](BATCH3_VALIDATION.md)
and the [previous release](https://github.com/Ezantmood/vestibular-screening-aid-for-android/releases/tag/v0.2.14-beta.1).
No new physical calibration or eye accuracy measurement is implied by computer
checks. Viewport/eye-region velocities and estimated timings are engineering
measurements. Reference colors use project trial bands pending the teacher's
full protocol and normative data. NPC distance uses a ruler reading, with
automatic candidate timing for break and recovery.

The owner tests on Redmi Note 13 Pro 5G with the
[clinician APK](https://github.com/Ezantmood/vestibular-screening-aid-for-android/releases/tag/v0.4.0-beta.1).
Check each test independently before running the full set. Compare each test
with its own v0.3.1 run, including image continuity at countdown, reacquisition,
recorded signal and result. Confirm one-eye consent, pause, retakes and NPC.
Physical tracking and measurement accuracy are pending.
