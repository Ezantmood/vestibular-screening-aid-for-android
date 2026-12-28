# AGENTS.md

Working agreement for AI/human contributors. Details live in `docs/` — don't duplicate, link.

## Patient safety comes first

The teacher may propose this project for hospital evaluation. A wrong value,
wrong eye or wrong chart could affect patient care. All builds remain technical
previews for fictional records only. Never use them for diagnosis or treatment
decisions. Read the [hospital evaluation plan](docs/ROADMAP.md#hospital-evaluation)
before changing measurement, storage or reporting.

- Identify what could go wrong and add a regression test for each affected failure
  path. Check the live view, saved history and PDF. Preserve failed runs.
- If signal quality, timing, units, laterality or chart identity is uncertain,
  withhold the affected result and explain why. Never substitute zero or a prior
  value. Report unresolved risks and stop clinical handoff until reviewed.

To qualify a measurement, Web must receive at least 120 distinct, source-confirmed
frames per second. Keep the independent Android target at 240 fps. Never round,
interpolate, or treat a file average as evidence of original frames.
The owner permits an explicitly labelled camera trial on either platform below
target or without proof. Trials may use anonymous or fictional records, replay
a temporary silent clip, collect ruler NPC, show supported unscored metrics and
traces, and save or export a clearly labelled trial. Keep trials separate from
verified results, trends and legacy notes. Retain prior results and calibration.
Keep simulation and sample transfers out of both delivery interfaces.

A separate owner-initiated Android timing check may inspect a temporary
silent sample locally. Explain it before capture, delete on exit and completion,
and never include images, file paths or device identifiers in timing exports.
Keep Android's independent 240 fps target. Follow the [camera acceptance
sequence](docs/ROADMAP.md#camera-acceptance) and its stop conditions.

## Stack & target

- Android-first. React Native + TypeScript + Expo SDK 57. Test device: Xiaomi Redmi Note 13 Pro 5G.
- Expo Development Build + existing Kotlin modules; see `docs/DEVELOPMENT_BUILD.md`.

## Commands

```bash
npm install
npm start            # Metro LAN + dev-client QR; owner opens on phone
npm run build:clinic  # only delivery APK: vestibular-clinic.apk; no phone connection
npm run typecheck
npm run lint
npm run format
npm test
npm run check   # typecheck + lint (run before committing)
```

## Conventions

- Entry: `App.tsx` → `src/ui/screens/*`. Keep screens thin; logic goes in domain folders.
- Domain folders own their types: `patients/`, `tests/`, `camera/`, `eyetracking/`, `signals/`, `metrics/`, `storage/`.
- `src/camera/CameraService.ts` is the seam: UI/tests depend on the interface, never on expo-camera or native code directly.
- Strict TypeScript. No `any` without justification. Prettier style: single quotes, 100-col.
- ESLint flat config (`eslint.config.mjs`) extends `eslint-config-expo`.

## Current boundaries

- Current work is Batch 3: calibration plus the existing Smooth Pursuit and
  Horizontal Saccade pipeline. Do not start Batch 4 without a new request.
- No Wireless Debugging, ADB or remote phone inspection/control. Owner-operated
  Metro LAN + QR is authorized; never invoke CLI device launch/install.
  Build/check on the computer. See [development workflow](docs/DEVELOPMENT_BUILD.md)
  and [standalone physical verification](docs/BATCH3_VALIDATION.md).
- The clinician product (accounts, patients, the eye-test battery, on-device
  report, and PDF) is in scope. Do not upload patient records, invent a
  diagnosis, or describe the front camera as 240 fps.
- Never lower quality gates or fabricate measurements to obtain VALID. Distinguish
  computer simulations, saved-data replay and pending physical results.
- Keep docs short; each doc has one job. Update `docs/STATUS.md` when state changes.

## Git

- Build and release exactly one APK: `vestibular-clinic.apk`. Do not build or
  publish a separate `vestibular.apk`, offline/Batch 3 APK or Development APK as
  part of routine delivery. Additional build variants require a new explicit
  owner request; keep existing domain/native checks without adding another APK.
- Scoped commits, no history rewrites, no force-push.
- Push only if a remote is configured; never invent one.
- After each completed task, commit and push the changes and publish a GitHub
  Release with `vestibular-clinic.apk` for owner testing. The owner authorizes this
  routine delivery; do not stop at local/LAN artifacts or ask again to push/release.
  Follow [release packaging](docs/RELEASING.md), including clean-source builds,
  checksums and explicit pending physical results. Keep private evidence out of Git
  and release assets.
