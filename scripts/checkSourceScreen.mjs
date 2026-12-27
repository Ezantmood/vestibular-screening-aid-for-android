import { strict as assert } from 'node:assert';
import { build } from 'esbuild';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

// Exercise the real React components, capture hook, mode selection and
// timing auditor. This isolated page never opens a camera or a real chart.
const stubs = new Map([
  [
    'react-native',
    `
    import * as rn from 'react-native-web';
    export * from 'react-native-web';
    export const Platform={...rn.Platform,OS:'android'};
    export const AppState={currentState:'active',addEventListener:(_type,fn)=>{
      const handle=(e)=>{ AppState.currentState=e.detail;fn(e.detail); };
      window.addEventListener('stage',handle);
      return {remove:()=>window.removeEventListener('stage',handle)};
    }};
    export const BackHandler={addEventListener:(_type,fn)=>{
      window.addEventListener('goback',fn);
      return {remove:()=>window.removeEventListener('goback',fn)};
    }};
    export const PermissionsAndroid={PERMISSIONS:{CAMERA:'camera'},RESULTS:{GRANTED:'granted'},request:async()=>{
      window.lab.permissions++;return window.lab.grant?'granted':'denied';
    }};
  `,
  ],
  ['expo', `export const requireOptionalNativeModule=name=>window.modules[name]??null;`],
  ['expo-modules-core', `export const requireNativeViewManager=()=>()=>null;`],
  ['expo-audio', `export const useAudioPlayer=()=>({});`],
  ['expo-constants', `export default {deviceName:'fixture'};`],
  [
    'expo-print',
    `export const printAsync=()=>{throw Error('print blocked')},printToFileAsync=printAsync;`,
  ],
  [
    'expo-sharing',
    `export const shareAsync=()=>{throw Error('share blocked')},isAvailableAsync=shareAsync;`,
  ],
  [
    'expo-file-system',
    `
    export const Paths={cache:'file:///private/cache'};
    export class Directory{
      constructor(root,dir){this.uri=root+'/'+dir+'/';}
      get exists(){return this.list().length>0}
      list(){return window.lab.files.filter(path=>path.startsWith(this.uri)).map(path=>new File(path));}
    }
    export class File{
      constructor(path){this.path=this.uri=path;this.name=path.split('/').at(-1);}
      get exists(){return window.lab.files.includes(this.path);}
      delete(){if(window.lab.deleteError)throw Error('storage');window.lab.files=window.lab.files.filter(p=>p!==this.path);}
    }
  `,
  ],
  [
    'react-native-svg',
    `export default 'svg';export const Rect='rect',Circle='circle',Path='path',G='g',Line='line';`,
  ],
  ['lucide-react-native', `export * from 'lucide-react';`],
  ['../../auth/AuthProvider', `export const useAuth=()=>window.auth;`],
  [
    '../../clinic/logoFile',
    `export const clinicLogoDataUri=async()=>null,pickAndSaveClinicLogo=async()=>false,removeClinicLogo=async()=>{};`,
  ],
  [
    '../../clinic/vault',
    `export const audit=()=>{},deleteRecordingFile=()=>{},wipeClinicalData=()=>{throw Error('wipe')};
  export const updateVault=async(fn)=>{const next=structuredClone(window.data);fn(next);window.data=next;return next;};`,
  ],
  [
    '../../clinic/sampleBackup',
    `export const backUpSample=()=>{throw Error('sample')},restoreSample=backUpSample;`,
  ],
  ...[
    './FeedbackDialog',
    './RecordingReview',
    './ExtendedRun',
    '../screens/CalibrationScreen',
    '../screens/StimulusScreen',
  ].map((name) => [name, "export default function Blocked(){throw Error('unverified route')}"]),
]);
const fixture = `
window.lab={permissions:0,grant:true,opened:[],recorded:0,closed:0,inspected:0,files:[],exports:[],variant:'normal'};
const lab=window.lab;
const front={cameraId:'private-front',lensFacing:'FRONT',width:1920,height:1080,fpsMin:120,fpsMax:120};
const rear={cameraId:'private-rear',lensFacing:'BACK',width:1280,height:720,fpsMin:240,fpsMax:240};
const ids=Array.from({length:2401},(_,i)=>i);
const pts=ids.map(i=>Math.floor(i*1000000/240));
const start=10000000000;
const sensor=pts.map(t=>start+t*1000);
let release=null;
window.modules={
  ExpoCamera2Probe:{getCameraCapabilities:async()=>[front,rear].map(m=>({
    ...m,sensorOrientation:90,constrainedHighSpeedVideoSupported:true,
    highSpeedVideoSizes:[{width:m.width,height:m.height,
      fpsRanges:[{min:lab.variant==='variable'?30:m.fpsMin,max:m.fpsMax}]}],
  }))},
  ExpoCamera2HighSpeed:{
    openPreviewCamera:async(id,w,h,min,max,temp)=>{
      if(!temp||!lab.grant)throw Error('forbidden');
      lab.opened.push([id,w,h,min,max]);
      return {...(lab.variant==='changed'||id===front.cameraId?front:rear),sessionState:'CONFIGURED',previewActive:true,error:null};
    },
    interruptSourceCheck:async()=>{lab.interrupts=(lab.interrupts??0)+1;release?.();return true;},
    getPreviewState:async()=>{
      if(lab.variant==='missing')throw Error('disconnected');
      return {...((lab.opened.at(-1)[0]===front.cameraId || lab.variant==='switch')?front:rear),
        owner:'preview',recording:false,state:'PREVIEW',previewActive:lab.variant!=='stale',
        previewSurfaceValid:lab.variant!=='detached'};
    },
    setEyeAnalysisKeepAwake:async()=>true,
    closePreviewCamera:async()=>{lab.closed++;return true},
    startFraming:async()=>true,stopFraming:async()=>true,
    stopPreviewRecording:async()=>{release?.();return {recording:false};},
    startPreviewRecording:async()=>{throw Error('Trial recorder must never run')},
    startSourceRecording:async()=>{
      if(lab.opened.at(-1)[0]!==rear.cameraId)throw Error('wrong source');
      if(lab.variant==='recorder-error')throw Error('recorder failure');
      lab.recorded++;
      const path='/private/cache/highspeed/preview_clinic-rear_1280x720_240fps_123.mp4';
      lab.files.push('file://'+path);
      const manualStop=['manual','background'].includes(lab.variant);
      if(manualStop)await new Promise(r=>{release=r});
      return {...rear,testStartNs:start,testEndNs:start+1e10,sensorClock:'realtime',callbackArrivalNs:sensor,missingSensorTimestamps:0,
        sensorTimestampsNs:sensor,frameNumbers:ids,manualStop,sessionState:'CONFIGURED',previewActive:false,recordingStatus:'SUCCESS',
        filePath:path,fileSizeBytes:23456,extractorSampleCount:pts.length,extractorDurationUs:1e7,error:null};
    },
    exportTechnicalReport:async payload=>{
      if(lab.files.length)throw Error('No export with pending file');
      window.dispatchEvent(new CustomEvent('stage',{detail:'background'}));
      lab.exports.push(JSON.parse(payload));
      window.dispatchEvent(new CustomEvent('stage',{detail:'active'}));return true;
    },
  },
  ExpoFramePipeline:{cancelSourceInspection:async()=>{lab.cancels=(lab.cancels??0)+1;return true;},measurementVersion:'eye-contour-pupil-v11',analyzeVideoFile:async()=>{throw Error('debug route')},inspectSourceSample:async(filePath,angle)=>{
    lab.inspected++;if(lab.variant==='decode-error')throw Error('decode /private/never-render');
    if(['delay','background-decode'].includes(lab.variant))await new Promise(r=>{window.finishInspect=r});
    return {
      filePath,fileSizeBytes:23456,width:1280,height:720,requestedFaceRotation:angle,
      encodedPtsUs:pts,decodedPtsUs:pts,encodedSampleCount:pts.length,decodedFrameCount:pts.length,
      encodedFirstPtsUs:0,encodedLastPtsUs:pts.at(-1),decodedFirstPtsUs:0,decodedLastPtsUs:pts.at(-1),
      encodedDurationUs:1e7,decodedDurationUs:1e7,frameMad:ids.slice(1).map(i=>i===75?0:4),nearDuplicateThresholdMad:1.5,nearDuplicateCount:1,
      faceSamples:[],faceDetectorStatus:'UNAVAILABLE',savedFramePaths:[],savedCropPaths:[],warnings:[],error:null,
      duplicatePtsCount:0,nonMonotonicPtsCount:0,largeGapCount:0,largeGapThresholdUs:6250
    };
  }},
};
window.auth={uid:'test',email:'review@example.invalid',language:window.lang,startedAtMs:null};
`;
const bundle = await build({
  stdin: {
    contents: `
  import {createRoot} from 'react-dom/client';
  import ClinicApp from './src/ui/clinic/ClinicApp';
  import {emptyVault,defaultSettings} from './src/clinic/types';
  const data=emptyVault();
  data.settingsByUid.test={...defaultSettings(),language:window.lang,tutorialSeen:true,demoMode:!!window.demo};
  data.sessions=[{id:'r',ownerUid:'test',patientId:null,testId:'smooth-pursuit',createdAt:'2026-01-01T00:00:00Z',
    quality:'GOOD_DATA',trace:[],rows:[{id:'gain',label:'do-not-display',value:'98491',unit:'ratio',flag:'high'}],
    clinicianNote:'Fictional note stays',fps:240,durationMs:10000,npcCm:null,deviceModel:'fixture'}];
  window.data=data;window.old=JSON.stringify(data.sessions);
  createRoot(document.querySelector('main')).render(<ClinicApp/>);
  `,
    loader: 'tsx',
    resolveDir: process.cwd(),
  },
  bundle: true,
  write: false,
  jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"', __DEV__: 'false' },
  loader: { '.wav': 'empty' },
  plugins: [
    {
      name: 'isolated-android',
      setup(builder) {
        builder.onResolve({ filter: /.*/ }, ({ path, importer }) =>
          stubs.has(path) && !importer.includes('node_modules/')
            ? { path, namespace: 'isolated' }
            : undefined,
        );
        builder.onLoad({ filter: /.*/, namespace: 'isolated' }, ({ path }) => ({
          contents: stubs.get(path),
          resolveDir: process.cwd(),
        }));
      },
    },
  ],
});
const root = resolve('artifacts/browser/source-check');
await mkdir(root, { recursive: true });
const browser = await chromium.launch({ timeout: 120000 });
try {
  for (const lang of ['en', 'vi', 'demo']) {
    const vi = lang === 'vi';
    const page = await browser.newPage({
      viewport: vi ? { width: 320, height: 640 } : { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    page.setDefaultTimeout(18000);
    const errors = [],
      requests = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.route('**/*', (route) => {
      requests.push(route.request().url());
      return route.abort();
    });
    const get = (id) => page.getByTestId(id),
      click = (id) => get(id).click();
    const read = () => page.evaluate(() => window.lab);
    const variant = (name) =>
      page.evaluate((v) => {
        window.lab.variant = v;
      }, name);
    const fullyVisible = async (id) => {
      const button = get(id);
      await button.waitFor();
      const rect = await button.boundingBox();
      const size = page.viewportSize();
      assert.ok(
        rect &&
          rect.height >= 44 &&
          rect.y >= 0 &&
          rect.y + rect.height <= size.height + 1 &&
          rect.x >= 0 &&
          rect.x + rect.width <= size.width + 1,
        id + ' outside ' + JSON.stringify(size) + ': ' + JSON.stringify(rect),
      );
    };
    const assertSafe = async () => {
      assert.deepEqual(errors, []);
      assert.deepEqual(requests, []);
      assert.ok(await page.evaluate(() => window.old === JSON.stringify(window.data.sessions)));
      assert.doesNotMatch(
        await page.locator('body').innerText(),
        /98491|do-not-display|never-render|\.mp4|private-(front|rear)/,
      );
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      );
    };
    const enter = async () => {
      await page
        .getByRole('button', { name: vi ? 'Kiểm tra camera' : 'Camera check', exact: true })
        .click();
      await get('source-check').waitFor();
      await get('native-lock').waitFor();
      assert.doesNotMatch(
        await page.locator('body').innerText(),
        /review@example|Sign out|Đăng xuất/i,
      );
    };
    try {
      await page.setContent(
        '<meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0}main{display:flex;flex-direction:column;height:100dvh}</style><main></main>',
      );
      await page.evaluate(
        ({ lang, vi }) => {
          window.lang = vi ? 'vi' : 'en';
          window.demo = lang === 'demo';
        },
        { lang, vi },
      );
      await page.addScriptTag({ content: fixture });
      await page.addScriptTag({ content: bundle.outputFiles[0].text });
      await get('native-home-lock').waitFor();
      await assertSafe();
      if (lang !== 'demo') {
        await page
          .getByText(vi ? 'Chưa xác minh' : 'Unverified', { exact: false })
          .filter({ hasText: /\|/ })
          .first()
          .click();
        await get('native-legacy').waitFor();
        assert.match(await page.locator('body').innerText(), /Fictional note stays/);
        assert.equal(await page.getByRole('button', { name: /PDF|Share|Chia sẻ/ }).count(), 0);
        await assertSafe();
        await page
          .getByRole('button', { name: vi ? /Quay lại|Trở lại/ : /Back/ })
          .first()
          .click();
      }
      await enter();
      assert.equal((await read()).permissions, 0);
      await page.screenshot({ path: root + '/' + lang + '-start.png' });
      await page.evaluate(() => {
        window.lab.grant = false;
      });
      await click('source-rear');
      await page.getByText(vi ? /Cần cấp quyền/ : /permission is required/).waitFor();
      await page.evaluate(() => {
        window.lab.grant = true;
      });
      await variant('variable');
      await click('source-rear');
      await page.getByText(vi ? /Không xác định được/ : /Cannot identify/).waitFor();
      assert.equal((await read()).opened.length, 0);
      await variant('normal');
      await click('source-front');
      await page.getByText(vi ? /Camera trước\. Chỉ/ : /Front camera\. Align/).waitFor();
      await page.waitForFunction(() => window.lab.opened.length === 1);
      assert.equal(await get('capture-start').count(), 0);
      assert.equal((await read()).recorded, 0);
      await page.evaluate(() =>
        window.dispatchEvent(new CustomEvent('stage', { detail: 'background' })),
      );
      await page.evaluate(() =>
        window.dispatchEvent(new CustomEvent('stage', { detail: 'active' })),
      );
      await get('source-rear').waitFor();
      assert.equal((await read()).opened.length, 1);
      await variant('changed');
      await click('source-rear');
      await page.waitForFunction(() => window.lab.opened.length === 2);
      await get('source-close').waitFor();
      assert.equal(await get('capture-start').count(), 0);
      await click('source-close');
      if (lang === 'en') {
        for (const reason of ['switch', 'detached', 'missing', 'stale']) {
          await variant('normal');
          await click('source-rear');
          await get('capture-start').waitFor();
          await variant(reason);
          await page.getByText(/disconnected or changed/).waitFor();
          await get('source-rear').waitFor();
          assert.equal(await get('capture-start').count(), 0);
          assert.equal((await read()).recorded, 0);
        }
        await variant('normal');
        await click('source-rear');
        await click('capture-start');
        await get('capture-stop').waitFor();
        await variant('switch');
        await get('source-rear').waitFor();
        assert.equal((await read()).recorded, 0);
      }
      await variant('normal');
      await click('source-rear');
      await get('capture-start').waitFor();
      await fullyVisible('source-close');
      await fullyVisible('capture-start');
      await assertSafe();
      await page.screenshot({ path: root + '/' + lang + '-rear.png' });
      assert.equal((await read()).recorded, 0);
      if (vi)
        await page.addStyleTag({
          content: '[dir="auto"]{font-size:29px!important;line-height:36px!important}',
        });
      await fullyVisible('capture-start');
      await fullyVisible('source-close');
      await click('capture-start');
      await fullyVisible('capture-stop');
      assert.match(await get('capture-preview-box').innerText(), /^\s*[123]\s*$/);
      await page.screenshot({ path: root + '/' + lang + '-stop.png' });
      await click('capture-stop');
      await get('source-rear').waitFor();
      assert.equal((await read()).recorded, 0);
      if (lang === 'en') {
        for (const kind of [
          'manual',
          'background',
          'recorder-error',
          'decode-error',
          'delay',
          'background-decode',
        ]) {
          await variant(kind);
          await click('source-rear');
          await click('capture-start');
          if (kind === 'manual') {
            await page.waitForFunction(() => window.lab.files.length === 1);
            await get('source-recorder-status').waitFor();
            await fullyVisible('capture-stop');
            await click('capture-stop');
          }
          if (kind.startsWith('background')) {
            if (kind === 'background')
              await page.waitForFunction(() => window.lab.files.length === 1);
            else await get('source-discard').waitFor();
            const { interrupts: before, cancels } = await read();
            await page.evaluate(() =>
              window.dispatchEvent(new CustomEvent('stage', { detail: 'background' })),
            );
            await page.waitForFunction(() => window.lab.files.length === 0);
            assert.ok((await read()).interrupts > before);
            assert.ok((await read()).cancels > cancels);
            if (kind === 'background-decode') await page.evaluate(() => window.finishInspect());
            await page.evaluate(() =>
              window.dispatchEvent(new CustomEvent('stage', { detail: 'active' })),
            );
          }
          if (kind === 'delay') {
            await get('source-discard').waitFor();
            await click('source-discard');
            await page.waitForFunction(() => window.lab.files.length === 0);
            await page.evaluate(() => window.finishInspect());
            await enter();
          }
          await get('source-rear').waitFor();
          assert.equal(await get('source-results').count(), 0);
          assert.equal((await read()).files.length, 0);
          await assertSafe();
        }
      }
      await variant('normal');
      await click('source-rear');
      await click('capture-start');
      await get('source-results').waitFor();
      assert.equal((await read()).files.length, 0);
      assert.equal((await read()).exports.length, 0);
      await page.getByText(vi ? 'Thông tin kỹ thuật' : 'Timing details', { exact: true }).click();
      await click('source-save');
      await page.waitForFunction(() => window.lab.exports.length === 1);
      await page.getByText(vi ? /Đã lưu tệp số liệu/ : /Timing file saved/).waitFor();
      const {
        exports: [report],
      } = await read();
      assert.equal(report.webReceivedFps, null);
      assert.equal(report.measurementAllowed, false);
      assert.equal(report.lanAllowed, false);
      assert.equal(report.noRepeatFlags, false);
      assert.equal(report.nearDuplicateCandidates, 1);
      assert.doesNotMatch(
        JSON.stringify(report),
        /review@example|fixture|private|filePath|\buid\b|cameraId|data:|blob:|\.mp4/i,
      );
      await assertSafe();
      await page.screenshot({ path: root + '/' + lang + '-results.png' });
      if (lang === 'en') {
        await click('source-rear');
        await page.evaluate(() => {
          window.lab.deleteError = true;
        });
        await click('capture-start');
        await page.getByText(/Could not verify removal/).waitFor();
        assert.equal(await get('source-results').count(), 0);
        assert.equal(await get('source-save').count(), 0);
        assert.equal(await get('source-rear').count(), 0);
        assert.equal((await read()).files.length, 1);
        await click('source-back');
        await enter();
        const num = (await read()).opened.length;
        await click('source-rear');
        await page.getByText(/Could not verify removal/).waitFor();
        assert.equal((await read()).opened.length, num);
        await click('source-back');
        await page.evaluate(() => {
          window.lab.deleteError = false;
          window.lab.files.push('file:///private/cache/highspeed/retained.mp4');
        });
        await enter();
        await click('source-rear');
        await get('capture-start').waitFor();
        assert.deepEqual((await read()).files, ['file:///private/cache/highspeed/retained.mp4']);
        await click('source-close');
        await get('source-rear').waitFor();
      }
      await click('source-back');
      await get('native-home-lock').waitFor();
      await assertSafe();
      console.log(
        lang,
        'Android UI simulation passed. Locked measurements, permission, source selection, cancellation, local summary, prior records intact.',
      );
    } catch (e) {
      console.error(errors, (await page.locator('body').innerText()).slice(0, 600));
      throw e;
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}
