import { readFile } from 'node:fs/promises';
import { androidBundle, fixture } from './androidFixture.mjs';

// No credentials, native bridge, device files, backend or browser camera.
// Reuse the real React Native screens, chart selectors, permissions and locks.
const records = `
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
  data.settingsByUid.test={...defaultSettings(),language:window.lang,tutorialSeen:!window.firstRun,demoMode:!!window.demo,...window.fixtureSettings};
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
  if(window.visitHistory){
    const examples=[
      ['horizontal-saccades','2026-01-07T06:12:00Z','',''],
      ['npc','2025-12-17T02:14:00Z','Đã xem minh họa NPC.','Reviewed the NPC illustration.'],
      ['vertical-saccades','2025-12-03T08:08:00Z','Ghi chú mẫu trước đây.\\nĐã đổi vị trí ghế.','Example note.\\nMoved the chair.'],
      ['anti-saccade','2025-11-09T07:37:00Z','',''],
      ['okn','2025-11-02T02:04:00Z','Đã đọc hướng dẫn.','Read the instructions.'],
      ['gaze-nystagmus','2025-10-30T01:10:00Z','',''],
      ['smooth-pursuit','2025-10-29T09:30:00Z','Buổi đầu dùng bộ minh họa.','First visit with illustrations.']
    ];
    examples.forEach(([testId,createdAt,vn,en],i)=>{
      data.sessions.push({...session,id:'old-'+i,testId,createdAt,clinicianNote:vi?vn:en,
        rows:[],quality:i%2?'POOR_DATA':'INVALID',fps:null,durationMs:null});
    });
    data.sessions.push({...session,id:'other-visit',patientId:'item-9',ownerUid:'other',
      clinicianNote:vi?'Ghi chú riêng của MA-028.':'Separate note for MA-028.'});
    data.patients[1].notes=vi?'Dùng bộ minh họa khi xem lại hướng dẫn.':'Use the illustrations when reviewing the guide.';
    data.patients[5].notes=vi?
      'Ghi chú mẫu dài để xem cách xuống dòng.\\nHồ sơ từng được sửa tên.\\nGiữ mã cũ khi tra cứu.\\nDòng cuối ghi chú hồ sơ.':
      'Sample note to review line breaks.\\nThe name was edited.\\nKeep the original ID.\\nEnd of the record note.';
    data.patients[10].deletedAt=new Date(Date.now()-28*86400000).toISOString();
  }
  if(window.emptyRecords){data.patients=[];data.sessions=[]}
  data.audit=[{uid:'test',action:'login',at:stamp,detail:''}];
  window.data=data;
  window.old=JSON.stringify(data.sessions);
  window.brandPaths=brandPaths;
  window.lab.grant=!window.deny;
  window.lab.variant=window.rehearsal?'rehearsal':'normal';
  const root=createRoot(document.querySelector('main'));
`;
const readyAccount = `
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
    login:()=>gate('ready'),
    biometricOfferVisible:!!window.offer, enableBiometric:hideOffer,dismissBiometricPrompt:hideOffer,
    unlockWithBiometric:()=>gate('ready'),
    logout:notice=>{window.auth.gate={status:'signed-out',notice};redraw()},clearMessages:()=>window.formError(null),
    changeLanguage:(lang)=>{window.auth.language=lang;window.data.settingsByUid[window.auth.uid].language=lang;redraw()},
  });
  gate(window.signedOut?'signed-out':window.quickUnlock?'biometric-lock':'ready');
`;

export async function androidUiAssets({ entry = readyAccount, overrides = {} } = {}) {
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
  const script = await androidBundle(records + entry, {
    '../../clinic/sampleBackup': `
      const samples=new Map();
      export const backUpSample=async uid=>{
        if(window.lab.offline)throw Error('Offline');
        samples.set(uid,{schema:1,pursuit:92,saccade:185});
      };
      export const restoreSample=async uid=>{
        if(window.lab.offline)throw Error('Offline');
        return samples.get(uid)??null;
      };`,
    '../../clinic/logoFile': `
      const logos=new Map();
      export const clinicLogoDataUri=async uid=>logos.get(uid)??null;
      export const pickAndSaveClinicLogo=async uid=>{
        if(window.lab.logoProblem)return window.lab.logoProblem;
        const svg='<svg xmlns="http://www.w3.org/2000/svg" width="78" height="78" viewBox="0 0 78 78"><rect width="78" height="78" rx="21" fill="#076960"/><path fill="#fff" d="M31 14h16v17h17v16H47v17H31V47H14V31h17z"/></svg>';
        logos.set(uid,'data:image/svg+xml;base64,'+btoa(svg));
        return 'saved';
      };
      export const removeClinicLogo=async uid=>{
        if(window.lab.removeLogoError)throw Error('Logo is busy');
        logos.delete(uid);
      };`,
    ...overrides,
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
    'input[data-testid^="auth-"]:focus-visible{outline:none!important}' +
    '[data-testid="access-content"] div:has(> input:focus-visible){box-shadow:inset 0 0 0 1px currentColor}' +
    '</style></head><body><main></main><script>' +
    script +
    '</script></body></html>'
  );
}
