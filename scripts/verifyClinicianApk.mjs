import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';

// Binary inspection only: no install, emulator, ADB, or network operation.
const apk = resolve(process.argv[2] ?? 'artifacts/clinician/vestibular-clinic.apk');
const sdk =
  process.env.ANDROID_HOME ??
  process.env.ANDROID_SDK_ROOT ??
  resolve(homedir(), 'Library/Android/sdk');
const root = resolve(sdk, 'build-tools');
const version = readdirSync(root)
  .filter((entry) => existsSync(resolve(root, entry, 'aapt')))
  .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
  .at(-1);
assert.ok(version, 'Android build-tools missing');
const tools = resolve(root, version);
const badging = execFileSync(resolve(tools, 'aapt'), ['dump', 'badging', apk], {
  encoding: 'utf8',
});
const app = JSON.parse(readFileSync(new URL('../app.json', import.meta.url), 'utf8')).expo;
assert.ok(
  badging.includes(
    `name='com.vestibular.screeningaid' versionCode='${app.android.versionCode}' versionName='${app.version}'`,
  ),
);
const manifest = execFileSync(
  resolve(tools, 'aapt'),
  ['dump', 'xmltree', apk, 'AndroidManifest.xml'],
  { encoding: 'utf8' },
);
assert.ok(
  manifest
    .split(String.fromCharCode(10))
    .some((line) => line.includes('android:allowBackup') && line.trim().endsWith('(type 0x12)0x0')),
  'Android backup must be disabled for the clinician APK',
);
assert.ok(!/\bsplit=/.test(badging.split('\n')[0]), 'Supply a single APK, not a split package');
assert.ok(/^native-code:.*'arm64-v8a'/m.test(badging), 'Redmi arm64 libraries missing');
assert.ok(badging.includes('android.permission.CAMERA'));
assert.ok(badging.includes('android.permission.INTERNET'), 'Clinician sign-in needs INTERNET');
for (const permission of [
  'SYSTEM_ALERT_WINDOW',
  'READ_EXTERNAL_STORAGE',
  'WRITE_EXTERNAL_STORAGE',
  'RECORD_AUDIO',
]) {
  assert.ok(
    !badging.includes('android.permission.' + permission),
    'Unexpected permission ' + permission,
  );
}
assert.ok(!badging.includes('application-debuggable'), 'APK must not be debuggable');
const entries = execFileSync('unzip', ['-Z', '-1', apk], { encoding: 'utf8' });
assert.ok(
  entries.split('\n').includes('assets/index.android.bundle'),
  'Embedded JS bundle missing',
);
const measurementBundle = execFileSync('unzip', ['-p', apk, 'assets/index.android.bundle'], {
  maxBuffer: 64 * 1024 * 1024,
});
assert.ok(
  measurementBundle.includes(Buffer.from('vestibular-screening-aid')),
  'Firebase project was not inlined',
);
assert.ok(
  measurementBundle.includes(Buffer.from('eye-contour-pupil-v11')),
  'Current JS coordinate contract missing',
);
assert.ok(
  measurementBundle.includes(Buffer.from('batch3-20261227-source-timing-v15')),
  'Current diagnostic build missing',
);
assert.ok(
  measurementBundle.includes(Buffer.from('target-cv-ridge-v1')),
  'Current calibration model contract missing',
);
const dexEntries = entries.split('\n').filter((entry) => /^classes\d*\.dex$/.test(entry));
const nativeDex = dexEntries.map((entry) =>
  execFileSync('unzip', ['-p', apk, entry], { maxBuffer: 64 * 1024 * 1024 }),
);
assert.ok(
  nativeDex.some((dex) => dex.includes(Buffer.from('eye-contour-pupil-v11'))),
  'Current native measurement contract missing',
);
assert.ok(
  nativeDex.some((dex) =>
    dex.includes(Buffer.from('Lcom/vestibular/screeningaid/pupildetector/BoundaryPupilEstimator;')),
  ),
  'Native boundary estimator missing from clinician APK',
);
for (const method of [
  'writeClinicVault',
  'startSourceRecording',
  'interruptSourceCheck',
  'inspectSourceSample',
  'cancelSourceInspection',
  'exportTechnicalReport',
  'vestibular-source-timing-1',
  app.version + '-' + app.android.versionCode,
  'retainCalibrationCapture',
  'loadCalibrationCapture',
  'loadCalibrationEvidence',
]) {
  assert.ok(
    nativeDex.some((dex) => dex.includes(Buffer.from(method))),
    `Native ${method} missing`,
  );
  assert.ok(measurementBundle.includes(Buffer.from(method)), `JS ${method} missing`);
}
assert.ok(
  [
    'native-home-lock',
    'source-check',
    'native-legacy',
    'independentExposureEvidence',
    'webReceivedFps',
    'measurementAllowed',
    'lanAllowed',
  ].every((label) => measurementBundle.includes(Buffer.from(label))),
  'Clinician source check or locks missing',
);
assert.ok(
  nativeDex.some((dex) => dex.includes(Buffer.from('leftPupilX'))),
  'Live pupil overlay missing',
);
assert.ok(
  measurementBundle.includes(Buffer.from('clinicSampleBackups')),
  'Sample cloud backup missing',
);
execFileSync(resolve(tools, 'apksigner'), ['verify', apk], { stdio: 'inherit' });
console.log(JSON.stringify({ clinicianApkChecks: 'PASS' }));
