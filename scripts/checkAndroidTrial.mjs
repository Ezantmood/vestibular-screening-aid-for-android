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
export default function Run({onComplete,onAnalysisFailure,trialMode}){validate(trialMode);
 if(window.lab.decodeFailure) return <button data-testid="fixture-run" onClick={()=>onAnalysisFailure({fps:29.97,durationMs:10010})}>Failed decode</button>;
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
    'expo-print': `export const printAsync=async({html})=>{
      if(window.lab.printError) throw Error('Printer unavailable');
      window.lab.exports.push(html);
    };
    export const printToFileAsync=async({html})=>{ window.lab.sharedHtml=html;return {uri:'fixture.pdf'} };`,
    'expo-sharing': `export const isAvailableAsync=async()=>true;
      export const shareAsync=async uri=>{window.lab.shared=uri};`,
  },
});
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.setDefaultTimeout(15000);
const get = (id) => page.getByTestId(id),
  click = (id) => get(id).click(),
  button = (name) => page.getByRole('button', { name, exact: typeof name === 'string' }).first();
const act = (name) => button(name).click();
const shot = (name) => page.screenshot({ path: output + '/' + name + '.png' });
const text = () => page.locator('body').innerText();
const exportsCount = () => page.evaluate(() => window.lab.exports.length);
const saved = () => page.evaluate(() => window.data.sessions.filter((s) => s.trial));
async function run(name) {
  await act('Đồng ý và căn mắt');
  await get('fixture-align').waitFor();
  assert.match(await text(), /Đo thử/);
  assert.doesNotMatch(await text(), /[•·●]/);
  await click('fixture-align');
  await act('Tiếp tục');
  await click('fixture-run');
  await page.waitForFunction(() => !document.querySelector('[data-testid=fixture-run]'));
  if (name) await shot(name);
}
async function pdf(name, action = 'Xuất PDF') {
  const before = await page.evaluate(() => window.lab.exports.length);
  await act(action);
  await page.waitForFunction((n) => window.lab.exports.length === n + 1, before);
  const html = await page.evaluate(() => window.lab.exports.at(-1));
  assert.match(html, /Thử nghiệm \| Không chấm điểm/);
  assert.doesNotMatch(html, /[•·●]/);
  for (const [, code] of html.matchAll(/Mã lượt ([a-z0-9-]{8})</gi)) {
    assert.ok((await saved()).some((entry) => entry.id.endsWith(code)));
    assert.ok(!(await text()).includes(code));
  }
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
  await shot('instructions');
  await run('pursuit');
  assert.match(await text(), /Theo đuổi đều \| Hai mắt/);
  assert.equal(await get('result-details').count(), 0);
  assert.doesNotMatch(await text(), /29.97|0.71|[•·●]/);
  assert.equal(await button('Xuất PDF').count(), 0);
  assert.equal(await button('Chia sẻ PDF').count(), 0);
  await click('result-toggle');
  assert.match(await get('result-details').innerText(), /29.97 FPS/);
  assert.match(await get('result-details').innerText(), /0.71/);
  assert.match(await get('result-details').innerText(), /Mắt trái/);
  await shot('details');
  await click('result-toggle');
  await page.getByRole('textbox').fill('Mẫu A');
  await page.evaluate(() => (window.lab.diskError = true));
  await act('Lưu và xuất PDF');
  await get('action-error').waitFor();
  assert.equal(await exportsCount(), 0);
  assert.equal((await saved()).length, 0);
  assert.equal(await page.getByRole('textbox').inputValue(), 'Mẫu A');
  await page.evaluate(() => (window.lab.diskError = false));
  await pdf('combined', 'Lưu và xuất PDF');
  await page.waitForFunction(() => window.data.sessions.some((r) => r.trial));
  const first = (await saved())[0];
  assert.equal(first.patientId, null);
  assert.equal(first.quality, 'RECORDED');
  assert.equal(first.rows[0].flag, 'unscored');
  assert.ok((await page.evaluate(() => window.lab.exports.at(-1))).includes(first.id.slice(-8)));
  await page.getByRole('textbox').fill('Mẫu B');
  assert.equal(await button('Xuất PDF').count(), 0);
  assert.equal(await button('Chia sẻ PDF').count(), 0);
  await act('Cập nhật ghi chú');
  await pdf('trial');
  assert.equal((await saved()).length, 1);
  assert.match(await page.evaluate(() => window.lab.exports.at(-1)), /Mẫu B/);
  await act('Chia sẻ PDF');
  await page.waitForFunction(() => window.lab.shared === 'fixture.pdf');
  assert.match(await page.evaluate(() => window.lab.sharedHtml), /Mẫu B/);
  await act('Xong');
  await click('home-history');
  await get('history-search').fill('zzzzzzzz');
  assert.equal(await get('session-row').count(), 0);
  await get('history-search').fill('theo đuổi');
  assert.equal(await get('session-row').count(), 1);
  assert.ok(!(await text()).includes(first.id.slice(-8)));
  await get('history-search').fill(first.id.slice(-8).toUpperCase());
  assert.equal(await get('session-row').count(), 1);
  await get('clear-reference').waitFor();
  assert.equal(await get('history-search').inputValue(), '');
  await shot('history');
  await get('session-row').first().click();
  assert.equal(await get('result-details').count(), 0);
  assert.match(await text(), /Mẫu B/);
  await pdf('reopened');
  const count = await exportsCount();
  await page.evaluate(() => {
    window.data = structuredClone(window.data);
    window.data.sessions.at(-1).clinicianNote = 'Changed';
  });
  await act('Xuất PDF');
  await get('action-error').waitFor();
  assert.equal(await exportsCount(), count);
  await page.evaluate(() => (window.data.sessions.at(-1).clinicianNote = 'Mẫu B'));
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
    await ruler.fill('41');
    assert.equal(await button('Lưu và xuất PDF').getAttribute('aria-disabled'), 'true');
    await ruler.fill('4,' + (i + 6));
    assert.match(await get('result-outcome').innerText(), new RegExp('4[.]' + (i + 6) + ' cm'));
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
  assert.doesNotMatch(await text(), /0.71|29.97 FPS/);
  await act(/Xem bài/);
  assert.equal(await get('result-details').count(), 0);
  await click('result-toggle');
  assert.match(await text(), /0.71/);
  await act('Quay lại');
  assert.equal(await button('Xuất PDF').count(), 0);
  await pdf('battery-combined', 'Lưu và xuất PDF');
  await page.waitForFunction(() => window.data.sessions.filter((s) => s.trial).length === 9);
  await pdf('battery');
  assert.ok(
    (await saved()).every((s) => s.trial === 'android-v1' && s.quality === 'RECORDED' && !s.clip),
  );
  assert.equal(
    await page.evaluate(() => window.data.settingsByUid.test.lastCalibration.frames),
    12,
  );
  const set = await page.evaluate(() => window.lab.exports.at(-1));
  for (const entry of (await saved()).slice(-6)) assert.ok(set.includes(entry.id.slice(-8)));
  await act('Đo lại');
  await page.evaluate(() => (window.lab.decodeFailure = true));
  await run();
  assert.equal(await button('Lưu bộ đo').count(), 0);
  assert.equal((await saved()).length, 9);
  await act('Xong');
  await click('page-back');
  await click('page-back');
  await click('home-camera');
  await click('trial-test-smooth-pursuit');
  await act(/Hướng dẫn \(1\)/);
  await run('failure-reason');
  assert.doesNotMatch(await text(), /Hai mắt/);
  assert.match(await get('result-outcome').innerText(), /chưa phân tích/);
  assert.doesNotMatch(await text(), /0.71|29.97 FPS/);
  await act('Lưu kết quả');
  await get('saved-notice').waitFor();
  assert.equal((await saved()).at(-1).quality, 'INVALID');
  await pdf('failed-trial');
  assert.doesNotMatch(await page.evaluate(() => window.lab.exports.at(-1)), /0.71|>Đạt</);
  await page.goto('about:blank');
  await page.setContent(androidDocument(assets, { lang: 'en' }));
  await click('home-camera');
  await click('trial-test-smooth-pursuit');
  await act(/Instructions/);
  await act('Agree and align eyes');
  await click('fixture-align');
  await act('Resume');
  await click('fixture-run');
  await get('result-outcome').waitFor();
  assert.match(await text(), /Unscored/);
  assert.doesNotMatch(await text(), /29.97 FPS|0.71|[•·●]/);
  await shot('pursuit-en');
  await act('View details');
  assert.match(await text(), /29.97 FPS/);
  await act('Hide details');
  await page.evaluate(() => (window.lab.printError = true));
  await act('Save and export PDF');
  await get('action-error').waitFor();
  assert.equal((await saved()).length, 1);
  await page.evaluate(() => (window.lab.printError = false));
  await act('Export PDF');
  await page.waitForFunction(() => window.lab.exports.length === 1);
  assert.equal((await saved()).length, 1);
  const english = await page.evaluate(() => window.lab.exports.at(-1));
  assert.match(english, /Experimental \| Unscored/);
  assert.match(english, /Trial ID /);
  const doc = await browser.newPage();
  await doc.setContent(english);
  await doc.pdf({ path: output + '/trial-en.pdf', format: 'A4', printBackground: true });
  await doc.close();
  await checkLiveStage();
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

// Mount the actual capture controls with a synthetic tracking state, independently
// of the test callbacks above. No camera, native overlay or medical data.
async function checkLiveStage() {
  const stageAssets = await androidUiAssets({
    entry: `
      import TargetStage,{trialStatus} from './src/ui/components/TargetStage';
      const camera={stage:'recording',elapsed:9.9,eyeStatus:'one',countdown:0};
      root.render(<TargetStage visible keepCameraVisible boardRef={{current:null}} boundsRef={{current:null}}
        target={{x:.5,y:.5}} size={{width:270,height:410}} message={trialStatus(window.lang,camera)}
        onLayout={()=>{}} onCancel={()=>window.lab.cancelled=true}
        onPause={()=>window.lab.paused=true} lang={window.lang}/>);
    `,
    overrides: {
      'react-native-safe-area-context': `export const SafeAreaProvider=({children})=>
        <div style={{height:'100vh',display:'flex',flexDirection:'column'}}>{children}</div>;
        export {View as SafeAreaView} from 'react-native';`,
    },
  });
  for (const lang of ['vi', 'en']) {
    for (const fontScale of [1, 2]) {
      await page.goto('about:blank');
      await page.setViewportSize({ width: 320, height: 690 });
      await page.setContent(androidDocument(stageAssets, { lang, fontScale }));
      const stage = get('target-stage');
      const status = stage.getByText(/Trial|Đo thử/);
      assert.match(
        await status.innerText(),
        /^(Trial|Đo thử) \| (Chỉ thấy một mắt|One eye only) \| 9 s$/,
      );
      assert.ok(await status.evaluate((el) => el.scrollHeight <= el.clientHeight + 1));
      await shot('live-' + lang + '-' + fontScale);
      await stage.getByRole('button', { name: /Tạm dừng|Pause/ }).click();
      await click('target-stage-cancel');
      assert.ok(await page.evaluate(() => window.lab.paused && window.lab.cancelled));
    }
  }
}
