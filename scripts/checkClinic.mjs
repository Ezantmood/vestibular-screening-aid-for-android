import { strict as assert } from 'node:assert';
import { setup } from './clinicHarness.mjs';
const t = await setup();
const { page, context, get, click, fill, shot, fixture, login, logout, add } = t;
try {
  await t.load();
  await page.locator('.account-photo').evaluate((img) => img.decode());
  await page.evaluate(() => document.fonts.ready);
  await shot('login');
  await click('forgot');
  await fill('email', 'staff-a@example.invalid');
  await click('authenticate');
  await get('password').waitFor();
  assert.deepEqual(fixture.sent, ['PASSWORD_RESET']);
  await login('a', true);
  await get('resend').waitFor();
  await page.getByTestId('authenticate').waitFor();
  await click('authenticate');
  await page.getByRole('alert').waitFor();
  assert.equal(await get('create').count(), 0);
  assert(fixture.sent.includes('VERIFY_EMAIL'));
  fixture.verified = true;
  await click('authenticate');
  await t.enter();
  console.log('SDK mock reset, registration, verification and first sign-in passed');
  await add('a');
  await shot('details');
  await click('edit-person');
  await fill('person-name', 'PersonAlpha updated');
  await click('save-person');
  await page.getByRole('heading', { name: 'PersonAlpha updated' }).waitFor();
  await click('delete-person');
  await click('confirm-delete');
  await get('trash').waitFor();
  await click('trash');
  await click('restore');
  await get('restore').waitFor({ state: 'detached' });
  await click('trash');
  await fill('search', 'case707-a');
  await get('person').waitFor();
  await shot('records');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await get('person').waitFor();
  assert.equal(await get('person').count(), 1);
  console.log('Create, edit, delete, restore, search and reload passed');
  await click('tab-settings');
  await click('settings-profile');
  await fill('staff-name', 'Test staff');
  await fill('specialty', 'Research');
  await fill('workplace', 'PrivateChart');
  await get('logo').setInputFiles(t.output + '/records.png');
  await page.locator('.clinic-logo').waitFor();
  await click('save-staff');
  await page.getByText('Test staff', { exact: true }).waitFor();
  await click('settings-preferences');
  await get('group').selectOption('older-adult');
  await page.waitForFunction(
    () => document.querySelector('[data-testid=group]').value === 'older-adult',
  );
  await get('lang').selectOption('vi');
  await page.locator('html[lang=vi]').waitFor();
  await shot('settings-vi');
  await get('lang').selectOption('en');
  await page.locator('html[lang=en-AU]').waitFor();
  await click('settings-access');
  await page.getByTestId('roles').locator('select').first().selectOption('clinician');
  await page.getByText(/Keep at least one administrator/).waitFor();
  assert.equal(await page.getByTestId('roles').locator('select').first().inputValue(), 'admin');
  await page.locator('.toast button').click();
  await click('settings-sample');
  await click('sample');
  await click('upload');
  await page.getByText('Fixed example saved.').waitFor();
  assert.deepEqual(fixture.sample.fields, {
    schema: { integerValue: '1' },
    pursuit: { integerValue: '92' },
    saccade: { integerValue: '185' },
  });
  await click('fetch');
  await page.getByText(/Smooth pursuit 92/).waitFor();
  fixture.blockFeedback = true;
  await click('feedback');
  await fill('feedback-text', 'Check the settings controls');
  await click('send');
  await page.getByText(/Could not send/).waitFor();
  await page.keyboard.press('Escape');
  await click('feedback');
  assert.equal(await get('feedback-text').inputValue(), 'Check the settings controls');
  fixture.blockFeedback = false;
  await click('send');
  await page.getByText('Feedback received.').waitFor();
  assert.deepEqual(fixture.feedback[0], fixture.feedback[1]);
  t.assertClean();
  console.log('Logo, settings, last admin, fixed sample backup and feedback retry passed');
  await logout();
  await login('b');
  await t.enter();
  assert.equal(await get('person').count(), 0);
  await add('b');
  await click('tab-settings');
  assert.equal(await get('roles').count(), 0);
  assert(
    !(await page
      .locator('body')
      .innerText()
      .then((s) => s.includes('PersonAlpha'))),
  );
  assert.equal(await get('staff-name').inputValue(), '');
  assert.equal(await get('sample').isChecked(), false);
  await click('settings-privacy');
  await click('wipe');
  await page.waitForFunction(() => document.querySelector('[data-testid=wipe]').checked);
  await logout();
  await login('b');
  await t.enter();
  assert.equal(await get('person').count(), 0);
  await logout();
  await login('a');
  await get('person').waitFor();
  assert.equal(await get('person').count(), 1);
  assert.match(await get('person').innerText(), /PersonAlpha/);
  console.log('Two test accounts, isolation and confirmed wipe passed');
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  await context.setOffline(true);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await get('person').waitFor();
  await click('person');
  await click('edit-person');
  await fill('person-notes', 'Local offline change');
  await click('save-person');
  await get('edit-person').waitFor();
  await page.getByText('Local offline change', { exact: true }).and(page.locator('dd')).waitFor();
  await context.setOffline(false);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await get('person').waitFor();
  await click('person');
  await get('edit-person').waitFor();
  await page.getByText('Local offline change', { exact: true }).and(page.locator('dd')).waitFor();
  console.log('Offline reopen and edits passed');
  await page.clock.install();
  await page.clock.fastForward(901000);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await get('email').waitFor();
  assert.equal(await get('edit-person').count(), 0);
  t.assertClean();
  console.log('15-minute expiry passed', t.name);
} catch (e) {
  await t.debug();
  throw e;
} finally {
  await t.finish();
}
