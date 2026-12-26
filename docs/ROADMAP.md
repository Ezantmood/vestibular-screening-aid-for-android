# Roadmap

## Browser delivery

The protected simulation covers the six-test set and separate NPC. The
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
