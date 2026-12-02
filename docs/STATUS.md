# Status

## Android clinician build

The clinician app includes a six-test set, individual tests and a separate NPC
test. Accounts and local patient history support Vietnamese and English. Reports
open from results and saved history, with comparable trends, PDF printing and
Android sharing.

- Before each test, the normal flow records nine points and saves an observation
  summary. The optional full calibration runs the unchanged fit and independent
  checks. Only a valid mapping for the same camera and viewport can be used.
  Missing values are shown as unavailable. The technical replay tools remain
  separate from routine recordings.
- Clinical framing uses eyelid contours and only shows current pupil markers.
  When calibrated metrics are unavailable, recorded eye signals can produce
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
- FR-32 is off by default. Firestore stores only the fixed synthetic sample,
  scoped to each verified account. Actual patient records and test results stay
  on the device. A hosted smoke test verified backup, restore, cross-account
  denial, verification and the sample payload rules. Demo measurements do not
  enter the vault.

## Evidence and next acceptance

The technical calibration history remains in [Batch 3 validation](BATCH3_VALIDATION.md)
and the [previous release](https://github.com/Ezantmood/vestibular-screening-aid-for-android/releases/tag/v0.2.14-beta.1).
No new physical calibration or eye accuracy measurement is implied by computer
checks. Viewport/eye-region velocities and estimated timings are engineering
measurements. Reference colors use project trial bands pending the teacher's
full protocol and normative data. NPC distance uses a ruler reading, with
automatic candidate timing for break and recovery.

The owner tests on Redmi Note 13 Pro 5G with the
[clinician APK](https://github.com/Ezantmood/vestibular-screening-aid-for-android/releases/tag/v0.3.1-beta.1).
Priorities are time to acquire both pupils, recovery after a blink or movement,
results and retakes across all six tests, and the six-section PDF. Physical
acquisition time and measurement accuracy are pending. No phone connection or
remote device control is used for delivery.
