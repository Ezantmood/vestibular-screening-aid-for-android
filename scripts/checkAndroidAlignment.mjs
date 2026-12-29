// Exercise the real Android calibration screen, hooks, navigation, clocks and fit.
// All optical input and recorder callbacks are synthetic. No camera or file access.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { androidDocument, androidUiAssets } from './androidUiFixture.mjs';
import { fixture } from './androidFixture.mjs';
const conflict = process.argv.includes('--conflict');
const record = process.argv.includes('--record') || conflict;
const setup = `
lab.dots=[];
lab.runs=0;
lab.signal='face';
let seq=0;
const source={...front,width:1280,height:720,fpsMin:15,fpsMax:30};
window.modules.ExpoCamera2Probe.getCameraCapabilities=async()=>[{...source,sensorOrientation:90,
 aeFpsRanges:[{min:15,max:30}],recordingSizes:[{width:1280,height:720}],highSpeedVideoSizes:[]}];
window.modules.ExpoPupilDetector={measurementVersion:'eye-contour-pupil-v11',analyzeVideoPupils:()=>{throw Error('unexpected decode')}};
const native=window.modules.ExpoCamera2HighSpeed;
native.getMonotonicTimeUs=async()=>performance.now()*1000;
native.openPreviewCamera=async(...args)=>{
  lab.opened.push(args);return {...source,sessionState:'CONFIGURED',previewActive:true,error:null}
};
native.startFraming=async(ms)=>{lab.interval=ms;return true};
native.startPreviewRecording=async seconds=>{
  const id=++lab.recorded;
  const path='/private/cache/highspeed/preview_clinic-front_1280x720_30fps_'+id+'.mp4';
  lab.files.push('file://'+path);
  const start=performance.now()*1e6;
  await new Promise(resolve=>{release=resolve;setTimeout(resolve,seconds*1000)});
  release=null;
  const end=performance.now()*1e6;
  await new Promise(resolve=>setTimeout(resolve,12));
  return {...source,cameraId:lab.changed?'other':source.cameraId,sessionState:'CONFIGURED',testStartNs:start,testEndNs:end,recordingStatus:'SUCCESS',previewActive:true,
  previewResumed:true,manualStop:false,sensorTimestampsNs:[],extractorDurationUs:seconds*1e6,
  extractorSampleCount:Math.round(seconds*30),filePath:path,error:null};
};
setInterval(()=>{
 if(lab.signal==='frozen-camera')return;
 const ok=lab.signal==='face';
 window.frame?.({frameSequence:++seq,sampleAgeMs:lab.age??15,sampleStatus:lab.signal,faceFound:ok,
 faceLeft:.1,faceRight:.9,faceTop:.16,faceBottom:.84,dark:false,leftEyeLandmark:ok,rightEyeLandmark:ok,
 leftPupilX:ok?.61:null,leftPupilY:ok?.42:null,rightPupilX:ok?.39:null,rightPupilY:ok?.42:null,
 leftEyeOpenProb:null,rightEyeOpenProb:null});
},85);
`;
const decode = `
 import {checkRecordedFaces} from './src/camera/recordingPreparation';
 import {syntheticCalibrationTakes} from './src/tests/validation/selfChecks';
 export async function analyzeFileForTracking(opts){
  const lab=window.lab;
  if(!lab.files.includes('file://'+opts.filePath)||!opts.requireEyeContour||opts.saveAuditOverlays)
    throw Error('unexpected replay');
  const index=lab.dots.length;
  const moving=opts.condition==='signal-validation';
  if(lab.conflict) checkRecordedFaces([{faceDetected:false,independentFaceCount:2}]);
  if(moving)lab.runs++;else lab.dots.push(opts.condition);
  const takes=syntheticCalibrationTakes();
  const id=takes.findIndex(t=>t.target.id===opts.condition);
  const source=lab.drift&&id>8&&id<13?takes[21-id]:takes[id];
  const samples=moving?['left','right'].flatMap((eyeSide,i)=>Array.from({length:300},(_,frameIndex)=>({
    ...takes[4].samples[120*i],frameIndex,x:.425+.075*Math.sin(frameIndex/18),y:.425+.05*Math.sin(frameIndex/12)
  }))):lab.bad===index?[]:source.samples.filter(x=>x.frameIndex<45);
  const rawResults=samples.map(s=>({...s,decodedPtsUs:s.frameIndex*33333,roiX:100,roiY:200,roiWidth:100,roiHeight:100}));
  const tracked=rawResults.map(s=>({...s,trackedCentroidX:100+100*s.x,rawCentroidX:100+100*s.x,
    trackedCentroidY:200+100*s.y,rawCentroidY:200+100*s.y,trackingConfidence:.9,failureReason:null,ptsEstimated:false}));
  return {rawResults,tracked,decodedFrames:rawResults.length/2,warnings:[],decodedPtsUs:rawResults.slice(0,rawResults.length/2).map(s=>s.decodedPtsUs),faceAnchors:rawResults.map(s=>({...s.face,rotationApplied:opts.faceRotationDegrees}))};
 }
`;
const run = `
 export default function Test({onComplete,onDone,testId,trialMode,testCalibration:calibration,alignmentContext}){
 if(trialMode?.fpsMax!==30||!alignmentContext)throw Error('lost source');
 const trace=['left','right'].map(eyeSide=>({eyeSide,points:Array.from({length:32},(_,i)=>({tMs:i*33,x:Math.sin(i)*.1+.5,y:.5}))}));
 const signal={observedFrames:300,observedMs:9750};
 const nativeSource={lens:'FRONT',requestedMin:15,requestedMax:30,analysedHz:29.97,analysedFrames:300,coordinates:'relative'};
 const payload={trace,signal,fps:29.97,durationMs:10010,nativeSource,npcCm:null,npcMarked:false};
 return <button data-testid="fixture-run" onClick={()=>onDone?onDone({...payload,testId,quality:'INVALID',rows:[]}):onComplete({pursuit:[],saccades:[],status:'INVALID'},[],
   {...payload,relative:{signal,trace,rows:[]}})}>{calibration?.id??'relative'}</button>
 }`;
