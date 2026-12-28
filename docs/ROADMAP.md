# Roadmap

## Hospital evaluation

The teacher is considering a hospital review of vestibular measurements.
Clinical use and diagnostic claims remain out of scope. Use fictional records
only. Keep identifiable data out of logs, feedback, exports shared for review
and automated tests.

- **Phase 09 remains open.** Test each protocol and NPC on target hardware
  under normal and sustained load. Record build, device, browser, received FPS,
  fresh analyses, latency, gaps and failed attempts. Verify that interruptions,
  wrong-eye selection and failed retakes cannot produce misleading values in
  the interface, saved chart or PDF. Check chart isolation and Redmi upgrades.
- **Phase 10 awaits feedback from the teacher and Australian reviewers.**
  Agree with clinical reviewers on intended use, reference methods, units,
  acceptable error and repeatability for each measurement before validation.
  Include missing results, failure rates and disagreements in the review.
- **Before any patient use**, document clinical validation against those criteria,
  review remaining hazards, privacy, consent and applicable approvals with the
  hospital, and record the responsible reviewers' decisions for the exact build.
  Keep patient use blocked while evidence or approval is missing. A successful
  demo or software test cannot close this step.

### Camera acceptance

Treat each device, browser, input and build separately. Preserve failed runs.
Stop a failing path, investigate and repeat the affected checks on the same
candidate. Never reduce sampling, timing, eye or calibration requirements.

1. **Protect the chart.** Test 29.97, 30, 60, 90, 119.999 and 120 fps and
   the Android 239.999 and 240 fps boundaries. An unverified source must stay
   experimental throughout capture, history, and every report page. Check both
   anonymous and fictional profiles. Do not count a low-rate trial toward
   hardware acceptance. Stop on identity, consent, notes, units or timing errors.
2. **Web controls.** Keep the source, eye labels, trial status and stop control
   visible. Stop on obscured warnings, reversed eyes, target displacement or
   camera use by the separate simulation.
3. **Local sources.** Use the 30 fps Mac as a trial and a negative control for qualification. Check Redmi
   Chrome separately from native rear 720p240. Require original exposure times,
   independent timed motion, distinct encoded frames and visible eyes. Reject
   each slow, repeated or unverified source even if its file claims 240 fps.
4. **Local connection.** Only after source qualification, test direct encrypted
   video over the LAN with the phone fixed by the Mac. Require confirmation
   on both devices, no audio or relay and per-frame, clock and latency checks.
   Either device can stop. Disconnect on lost consent, interruption or source
   change. No automatic fallback. Try the phone over USB when available.
5. **WebKit.** After step 1 compare input alone with active tracking under
   ordinary and sustained load. Retain load heartbeats and every failure.
   Stop on an unaccounted gap, slow analysis or a missed injected fault.
6. **Real Web acceptance.** Three runs of the six tests plus NPC per load
   level, 21/21 normal and 21/21 sustained. Reopen and compare the chart,
   traces, units and PDF. Separate intentional fault cases. Require at least
   120 actual new frames each second and a fresh analysis per frame.
7. **Android camera UI follows Web.** Verify a data-preserving upgrade on
   Redmi, individual tests, full set, NPC, TalkBack, PDF and 240 fps
   independently. Do not sign off parity while any evidence is missing.

## Browser delivery

The development-only simulation covers the six-test set and separate NPC. The
Android update and the separate camera preview are candidates for technical
testing. Keep parity open until owner-operated upgrade, camera and accessibility
checks are recorded on the target devices. The browser target is 120 received
FPS. The original Android target remains 240 FPS. Reassess the outstanding
issues after reviewer feedback. No result from a virtual camera counts as
physical acceptance.

## Android foundations

Android/Expo scaffold and Kotlin camera modules; high-speed capture and preview;
frame/ROI/pupil/tracking pipeline; calibration and signal processing; Smooth
Pursuit and Horizontal Saccade engineering metrics; clinician accounts, local
patient chart, stored traces and reports/PDF.

## Pending physical checks for Batch 3

Improve calibration feature/mapping reliability without lowering quality gates.
Verify the CV-selected mapping and frame-error guards on owner-operated Redmi
runs, including repeated calibration, negative controls and both existing eye
protocols. Simulated correctness does not establish physical measurement accuracy.

[Current state](STATUS.md) · [Acceptance procedure](BATCH3_VALIDATION.md) ·
[Version history and downloads](https://github.com/Ezantmood/vestibular-screening-aid-for-android/releases)

## Later

Batch 4 and additional validation phases require a new request. No diagnostic
claim is implied by implementing the clinician product or adding a test protocol.
