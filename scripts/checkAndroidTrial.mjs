// Test-only bridges deliver observations to the real clinician navigation,
// result review, storage and report code. No device, camera or account access.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import { androidDocument, androidUiAssets } from './androidUiFixture.mjs';
const output = 'artifacts/browser/android-trial';
await mkdir(output, { recursive: true });
const inputs = `
const trace=['left','right'].map(eyeSide=>({eyeSide,points:Array.from({length:32},(_,i)=>({tMs:i*33,x:Math.sin(i)*.1+.5,y:.5}))}));
const signal={observedFrames:300,observedMs:9750};
const nativeSource={lens:'FRONT',requestedMin:15,requestedMax:30,analysedHz:29.97,analysedFrames:300,coordinates:'relative'};
const payload={trace,signal,fps:29.97,durationMs:10010,nativeSource,npcCm:null,npcMarked:false};
const validate=mode=>{if(mode?.fpsMax!==30||mode?.fpsMin!==15)throw Error('Alignment mode lost');};
`;
const assets = await androidUiAssets({
  overrides: {
    '../screens/CalibrationScreen': `export default function Camera({onClinicalComplete}){
 return <button data-testid="fixture-align" onClick={()=>onClinicalComplete({points:9,frames:540,recordedAt:new Date().toISOString()},{label:'test',lensFacing:'FRONT',fpsMin:15,fpsMax:30})}>Test alignment</button>}`,
    '../screens/StimulusScreen':
      inputs +
      `
export default function Run({onComplete,trialMode}){validate(trialMode);
 const rows=[{id:'relative-follow',unit:'ratio',label:'Relative',value:'0.71',source:'relative',flag:'green'}];
 return <button data-testid="fixture-run" onClick={()=>onComplete({pursuit:[],saccades:[],status:'INVALID'},[],{...payload,relative:{signal,trace,rows}})}>Test core</button>
}`,
    './ExtendedRun':
      inputs +
      `
export default function Run({testId,onDone,trialMode}){validate(trialMode);
 const rows=testId==='npc'?[{id:'npc',label:'NPC',value:'—',unit:'cm',flag:'green'}]:[];
 return <button data-testid="fixture-run" onClick={()=>onDone({...payload,testId,quality:'RECORDED',rows})}>Test extended</button>
}`,
    'expo-print': `export const printAsync=async({html})=>{window.lab.exports.push(html)};export const printToFileAsync=printAsync;`,
  },
});
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.setDefaultTimeout(7000);
const get = (id) => page.getByTestId(id),
  click = (id) => get(id).click(),
  button = (name) => page.getByRole('button', { name, exact: typeof name === 'string' }).first();
const act = (name) => button(name).click();
const shot = (name) => page.screenshot({ path: output + '/' + name + '.png' });
const saved = () => page.evaluate(() => window.data.sessions.filter((s) => s.trial));
async function run(name) {
  await act('Đồng ý và căn mắt');
  await click('fixture-align');
  await act('Tiếp tục');
  await click('fixture-run');
  await page.waitForFunction(() => !document.querySelector('[data-testid=fixture-run]'));
  if (name) await shot(name);
}
async function pdf(name) {
  const before = await page.evaluate(() => window.lab.exports.length);
  await act('Xuất PDF');
  await page.waitForFunction((n) => window.lab.exports.length === n + 1, before);
  const html = await page.evaluate(() => window.lab.exports.at(-1));
  assert.match(html, /Thử nghiệm/);
  assert.match(html, /29.97 FPS/);
  assert.doesNotMatch(html, /Tham chiếu|>Tốt<|>Đạt<|>Không đạt<|private-front|\.mp4/);
  const doc = await browser.newPage();
  await doc.setContent(html);
  await doc.pdf({ path: output + '/' + name + '.pdf', format: 'A4', printBackground: true });
  await doc.close();
}
try {
  await page.route('**/*', (route) => {
    errors.push('unexpected network');
    return route.abort();
  });
  await page.setContent(
    androidDocument(assets, {
      lang: 'vi',
      demo: true,
      fixtureSettings: {
        lastCalibration: { points: 14, frames: 12, recordedAt: '2025-01-01T00:00:00Z' },
      },
    }),
  );
  await get('home-camera').waitFor();
  assert.ok(!(await page.evaluate(() => window.data.settingsByUid.test.demoMode)));
  await shot('home');
  await click('home-camera');
  await click('trial-test-smooth-pursuit');
  await shot('setup');
  await act(/Hướng dẫn \(1\)/);
  await run('pursuit');
  await act('Lưu kết quả');
  await page.waitForFunction(() => window.data.sessions.some((r) => r.trial));
  const first = (await saved())[0];
  assert.equal(first.patientId, null);
  assert.equal(first.quality, 'RECORDED');
  assert.equal(first.rows[0].flag, 'unscored');
  await pdf('trial');
  await act('Xong');
  await click('home-history');
  await get('history-id').fill('zzzzzzzz');
  assert.equal(await get('session-row').count(), 0);
  await get('history-id').fill(first.id.slice(-8).toUpperCase());
  assert.equal(await get('session-row').count(), 1);
  await get('session-row').first().click();
  await pdf('reopened');
  await click('page-back');
  await click('page-back');
  await click('home-records');
  await get('patient-row').filter({ hasText: 'MA-026' }).click();
  await click('patient-details');
  for (let i = 0; i < 2; i++) {
    await act('Đo thử với hồ sơ này');
    await click('trial-test-npc');
    await act(/Hướng dẫn \(1\)/);
    await run();
    const ruler = page.getByRole('textbox').first();
    await ruler.fill('4,' + (i + 6));
    await act('Lưu kết quả');
    await page.waitForFunction(
      (count) => window.data.sessions.filter((r) => r.trial).length === count,
      2 + i,
    );
    await pdf('npc');
    await act('Xong');
  }
  const named = (await saved()).filter((s) => s.patientId === 'item-1');
  assert.deepEqual(
    named.map((s) => s.npcCm),
    [4.6, 4.7],
  );
  assert.notEqual(named[0].id, named[1].id);
  await act('Đo thử với hồ sơ này');
  await click('trial-set');
  await act(/Hướng dẫn \(6\)/);
  for (let i = 0; i < 6; i++) {
    await run();
    if (i < 5) await act('Bài tiếp theo');
  }
  await shot('set');
  await act('Lưu bộ đo');
  await page.waitForFunction(() => window.data.sessions.filter((s) => s.trial).length === 9);
  await pdf('battery');
  assert.ok(
    (await saved()).every((s) => s.trial === 'android-v1' && s.quality === 'RECORDED' && !s.clip),
  );
  assert.equal(
    await page.evaluate(() => window.data.settingsByUid.test.lastCalibration.frames),
    12,
  );
  assert.deepEqual(errors, []);
  console.log(
    'Android trial UI passed for an upgraded account, anonymous, two named NPC records, history, all six tests and PDF. Synthetic callbacks only.',
  );
} catch (e) {
  console.error(errors, (await page.locator('body').innerText()).slice(0, 650));
  await shot('failure');
  throw e;
} finally {
  await browser.close();
}
