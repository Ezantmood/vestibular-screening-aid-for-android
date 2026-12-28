# Status

## Android and browser review

The source baseline is Android 0.3.3 (39dc418). The browser target is 120 received
frames per second. Keep the original Android FR-17 target (240 fps) separate.
Neither configured frame rates nor simulation prove camera performance.
The evaluation build is for synthetic data and must not accept real patient records.
Phases 09 and 10 remain open. See the [hospital evaluation plan](ROADMAP.md#hospital-evaluation)
for the evidence and review needed before any patient use.

Android 0.4.1 adds an owner-operated rear camera check. Live clinical trials
are locked on both camera products, including in Android training mode.
A locked chart can still be retried without deleting the vault.
Missing encryption keys and invalid collections block updates. The manifest
excludes overlay, external storage and microphone permissions.

UI phases 1–3 are approved. The independent simulation keeps the
sample profile visible at setup and review. Select a full, interrupted or
missing signal before starting. Stop leaves the prior report intact. Switching
profiles clears it. A changed NPC example hides the old distance and PDF until
applied. The approved two-colour balance mark is the default on both Web
sites and their PDF charts. Custom clinic logos are preserved.

Android UI phase 4 is under review. B + C revisions 1–4 are approved. Find records
lists permitted active records, filters by name or ID and opens history inline.
New records start with name and birth date. Detail and review retain identity.
Six collapsed guides and a separate NPC have playback and manual steps.
Front alignment and a separately started 10 s rear sample stay outside records
and PDF. Unconfirmed deletion blocks retry and export.

Settings cover the profile, PDF logo, language,
reduced motion, data controls, permissions, activity and feedback. Navigation
and save sounds are independent per account and default to off. Camera entry,
controls, timing export and exit stay silent.

Browse visits inline and filter the full history
by notes. Unverified visits retain their original notes without metrics or PDF.
The editor checks duplicate records, keeps drafts on failure and refuses stale
writes. Deletion offers an immediate undo and the existing 30-day recovery.

Revision 5 awaits owner review. Sign-in, registration, email checks, password
reset, quick unlock and locked records have distinct retry paths. A failed
local session write keeps records closed. Expiry cancels pending quick unlock.
Run `npm run test:android-access`, `npm run test:android-ui`, `npm run test:android-records`,
`npm run test:android-settings`, `npm run test:android-source` and
`npm run test:android-store` for simulated navigation, audio, 48 dp targets,
both languages, 200% text, interruptions and chart isolation.
Real account email, Redmi upgrade, biometrics, keyboard, TalkBack, audio
and camera timing need separate checks.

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
Android device, TalkBack and VoiceOver checks remain open.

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

UI phases 1 and 2 were approved for the local camera Web. Records retain
search and focus. Drafts show the chart and expiry.
Alignment shows the chart, source and side outside the target area. History,
comparison and PDF retain measurement limits and gaps. Settings group secondary
actions. Use `npm run test:web-ui`, `test:camera-layout`, `test:clinic` and
`test:records` with synthetic data in Chromium and WebKit. Android UI phase 4,
new-user testing and hosted release are pending.

The hosted camera preview runs client `3d5a3afc2f7c3e73` (Worker
`c0c409512fc4275b`, source `5e422b4`). All 21 protected files matched the local
build after deployment. Access, session expiry attributes, permissions and
logout were checked. Save work, close old tabs and reopen online. Confirm the
web build in Settings. The separate simulation is unchanged.

The separate hosted preview has its own 30-minute code and a verified account
step. All 21 assets pass through the server gate. The code, signed cookie and
session key stay out of the URL and offline files. Only a verified login
installs the hosted offline cache. Settings shows its availability. A mismatched
asset blocks installation. Explicit logout clears the preview files and locks
the account. Only a confirmed local wipe is allowed to delete the charts.

Use `npm run test:preview -- --stale` with Chromium and add `--webkit` for WebKit.
Run separately with `--upgrade` to check that the previous offline worker
cannot signal readiness while new camera files are waiting for activation.
Use `--failed-lookup` to interrupt the initial offline status lookup.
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

**Measurement is locked for current browser cameras.** Only eye alignment
and local diagnostics are available. Browser track timestamps alone cannot
identify original exposures. The built-in FaceTime HD camera on the tested M1
advertises 30 fps at 720p and 480p. No Redmi source, pairing or physical
120 fps pass has been established. See [acceptance and stop conditions](ROADMAP.md#camera-acceptance).

Only a full ten-second interval with consecutive, non-repeated source frames,
matched eye analyses and synchronized clocks can produce a new measurement.
Require at least 120 unrounded fps on the wall, source and media clocks, 120
new arrivals in every rolling second and no gap above 12.5 ms. Retain the
separate analysis, eye and target checks below. An old recording without
that evidence keeps its notes but cannot enter a trend or a new PDF. A failed
repeat does not overwrite the previous draft. Synthetic positive fixtures
exist only in the isolated test harness.

WebKit profiling found delays in replay setup and synchronous pixel reads.
Prepare the optional recorder before the countdown and start only after the
final checks. For HD presentation frames up to 1920 × 1080 pixels, a second
worker can prepare one waiting image while the same detector runs. Keep the
original model, detector resolution, two-face check and native pupil pixels.
Only approved frames advance detection or repeat checks. A mismatched frame,
timestamp or eye label stops capture. A detector completion notice can
schedule the next image while reading the previous eyes. It cannot count as
a sample. Keep the 12.5 ms queue cap and 33 ms scheduling budget, including
the full estimated work even when pixels are already prepared.
Transfer the reduced detector bitmap when supported, then release it.
An isolated comparison on Chromium and WebKit produced identical eye
observations and repeat flags on 14 drawings per browser. A lightweight
control message checks the detector channel while input-only diagnostics
park inference. Only an actual matched eye response counts as an analysis.
The vision worker accepts only the three packaged asset URLs during loading
and rejects fetches once ready, including the runtime's periodic log request.

Before each alignment hold the tracker can wait up to three extra seconds for
stability. The hold itself stays continuous. Starting a trial needs 60 fresh
analyses in the preceding two seconds at the tap and again after the countdown.
A slowdown there requires another tap. During a trial never extend the ten
seconds, stitch fragments or ignore a late frame. A display gap over 100 ms,
including the final callback, or clock drift over 100 ms blocks results.
During alignment and recording, request a screen wake lock where available.
Check for device sleep even if it was granted. Wall time can invalidate an
attempt but never supplies frame times. PDF export waits for the current
draft so its own autosave cannot invalidate the chart revision.

Relative smooth pursuit needs a continuous 1.8 s interval in a single eye.
A missing position or gap over 45 ms splits the trace. Check that such an
interval occurred in the last ten seconds before starting. Then check the
independent trial alone. A fragmented trial must be discarded. The signal regression suite checks
its duration and verifies that no unsupported metric is emitted.

**WebKit remains below the acceptance criteria.** On the M1 with competing
work, an input-only interval was followed by a 1,122 ms detector round trip
even though inference itself never exceeded 78 ms in that window. After
checking the channel while idle, three runs resumed in 227, 88 and 59 ms,
but minimum fresh counts still fell below 60 in two seconds. One sustained
run with four competitors failed every one of ten continuous windows.
Another high-load comparison also failed the load heartbeat check and
must not count toward acceptance. Preserve failures and rerun per build.
On the hosted source with synthetic input, four out of eleven ten-second
intervals met the preview cadence during 111 s of continuous competition.
The minimum fell to 38 fresh analyses in two seconds. Inference alone
typically took 16–20 ms. At 120 fps each frame arrives about every 8.33 ms.
Additional canvas, worker and allocation changes all missed cadence in
at least one interval and were excluded. These observations do not establish
hardware limits or a single root cause.

Before the new gate, desktop WebKit 2413 on M1 used a 1280 × 960 drawing, the packaged detector
and four competing CPU workers. The final local checks completed 14 of 16
attempts across two six-test sets, two NPC trials and two sustained pursuit
trials. OKN and one pursuit start were blocked at 23/60 and 56/60 fresh
analyses respectively. No recording began in either case. The intermittent
slowdown is unresolved. At lighter load one display gap reached 94 ms.
Earlier versions lost alignment or lacked continuous tracking.

In a separate instrumented WebKit preview, eight competing CPU workers
increased mean model time from 13.5 to 20.4 ms. Input stayed above 56 fps,
but fresh analyses fell to 52 in a two-second window and starting was blocked.
Reducing contention restored 56.9 analyses/s without an automatic start.

One offline startup timed out before camera access. Its cause is unconfirmed.
After the status change, 30 fresh starts and four interrupted status lookups
worked offline. Retain failed runs. Real-device load, 120 received fps and
clinical accuracy remain unverified.

Across 1,442 paired synthetic cases against `8aff59e`, all 284 prior rejections
remained rejected. The 1,038 common accepted cases had identical traces and
metrics. Another 84 late endings and 36 fragmented traces were withheld.

Start a test with a consenting tester and fictional details only. A secure
origin and explicit video permission are required. Select Technical details in the
preview to save aggregate timings after ten seconds. Compare received, configured
and analysed rates separately. Use the 20-second check to compare 10 seconds
of input only with 10 seconds of tracking on the same open stream. The file
contains only aggregate counters, including intervals missed during recovery.
Record the actual device and browser separately.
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
for relative movement only. The NPC distance comes from a ruler. Stopping discards the interrupted take. Optional silent replay is temporary. Only processed results
can enter the encrypted chart. Unfinished results expire after 24 hours, on
the next chart access.

Use Playwright Chromium and WebKit with synthetic inputs only:

- `npm run test:vision` and `npm run test:camera-layout` check interruptions,
  the aggregate export, mismatched images, eye labels and controls. Use
  `--vi --30fps` for the Vietnamese low-rate layout, with and without `--webkit`.
- `npm run test:live -- --model --offline` checks the real model on a drawn
  source. Run separately with `--full`, `--npc`, or `--failed-retake`.
  A low-rate drawing must not start measurement, replay or manual input.
  The old positive `--strict` workflow cannot qualify a drawing. These tests
  explicitly reject that flag to prevent a negative check being counted as
  a successful live take.
- `npm run test:live-set` checks all six alignment locks, clock changes,
  eye choice, multiple faces and wake locks. A separate 125 Hz mathematical
  fixture checks the real analyser, draft preservation, history and PDF.
  Run `npm run test:records` to exercise an old 29.97 fps chart.
- `npm run test:camera-pace -- --webkit --rounds=3` retains all three A/B
  comparisons. Add `--heavy-load --sustained` for four competing workers
  starting 65 seconds earlier. Repeat with `--continuous` for uninterrupted
  tracking. A heartbeat gap or an inadequate tracking window fails the run.
  These are performance checks on a drawing, never a 120 fps qualification.

## Android clinician build

**0.4.1, code 23.** Use only fictional records. From Home or Settings open
**Camera check**. The front camera may align eyes. To test a Redmi Note 13 Pro
5G, fix the rear camera upright beside the Mac with a moving, independently
timed reference in view. Only a single, fixed 1280 × 720 rear [240, 240] mode
can start the check. Opening the camera does not start recording. A second tap
requests a silent ten-second local sample. Stop, leave the screen or switch
apps to cancel. The app closes the camera and deletes the temporary sample
after inspection or cancellation. Failed cleanup must be investigated before
trying again. Startup cleanup retries interrupted files after sign-in.

Compare Camera2 reports, callback arrivals, encoded timestamps, decoded
timestamps, the full elapsed device time, thermal status where available and
every adjacent luminance pair. Batched [Camera2 timestamps](https://android.googlesource.com/platform/frameworks/base/+/refs/heads/main/core/java/android/hardware/camera2/impl/CameraDeviceImpl.java#2610)
can be derived. [Media timestamps](<https://developer.android.com/reference/android/media/MediaExtractor#getSampleTime()>)
do not identify optical exposures. Ten evenly spaced samples check eye-region
feasibility with a separate face count because [contour detection](https://developers.google.com/ml-kit/vision/face-detection/android)
can return just one face. This cannot confirm eye identity or gaze accuracy.
In **Timing details**, the optional local JSON includes aggregate counts,
rates and gaps only, no paths, images, raw timestamps or identifiers.
No camera check authorizes a trial, LAN pairing, a chart entry or a PDF.

Run `npm run test:android-source` on the computer for an isolated React Native
Web exercise with mocked Android services, including permission denial, source
change, large text, cancellation, old notes and missing measurements. The
clinical routes remain locked. Unverified historical results remain on disk
with readable notes and dates, excluded from metrics, comparisons and PDFs.

### Trial behavior before the camera lock

These are reference behaviors for future regression testing. Do not exercise
them on patients or revert the gate to access them.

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

On the Redmi, the owner must first verify a data-preserving upgrade of the
[clinician APK](https://github.com/Ezantmood/vestibular-screening-aid-for-android/releases/tag/v0.4.1-beta.1).
Do not uninstall to resolve a signature or vault error. Stop on any evidence
of record loss. Confirm the technical camera behavior, local cleanup after
backgrounding, large text and TalkBack. The independent source, Web reception,
LAN pairing, native 240 fps and measurement accuracy remain unverified. The
[acceptance sequence](ROADMAP.md#camera-acceptance) applies before any future
test, battery, NPC, report or parity signoff.
