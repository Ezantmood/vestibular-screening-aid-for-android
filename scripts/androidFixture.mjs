// Exercise the real React components, capture hook, mode selection and
// timing auditor. This isolated page never opens a camera or a real chart.
import { build } from 'esbuild';

const stubs = new Map([
  [
    'react-native',
    `
    import * as rn from 'react-native-web';
    export * from 'react-native-web';
    export const Platform={...rn.Platform,OS:'android'};
    // React Native Web ignores the Android touch sound flag. Make it observable
    // on each control so the browser fixture can check the silent camera flow.
    export function Pressable({android_disableSound, dataSet, ...props}){
      return <rn.Pressable {...props} dataSet={{...dataSet,quiet:android_disableSound?'yes':'no'}}/>;
    }
    export function useWindowDimensions(){
      const dims=rn.useWindowDimensions();
      return {...dims,fontScale:window.fontScale??1};
    }
    export const StyleSheet={...rn.StyleSheet,create:rules=>{
      const scale=window.fontScale??1;
      if(scale===1)return rn.StyleSheet.create(rules);
      return rn.StyleSheet.create(Object.fromEntries(Object.entries(rules).map(([key,value])=>[
        key, {...value,...(value.fontSize?{fontSize:value.fontSize*scale}:{}),
          ...(value.lineHeight?{lineHeight:value.lineHeight*scale}:{})}
      ])));
    }};
    export const AccessibilityInfo={...rn.AccessibilityInfo,
      isReduceMotionEnabled:async()=>window.reducedMotion??window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      addEventListener:(type,fn)=>{
        const change=e=>fn(e.detail);
        window.addEventListener(type,change);
        return {remove:()=>window.removeEventListener(type,change)};
      },
    };
    export const AppState={currentState:'active',addEventListener:(_type,fn)=>{
      const handle=(e)=>{ AppState.currentState=e.detail;fn(e.detail); };
      window.addEventListener('stage',handle);
      return {remove:()=>window.removeEventListener('stage',handle)};
    }};
    export const BackHandler={addEventListener:(_type,fn)=>{
      window.addEventListener('goback',fn);
      return {remove:()=>window.removeEventListener('goback',fn)};
    }};
    export const PermissionsAndroid={PERMISSIONS:{CAMERA:'camera'},RESULTS:{GRANTED:'granted',NEVER_ASK_AGAIN:'blocked'},request:async()=>{
      window.lab.permissions++;return window.lab.grant?'granted':window.lab.blocked?'blocked':'denied';
    }};
  `,
  ],
  ['expo', `export const requireOptionalNativeModule=name=>window.modules[name]??null;`],
  [
    'expo-modules-core',
    `
    import {useEffect} from 'react';
    export const requireNativeViewManager=()=>function Preview({onFramingSample,mirrorPreview}){
      useEffect(()=>{
        window.lab.mirror=mirrorPreview;
        window.frame=sample=>onFramingSample({nativeEvent:sample});
        return ()=>{delete window.frame};
      },[mirrorPreview,onFramingSample]);
      return null;
    };
  `,
  ],
  ['../../../assets/navigate.wav', "module.exports='navigate'"],
  ['../../../assets/saved.wav', "module.exports='saved'"],
  [
    'expo-audio',
    `import {useMemo} from 'react';
    export const setAudioModeAsync=async mode=>{window.lab.audioMode=mode};
    export function useAudioPlayer(name){
      return useMemo(()=>({
        get currentStatus(){return {isLoaded:!window.lab.audioUnavailable}},
        muted:false,
        async seekTo(){
          if(window.lab.deferSound){
            window.lab.deferSound=false;
            await new Promise(done=>{window.lab.releaseSound=done});
          }
        },
        play(){
          if(window.lab.audioError||this.muted)throw Error('Playback failed');
          window.playCue?.(name);
          window.lab.played++;
          window.lab.cues.push(name);
        },
        pause(){window.stopCue?.();window.lab.stopped++;},
      }),[name]);
    }`,
  ],
  ['expo-crypto', "export const randomUUID=()=> 'preview-'+(++window.lab.tickets);"],
  [
    '../../clinic/feedbackInbox',
    `export async function sendFeedback(uid,ticket) {
      window.lab.ticket=ticket.id;
      if(window.lab.offline)throw Error('Offline');
      window.lab.sent++;
    }`,
  ],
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
    `import {deleteTemporaryFile} from './src/camera/temporaryRecording';
    export const audit=()=>{},deleteRecordingFile=async path=>{try{deleteTemporaryFile(path)}catch{}};
  export async function wipeClinicalData(uid){
    if(!window.allowMockWipe||uid!==window.auth.uid)throw Error('wipe');
    await updateVault(draft=>{
      const owned=new Set(draft.patients.filter(row=>row.ownerUid===uid).map(row=>row.id));
      draft.patients=draft.patients.filter(row=>row.ownerUid!==uid);
      draft.sessions=draft.sessions.filter(row=>row.ownerUid!==uid&&!owned.has(row.patientId));
      draft.audit=draft.audit.filter(row=>row.uid!==uid);
      delete draft.settingsByUid[uid];
    });
    window.lab.wiped=true;
  }
  export const readVault=async()=>structuredClone(window.data);
  export const updateVault=async(fn)=>{
    if(window.lab.diskError) throw Error('fixture write failure');
    if(window.lab.pauseNextWrite){
      window.lab.pauseNextWrite=false;
      await new Promise(resolve=>{window.lab.resumeWrite=resolve});
    }
    const next=structuredClone(window.data);
    fn(next);
    window.data=next;
    return next;
  };`,
  ],
  [
    '../../clinic/sampleBackup',
    `export const backUpSample=()=>{throw Error('sample')},restoreSample=backUpSample;`,
  ],
  ...[
    './RecordingReview',
    './ExtendedRun',
    '../screens/CalibrationScreen',
    '../screens/StimulusScreen',
  ].map((name) => [name, "export default function Blocked(){throw Error('unverified route')}"]),
]);
export const fixture = `
window.lab={permissions:0,played:0,cues:[],stopped:0,tickets:0,sent:0,grant:true,opened:[],recorded:0,closed:0,inspected:0,files:[],exports:[],variant:'normal'};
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
    saveEyeAnalysis:async()=>{throw Error('Measurement must remain locked')},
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
      if(lab.variant==='rehearsal')await new Promise(r=>{release=r;setTimeout(r,10000)});
      return {...rear,testStartNs:start,testEndNs:start+1e10,sensorClock:'realtime',callbackArrivalNs:sensor,missingSensorTimestamps:0,
        sensorTimestampsNs:sensor,frameNumbers:ids,manualStop,sessionState:'CONFIGURED',previewActive:false,recordingStatus:'SUCCESS',
        filePath:path,fileSizeBytes:23456,extractorSampleCount:pts.length,extractorDurationUs:1e7,error:null};
    },
    exportTechnicalReport:async payload=>{
      if(lab.files.length)throw Error('No export with pending file');
      if(lab.variant==='export-error')throw Error('cannot write /private/never-render');
      if(lab.variant==='export-cancel')return false;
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
      encodedPtsUs:pts,decodedPtsUs:lab.variant==='incomplete'?[]:pts,encodedSampleCount:pts.length,decodedFrameCount:pts.length,
      encodedFirstPtsUs:0,encodedLastPtsUs:pts.at(-1),decodedFirstPtsUs:0,decodedLastPtsUs:pts.at(-1),
      encodedDurationUs:1e7,decodedDurationUs:1e7,frameMad:ids.slice(1).map(i=>i===75?0:4),nearDuplicateThresholdMad:1.5,nearDuplicateCount:1,
      faceSamples:[],faceDetectorStatus:'UNAVAILABLE',savedFramePaths:[],savedCropPaths:[],warnings:[],error:null,
      duplicatePtsCount:0,nonMonotonicPtsCount:0,largeGapCount:0,largeGapThresholdUs:6250
    };
  }},
};
window.auth={uid:'test',email:'review@example.invalid',language:window.lang,startedAtMs:null,
  gate:{status:'ready'},markActivity:()=>{},changeLanguage:(lang)=>{window.auth.language=lang;},
  logout:async()=>{},enableBiometric:async()=>{},dismissBiometricPrompt:async()=>{}};

`;
const defaultApp = `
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
  `;

export async function androidBundle(contents = defaultApp, overrides = {}) {
  const imports = new Map([...stubs, ...Object.entries(overrides)]);
  const bundle = await build({
    stdin: {
      contents,
      loader: 'tsx',
      resolveDir: process.cwd(),
    },
    bundle: true,
    minify: true,
    write: false,
    jsx: 'automatic',
    define: { global: 'globalThis', 'process.env.NODE_ENV': '"production"', __DEV__: 'false' },
    loader: { '.wav': 'empty' },
    plugins: [
      {
        name: 'isolated-android',
        setup(builder) {
          builder.onResolve({ filter: /.*/ }, ({ path, importer }) =>
            imports.has(path) && !importer.includes('node_modules/')
              ? { path, namespace: 'isolated' }
              : undefined,
          );
          builder.onLoad({ filter: /.*/, namespace: 'isolated' }, ({ path }) => ({
            contents: imports.get(path),
            loader: 'tsx',
            resolveDir: process.cwd(),
          }));
        },
      },
    ],
  });
  return bundle.outputFiles[0].text;
}
