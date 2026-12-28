import { readFile } from 'node:fs/promises';
import { androidBundle, fixture } from './androidFixture.mjs';

// No credentials, native bridge, device files, backend or browser camera.
// Reuse the real React Native screens, chart selectors, permissions and locks.
const render = `
  import {createRoot} from 'react-dom/client';
  import {AuthFlow} from './src/ui/auth/AuthFlow';
  import {emptyVault,defaultSettings} from './src/clinic/types';
  import {brandPaths} from './src/clinic/design';
  const vi=window.lang==='vi';
  const data=emptyVault();
  const stamp='2026-01-08T08:30:00Z';
  const admin=!!window.admin;
  const user={uid:'test',email:'review@example.invalid',name:'An Bình',workplace:'',specialty:'',role:admin?'admin':'clinician'};
  data.profiles=[user,{...user,uid:'other',email:'other@example.invalid',name:'Hà An',role:admin?'clinician':'admin'}];
  data.settingsByUid.test={...defaultSettings(),language:window.lang,tutorialSeen:!window.firstRun,demoMode:!!window.demo};
  const patient = (name,externalId,birthDate,i)=>({
    id:'item-'+i,name,externalId,birthDate,ownerUid:'test',createdAt:stamp,updatedAt:stamp,deletedAt:null,
    sex:i%3===0?'male':'female', notes:i===1?(vi?'Hồ sơ mẫu để kiểm tra giao diện.':'Fictional record for interface review.'):'',
  });
  data.patients=[
    patient('Minh Anh','MA-025','1984-08-13',0),
    patient('Minh Anh','MA-026','1992-05-18',1),
    patient('Ngọc Hà','','1990-12-24',2),
    patient('Quang Minh','QM-014','1988-09-30',3),
    patient('Thảo Vy','TV-089','1997-03-16',4),
    patient('Trần Nguyễn Hoàng Phương Thảo','PT-090','1990-01-26',5),
    patient('Tuấn Kiệt','TK-082','1981-12-04',6),
    patient('Xuân Mai','XM-062','1994-07-14',7),
    patient('Yến Nhi','YN-094','1998-04-22',8),
    {...patient('Minh Anh','MA-028','1982-10-24',9),ownerUid:'other'},
    {...patient('Hồng An','HA-039','1989-04-24',10),deletedAt:new Date().toISOString()},
  ];
  const session={id:'old',ownerUid:'test',patientId:'item-1',testId:'smooth-pursuit',createdAt:stamp,quality:'GOOD_DATA',
    trace:[],rows:[{id:'gain',label:'do-not-display',value:'98491',unit:'ratio',flag:'high'}],
    clinicianNote:vi?'Ghi chú mẫu của Minh Anh, mã MA-026.':'Example note for Minh Anh, ID MA-026.',
    fps:240,durationMs:10000,npcCm:null,deviceModel:'fixture'};
  data.sessions=[session,{...session,id:'anon',patientId:null,testId:'horizontal-saccades',
    clinicianNote:vi?'Ghi chú ẩn danh đã lưu trên máy.':'Anonymous note kept on this device.'}];
  if(window.emptyRecords){data.patients=[];data.sessions=[]}
  data.audit=[{uid:'test',action:'login',at:stamp,detail:''}];
  window.data=data;
  window.old=JSON.stringify(data.sessions);
  window.brandPaths=brandPaths;
  window.lab.grant=!window.deny;
  window.lab.variant=window.rehearsal?'rehearsal':'normal';
  const root=createRoot(document.querySelector('main'));
  const redraw=()=>root.render(<AuthFlow/>);
  const gate=(status)=>{window.auth.gate={status};redraw()};
  window.formError=(error)=>{window.auth.error=error;redraw()};
  window.switchUser=uid=>{
    const actor=window.data.profiles.find(item=>item.uid===uid);
    Object.assign(window.auth,{uid,email:actor.email});
    gate('ready');
  };
  const hideOffer=()=>{window.auth.biometricOfferVisible=false;redraw()};
  Object.assign(window.auth,{
    login:()=>gate('ready'),register:()=>gate('ready'),sendReset:()=>gate('ready'),
    biometricOfferVisible:!!window.offer, enableBiometric:hideOffer,dismissBiometricPrompt:hideOffer,
    unlockWithBiometric:()=>gate('ready'),
    logout:()=>gate('signed-out'),clearMessages:()=>window.formError(null),
    changeLanguage:(lang)=>{window.auth.language=lang;window.data.settingsByUid[window.auth.uid].language=lang;redraw()},
  });
  gate(window.signedOut?'signed-out':window.quickUnlock?'biometric-lock':'ready');
`;

export async function androidUiAssets() {
  const fonts = await Promise.all(
    ['400Regular', '600SemiBold', '700Bold'].map(async (weight) => {
      const dir = 'node_modules/@expo-google-fonts/be-vietnam-pro/' + weight;
      const file = await readFile(dir + '/BeVietnamPro_' + weight + '.ttf');
      return (
        '@font-face{font-family:Vietnam' +
        weight.slice(3) +
        ';src:url(data:font/ttf;base64,' +
        file.toString('base64') +
        ') format("truetype");}'
      );
    }),
  );
  const script = await androidBundle(render, {
    './FeedbackDialog': `
      import { Text, Pressable, View } from 'react-native';
      export default function Feedback({onClose,lang}){
        const vi=lang==='vi';return <View>
        <Text>{vi?'Bản xem thử không gửi phản hồi.':'Feedback is offline in preview.'}</Text>
        <Pressable style={{minHeight:48}} accessibilityRole="button" onPress={onClose}><Text>{vi?'Đóng':'Close'}</Text></Pressable>
        </View>
      }`,
    '../../clinic/sampleBackup': `
      export const backUpSample=async()=>{},restoreSample=async()=>null;`,
  });
  return { fonts: fonts.join(''), script: fixture + '\n' + script };
}

export function androidDocument(assets, options = {}) {
  const setup = JSON.stringify({ lang: 'vi', ...options }).replaceAll('<', '\\u003c');
  const script = ('Object.assign(window,' + setup + ');\n' + assets.script).replaceAll(
    '</script',
    '<\\/script',
  );
  return (
    '<!doctype html><html lang="' +
    (options.lang === 'en' ? 'en' : 'vi') +
    '"><head>' +
    '<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; font-src data:; img-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'\">" +
    '<title>Vestibular Screening Aid · Android</title><style>' +
    assets.fonts +
    'body{margin:0;background:#f4f8f8}main{height:100dvh;display:flex;flex-direction:column}' +
    ':focus-visible{outline:3px solid #2852af!important;outline-offset:-3px}' +
    '</style></head><body><main></main><script>' +
    script +
    '</script></body></html>'
  );
}