const assets = await androidUiAssets({
  overrides: {
    '../screens/CalibrationScreen': "export {default} from './src/ui/screens/CalibrationScreen';",
    '../screens/StimulusScreen': record
      ? "export {default} from './src/ui/screens/StimulusScreen';"
      : run,
    './ExtendedRun': record ? "export {default} from './src/ui/clinic/ExtendedRun';" : run,
    'react-native-safe-area-context':
      "export const SafeAreaProvider=({children})=>children;export {View as SafeAreaView} from 'react-native';",
    '../eyetracking/tracking/denseTrackAnalysis': decode,
  },
});
assets.script = fixture + setup + assets.script.slice(fixture.length);
const browser = await chromium.launch();
const errors = [];
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
page.on('pageerror', (e) => {
  errors.push(e.message);
  console.error(e.message);
});
const get = (id) => page.getByTestId(id),
  click = (id) => get(id).click();
const act = (name) =>
  page
    .getByRole('button', { name, exact: typeof name === 'string' })
    .first()
    .click();
const read = () => page.evaluate(() => window.lab);
const set = (values) => page.evaluate((v) => Object.assign(window.lab, v), values);
page.setDefaultTimeout(12000);
async function open(full = true, single = 'smooth-pursuit') {
  await page.goto('about:blank');
  await page.setContent(androidDocument(assets));
  await click('home-camera');
  await click(full ? 'trial-set' : 'trial-test-' + single);
  await act(full ? /Hướng dẫn \(6\)/ : /Hướng dẫn \(1\)/);
  await act('Đồng ý và căn mắt');
  await act('Mở camera');
  await click('capture-open');
  await get('visit-eye').first().waitFor();
  await click('capture-start');
  await get('gaze-target').waitFor();
}
async function attemptsLost() {
  const recoveries = [];
  for (const i of [1, 2, 3, 5, 7, 8, 9, 10, 12, 14]) {
    const dot = i + '/14';
    const expectDot = (label) =>
      page.waitForFunction(
        ([dot, txt]) =>
          document
            .querySelector('[data-testid=target-stage]')
            ?.innerText.includes('| ' + dot + ' | ' + txt),
        [dot, label],
      );
    await expectDot('Nhìn vào chấm');
    for (let j = 0; j < 3; j++) {
      if (j === 2) {
        const n = (await read()).recorded;
        await set({ bad: n });
        await page.waitForFunction((n) => window.lab.recorded > n, n);
      }
      await set({ signal: 'no-face' });
      await expectDot('Đưa mặt');
      assert.equal((await read()).closed, 0);
      const latency = await page.evaluate(async (dot) => {
        window.lab.signal = 'face';
        const now = performance.now();
        while (performance.now() - now < 5000) {
          await new Promise((r) => requestAnimationFrame(r));
          if (
            document
              .querySelector('[data-testid=target-stage]')
              ?.innerText.includes('| ' + dot + ' | Nhìn vào chấm')
          )
            return performance.now() - now;
        }
        return null;
      }, dot);
      assert.ok(latency !== null);
      recoveries.push(latency);
    }
  }
  recoveries.sort((a, b) => a - b);
  assert.equal(recoveries.length, 30);
  console.log(
    'Synthetic Android recoveries',
    recoveries.length,
    'p50',
    Math.round(recoveries[14]),
    'p95',
    Math.round(recoveries[28]),
    'max',
    Math.round(recoveries[29]),
  );
  assert.ok(recoveries[0] >= 250 && recoveries[28] < 1000);
}
const stress = process.argv.includes('--stress');
try {
  if (conflict) {
    for (const stage of ['alignment', 'smooth-pursuit', 'okn', 'changed-on-pause']) {
      await open(false, stage === 'okn' ? 'okn' : 'smooth-pursuit');
      if (stage !== 'alignment') {
        await page
          .getByRole('button', { name: 'Tiếp tục', exact: true })
          .waitFor({ timeout: 55000 });
        await act('Tiếp tục');
      }
      if (stage === 'changed-on-pause') {
        const n = (await read()).recorded;
        await set({ changed: true });
        await click('capture-start');
        await page.waitForFunction((n) => window.lab.recorded > n, n);
        await get('target-stage').getByRole('button', { name: 'Tạm dừng', exact: true }).click();
      } else {
        await set({ conflict: true });
        if (stage !== 'alignment') await click('capture-start');
      }
      await page.waitForFunction(() => window.lab.closed > 0 && !window.lab.files.length, null, {
        timeout: 22000,
      });
      await get('session-camera').waitFor({ state: 'detached' });
      assert.match(
        await page.locator('body').innerText(),
        stage === 'changed-on-pause' ? /Camera bị gián đoạn/ : /Có nhiều người/,
      );
      assert.equal((await read()).runs, 0);
      assert.deepEqual(errors, []);
      console.log('Stopped without result on unsafe camera or face evidence', stage);
    }
  } else {
    await open();
    if (stress) await attemptsLost();
    else {
      await page.waitForFunction(() =>
        document.querySelector('[data-testid=target-stage]')?.innerText.includes('| 3'),
      );
      await set({ bad: 2, signal: 'no-face' });
      await page.waitForTimeout(4100);
      await set({ signal: 'detector-error' });
      await page.waitForTimeout(7700);
      assert.equal((await read()).closed, 0);
      // Distinct images with a lagging detector prove camera activity only.
      await set({ signal: 'face', age: 650 });
      await page.waitForTimeout(7800);
      assert.equal((await read()).closed, 0);
      assert.equal((await read()).recorded, 0);
      assert.ok(await get('gaze-target').isVisible());
      await set({ signal: 'face', age: 15 });
      await page.waitForFunction(() => window.lab.dots.length >= 4, null, { timeout: 22000 });
      const first = await read();
      assert.equal(first.interval, 100);
      assert.deepEqual(first.dots.slice(0, 4), ['fit-0-0', 'fit-0-1', 'fit-0-2', 'fit-0-2']);
      console.log('Passed missing eyes and interrupted stationary take');
    }
    await page.getByRole('button', { name: 'Tiếp tục', exact: true }).waitFor({ timeout: 55000 });
    await act('Tiếp tục');
    if (record) {
      for (let test = 0; test < 6; test++) {
        if (test) {
          await act('Bài tiếp theo');
          await act('Đồng ý và kiểm tra nhanh');
          await get('gaze-target').waitFor();
          await act('Tiếp tục');
        }
        assert.equal((await read()).opened.length, 1);
        await click('capture-start');
        await get('target-stage').waitFor();
        if (test === 0 || test === 1) {
          const before = (await read()).recorded;
          if (test === 1) await page.waitForFunction((n) => window.lab.recorded > n, before);
          await get('target-stage').getByRole('button', { name: 'Tạm dừng', exact: true }).click();
          await get('target-stage').waitFor({ state: 'detached' });
          await get('capture-start').waitFor();
          assert.equal((await read()).recorded, before + test);
          if (test === 1) await page.waitForFunction(() => window.lab.files.length === 0);
          assert.equal((await read()).closed, 0);
          await click('capture-start');
          await get('target-stage').waitFor();
        }
        assert.doesNotMatch(await get('target-stage').innerText(), /tương đối/);
        await page.waitForFunction((i) => window.lab.runs === i + 1, test, { timeout: 22000 });
        await get('target-stage').waitFor({ state: 'detached' });
        console.log('Completed moving Android screen', test + 1);
      }
      await get('session-close').waitFor();
      assert.equal((await read()).dots.length, (stress ? 24 : 15) + 5 * 3);
      await act('Đo lại');
      await act('Đồng ý và kiểm tra nhanh');
      await get('gaze-target').waitFor();
      await act('Tiếp tục');
      assert.equal((await read()).opened.length, 1);
      await click('capture-start');
      await get('target-stage').waitFor();
      await page.waitForFunction(() => window.lab.runs === 7, null, { timeout: 22000 });
      await get('target-stage').waitFor({ state: 'detached' });
      await click('session-close');
      await get('session-camera').waitFor({ state: 'detached' });
      assert.deepEqual(errors, []);
      console.log(
        'Six moving screens, pause and one retake with synthetic recorder and decoded observations. One open and one full calibration.',
      );
    } else {
      const key = await get('fixture-run').innerText();
      assert.match(key, /^clinic-/);
      const fullCount = (await read()).dots.length;
      assert.equal(fullCount, stress ? 24 : 15);
      for (let test = 1; test < 6; test++) {
        await click('fixture-run');
        await act('Bài tiếp theo');
        await act('Đồng ý và kiểm tra nhanh');
        await get('gaze-target').waitFor();
        await act('Tiếp tục');
        assert.equal(await get('fixture-run').innerText(), key);
        console.log('Reused after check before test', test + 1);
      }
      const result = await read();
      assert.equal(result.opened.length, 1);
      assert.equal(result.closed, 0);
      assert.deepEqual(
        result.dots.slice(fullCount),
        Array.from({ length: 5 }, () => ['fit-1-1', 'check-0-0', 'check-0-1']).flat(),
      );
      assert.deepEqual(result.files, []);
      assert.deepEqual(errors, []);
      console.log(
        'Android calibration passed with 14 dots, 5 three-dot checks and the same model and camera. Synthetic inputs only.',
      );
      await click('fixture-run');
      await set({ drift: true });
      await act('Đo lại');
      await act('Đồng ý và kiểm tra nhanh');
      await get('gaze-target').waitFor();
      await get('capture-start').waitFor({ timeout: 20000 });
      assert.match(await page.locator('body').innerText(), /Vị trí đã thay đổi/);
      assert.equal(await get('fixture-run').count(), 0);
      assert.equal((await read()).opened.length, 1);
      await act('Đóng camera');
      await page.waitForFunction(() => window.lab.closed > 0);
      await get('session-camera').waitFor({ state: 'detached' });
      for (const fault of [
        'cancel',
        'background',
        'multiple-faces',
        'changed-source',
        'clock',
        'frozen-camera',
      ]) {
        await open(false);
        if (fault === 'cancel') {
          await page.waitForFunction(() => window.lab.recorded === 1);
          await click('target-stage-cancel');
        } else if (fault === 'background') {
          await page.evaluate(() =>
            window.dispatchEvent(new CustomEvent('stage', { detail: 'background' })),
          );
        } else if (fault === 'changed-source') await set({ changed: true });
        else if (fault === 'clock')
          await page.evaluate(() => {
            const now = Date.now;
            Date.now = () => now() - 2000;
          });
        else await set({ signal: fault });
        await page.waitForFunction(() => window.lab.closed > 0 && !window.lab.files.length);
        await get('target-stage').waitFor({ state: 'detached' });
        const count = (await read()).recorded;
        await set({ signal: 'face' });
        await page.waitForTimeout(1200);
        assert.equal((await read()).recorded, count);
        assert.deepEqual((await read()).dots, []);
        assert.equal(await get('fixture-run').count(), 0);
        if (fault === 'multiple-faces')
          assert.match(await page.locator('body').innerText(), /Có nhiều người/);
        console.log('Stopped and removed temporary files after', fault);
      }
      await open(false);
      await set({ bad: 6 });
      await page.getByRole('button', { name: 'Tiếp tục', exact: true }).waitFor({ timeout: 55000 });
      assert.deepEqual((await read()).dots.slice(6), ['fit-2-0', 'fit-2-0', 'fit-2-1', 'fit-2-2']);
      await act('Tiếp tục');
      assert.equal(await get('fixture-run').innerText(), 'relative');
      console.log('Short alignment kept its first six dots');
      await open();
      await set({ drift: true });
      await page.waitForFunction(() => window.lab.dots.length === 14, null, { timeout: 65000 });
      await set({ signal: 'no-face' });
      await get('retry-alignment').waitFor();
      await page.waitForTimeout(1250);
      assert.equal(await get('relative-trial').count(), 0);
      assert.equal(await get('fixture-run').count(), 0);
      await set({ signal: 'face' });
      await get('relative-trial').waitFor();
      assert.equal(await get('fixture-run').count(), 0);
      await click('relative-trial');
      await act('Tiếp tục');
      assert.equal(await get('fixture-run').innerText(), 'relative');
      assert.deepEqual((await read()).files, []);
      assert.deepEqual(errors, []);
      console.log(
        'Drift blocked screen coordinates. Explicit relative choice only after reacquisition.',
      );
    }
  }
} catch (e) {
  console.error((await page.locator('body').innerText()).slice(-730));
  const debug = await read();
  console.error(JSON.stringify(debug)?.slice(-650));
  throw e;
} finally {
  await browser.close();
}
