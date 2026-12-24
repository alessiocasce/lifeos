import { test, expect } from '@playwright/test';
import { localDate } from '../../src/utils/date.js';
import { selectExercise } from './exercisePicker.js';

const hoursAgo = hours => new Date(Date.now() - hours * 3600000).toISOString();
const set = (id, exercise, patch = {}) => ({ id, exercise, exercise_id: null, set_number: 1, is_warmup: false, weight: 20, reps: 10, rpe: null, notes: null, performed_at: hoursAgo(1), updated_at: hoursAgo(1), ...patch });
const active = (patch = {}) => ({ id: 'active', user_id: 'qa-user-a', name: 'Push day', performed_on: localDate(), started_at: hoursAgo(1), ended_at: null, template_snapshot: [], workout_sets: [], ...patch });
const past = (id, date, sets, patch = {}) => ({ id, user_id: 'qa-user-a', name: `Past ${id}`, performed_on: date, started_at: `${date}T09:00:00Z`, ended_at: `${date}T10:00:00Z`, workout_sets: sets, ...patch });
const seed = (page, rows, extra = {}) => page.addInitScript(({ rows, extra }) => {
  if (sessionStorage.getItem('seeded')) return;
  sessionStorage.setItem('seeded', '1');
  localStorage.setItem('qa-workouts', JSON.stringify(rows));
  for (const [key, value] of Object.entries(extra)) localStorage.setItem(key, value);
}, { rows, extra });
const stored = page => page.evaluate(() => JSON.parse(localStorage.getItem('qa-workouts')));
const flag = (page, key, value) => page.evaluate(([key, value]) => value === null ? localStorage.removeItem(key) : localStorage.setItem(key, value), [key, value]);
const button = (page, name) => page.getByRole('button', { name, exact: true });
const box = (page, name) => page.getByRole('textbox', { name, exact: true });
const log = page => page.getByRole('region', { name: 'Sets logged' });

test.beforeEach(async ({ page }) => {
  await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
});

test('sets logged offline stay visible, survive a reload and sync once in order', async ({ page }) => {
  await seed(page, [active()], { 'qa-network-down': '1' });
  await page.goto('/workout');
  await selectExercise(page, 'Military Press');
  await box(page, 'Total load (kg)').fill('40'); await box(page, 'Reps').fill('8');
  await button(page, 'Save Set').click();
  await expect(log(page).getByText('1 set is saved on this device', { exact: false })).toBeVisible();
  await box(page, 'Reps').fill('7'); await button(page, 'Save Set').click();
  await expect(log(page).getByText('2 sets are saved on this device', { exact: false })).toBeVisible();
  expect((await stored(page))[0].workout_sets).toHaveLength(0);
  await button(page, 'End Workout').click(); await button(page, 'Finish workout').click();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('Some sets have not synced yet');
  await button(page, 'Cancel').click();
  await page.reload();
  await expect(log(page).getByText('2 sets are saved on this device', { exact: false })).toBeVisible();
  await flag(page, 'qa-network-down', null);
  await button(page, 'Sync now').click();
  await expect(log(page).getByText('saved on this device', { exact: false })).toHaveCount(0);
  expect((await stored(page))[0].workout_sets.map(row => [row.set_number, row.weight, row.reps])).toEqual([[1, 40, 8], [2, 40, 7]]);
});

test('a save whose answer was lost is never written twice', async ({ page }) => {
  await seed(page, [active()]);
  await page.goto('/workout');
  await selectExercise(page, 'Military Press');
  await box(page, 'Total load (kg)').fill('40'); await box(page, 'Reps').fill('8');
  await flag(page, 'qa-response-lost', '1');
  await button(page, 'Save Set').click();
  await expect(log(page).getByText('1 set is saved on this device', { exact: false })).toBeVisible();
  await button(page, 'Sync now').click();
  await expect(log(page).getByText('saved on this device', { exact: false })).toHaveCount(0);
  expect((await stored(page))[0].workout_sets).toHaveLength(1);
  await expect(log(page).getByText('40 kg × 8')).toHaveCount(1);
});

test('a set saved during a slow refresh is not erased by it', async ({ page }) => {
  await seed(page, [active()]);
  await page.goto('/workout');
  await selectExercise(page, 'Military Press');
  await box(page, 'Total load (kg)').fill('40'); await box(page, 'Reps').fill('8');
  // The refresh answers with rows it read before this save.
  await page.evaluate(() => {
    const before = localStorage.getItem('qa-workouts'), get = Storage.prototype.getItem;
    window.__stale = true;
    Storage.prototype.getItem = function (key) { return key === 'qa-workouts' && window.__stale && new Error().stack.includes('list') ? before : get.call(this, key); };
    localStorage.setItem('qa-load-delay', '900');
    window.dispatchEvent(new Event('online'));
  });
  await button(page, 'Save Set').click();
  await expect(log(page).getByText('40 kg × 8')).toBeVisible();
  await expect.poll(() => page.evaluate(() => Number(localStorage.getItem('qa-workout-loads')))).toBeGreaterThan(1);
  await page.waitForTimeout(300);
  await expect(log(page).getByText('40 kg × 8')).toBeVisible();
});

test('a blank weight is refused, 0 is accepted and decimals are kept', async ({ page }) => {
  await seed(page, [active()]);
  await page.goto('/workout');
  await selectExercise(page, 'Military Press');
  await box(page, 'Reps').fill('8'); await button(page, 'Save Set').click();
  await expect(page.getByRole('alert')).toHaveText('Enter a weight. Use 0 if there was none.');
  await box(page, 'Total load (kg)').pressSequentially('61.25x');
  await expect(box(page, 'Total load (kg)')).toHaveValue('61.25');
  await button(page, 'Save Set').click();
  await expect(log(page).getByText('61.25 kg × 8')).toBeVisible();
  await expect(box(page, 'Total load (kg)')).toHaveValue('61.25');
  await log(page).getByRole('button', { name: 'Delete set' }).click(); await page.getByRole('dialog').getByRole('button', { name: 'Delete set' }).click();
  await expect(page.getByText('Saved:', { exact: false })).toHaveCount(0);
});

test('ending warns about an unsaved set and can be undone', async ({ page }) => {
  await seed(page, [active({ workout_sets: [set('one', 'Curl')] })]);
  await page.goto('/workout');
  await box(page, 'Reps').fill('12');
  await button(page, 'End Workout').click();
  await expect(page.getByRole('dialog')).toContainText('You have a set that is not saved');
  await button(page, 'Cancel').click();
  expect((await stored(page))[0].ended_at).toBeNull();
  await button(page, 'End Workout').click(); await button(page, 'Finish workout').click();
  await expect(page.getByRole('heading', { name: 'Workout completed!' })).toBeVisible();
  await button(page, 'Reopen workout').click();
  await expect(button(page, 'End Workout')).toBeVisible();
  expect((await stored(page))[0].ended_at).toBeNull();
});

test('a forgotten workout waits on the start screen and closes at its last activity', async ({ page }) => {
  const last = hoursAgo(30);
  await seed(page, [active({ name: 'Forgotten', started_at: hoursAgo(31), workout_sets: [set('one', 'Curl', { performed_at: last })] })]);
  await page.goto('/workout');
  const row = page.getByRole('group', { name: 'Forgotten', exact: true });
  await expect(row).toContainText('1 set');
  await row.getByRole('button', { name: 'Continue' }).click();
  await expect(button(page, 'End Workout')).toBeVisible();
  await page.reload();
  await row.getByRole('button', { name: 'Finish', exact: true }).click(); await button(page, 'Finish workout').click();
  await expect(row).toHaveCount(0);
  expect((await stored(page))[0].ended_at).toBe(last);
});

test('last time finds an exercise far older than the loaded history', async ({ page }) => {
  const filler = Array.from({ length: 26 }, (_, index) => past(`f${index}`, `2026-11-${String(index + 1).padStart(2, '0')}`, [set(`f${index}`, 'Other move')]));
  await seed(page, [active(), ...filler, past('ancient', '2026-01-10', [set('a1', 'Old favourite', { weight: 37.5, reps: 9 })])], { 'qa-custom-exercises': '["Old favourite"]' });
  await page.goto('/workout');
  await button(page, 'Exercise').click();
  const dialog = page.getByRole('dialog', { name: 'Choose exercise' });
  await dialog.getByRole('group', { name: 'Your exercises' }).getByRole('button', { name: 'Old favourite' }).click();
  await expect(box(page, 'Weight (kg)')).toHaveValue('37.5');
  await expect(box(page, 'Reps')).toHaveValue('9');
  await expect(page.getByRole('region', { name: 'Last time' })).toContainText('10 Jan 2026');
});

test('delete confirmation disarms and recent exercises follow the latest sets', async ({ page }) => {
  await seed(page, [active({ workout_sets: [set('one', 'First move', { performed_at: hoursAgo(.9) }), set('two', 'Second move', { performed_at: hoursAgo(.5) })] }), past('p', '2026-11-01', [set('three', 'Older move')])]);
  await page.goto('/workout');
  await button(page, 'Workout options').click();
  await button(page, 'Delete workout').click(); await expect(button(page, 'Confirm Delete Session')).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click(); await expect(page.getByRole('dialog')).toHaveCount(0);
  await button(page, 'Workout options').click(); await expect(button(page, 'Delete workout')).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click(); await expect(page.getByRole('dialog')).toHaveCount(0);
  await button(page, 'Exercise').click();
  const recent = page.getByRole('group', { name: 'Recent' }).getByRole('button');
  await expect(recent).toHaveText([/Second move/, /First move/, /Older move/]);
});

test('template targets and supersets are saved, shown live and alternate after each set', async ({ page }) => {
  await seed(page, [past('p', '2026-11-01', [set('three', 'Older move')])]);
  await page.goto('/workout'); await button(page, 'Manage').click();
  await button(page, 'Create template').click();
  await page.getByRole('textbox', { name: 'Template name' }).fill('Pairs');
  for (const name of ['Military Press', 'Pull-Up']) {
    await button(page, 'Add exercise').click();
    const dialog = page.getByRole('dialog', { name: 'Choose exercise' });
    await dialog.getByRole('textbox').fill(name); await dialog.getByRole('button', { name, exact: true }).click(); await expect(dialog).toHaveCount(0);
  }
  await button(page, 'Exercise options Military Press').click();
  await page.getByLabel('Target sets').fill('2'); await page.getByLabel('Target reps').fill('6');
  await page.getByLabel('Exercise note').fill('Slow down'); await page.getByLabel('Superset with next exercise').check();
  await page.locator('form').getByRole('button', { name: 'Create template' }).click();
  await expect(page.getByRole('heading', { name: 'Edit template' })).toBeVisible();
  await expect(page.getByText('2 × 6 · Superset with next')).toBeVisible();
  await button(page, 'Live').click();
  await expect(page.getByText('2 exercises', { exact: true })).toBeVisible();
  await button(page, 'Start Pairs').click();
  const plan = page.getByRole('note', { name: 'Plan for this exercise' });
  await expect(plan).toContainText('2 × 6'); await expect(plan).toContainText('Pull-Up'); await expect(plan).toContainText('Slow down');
  await expect(box(page, 'Reps')).toHaveValue('6');
  await box(page, 'Total load (kg)').fill('30'); await button(page, 'Save Set').click();
  await expect(button(page, 'Exercise')).toContainText('Pull-Up');
  await box(page, 'Reps').fill('8'); await button(page, 'Save Set').click();
  await expect(button(page, 'Exercise')).toContainText('Military Press');
  await expect(box(page, 'Total load (kg)')).toHaveValue('30');
});

test('renaming a template to a taken name keeps the editor usable', async ({ page }) => {
  const template = (id, name) => ({ id, user_id: 'qa-user-a', name, notes: null, color_key: 'blue', icon_key: 'dumbbell', workout_template_exercises: [{ id: `${id}-1`, template_id: id, exercise: 'Curl', exercise_id: null, exercise_order: 1, notes: null }] });
  await seed(page, [past('p', '2026-11-01', [])], { 'qa-templates': JSON.stringify([template('a', 'Push'), template('b', 'Pull')]) });
  await page.goto('/workout'); await button(page, 'Manage').click();
  await page.getByRole('button', { name: /Pull/ }).click();
  const name = page.getByRole('textbox', { name: 'Template name' });
  await name.fill('Push'); await button(page, 'Save template').click();
  await expect(page.getByRole('alert')).toHaveText('A template with this name already exists.');
  await expect(name).toBeEnabled(); await name.fill('Pull B'); await button(page, 'Save template').click();
  await expect(page.getByText('Template saved.')).toBeVisible();
});

test('cardio logs minutes without a weight', async ({ page }) => {
  await seed(page, [active()]);
  await page.goto('/workout'); await selectExercise(page, 'Treadmill Run');
  await expect(page.locator('.training-target')).toHaveCount(1);
  await box(page, 'Minutes').fill('25'); await button(page, 'Save Set').click();
  await expect(log(page).getByText('25 min')).toBeVisible();
});

test('rest can be moved by 15 seconds and disappears after it ends', async ({ page }) => {
  await seed(page, [active({ workout_sets: [set('one', 'Curl')] })], { 'qa-rest:qa-user-a': JSON.stringify({ preference: { enabled: true, seconds: 60, notifications: false }, timer: { id: 't', workout_id: 'active', scheduled_for: new Date(Date.now() + 100000).toISOString(), state: 'queued' } }) });
  await page.goto('/workout');
  await button(page, 'Rest timer').click();
  const seconds = async () => { const [minutes, rest] = (await page.getByRole('timer').innerText()).split(':').map(Number); return minutes * 60 + rest; };
  const before = await seconds();
  await button(page, 'Add 15 seconds').click();
  await expect.poll(seconds).toBeGreaterThan(before + 5);
  await button(page, 'Remove 15 seconds').click();
  await expect.poll(seconds).toBeLessThanOrEqual(before);
  await page.evaluate(() => { const value = JSON.parse(localStorage.getItem('qa-rest:qa-user-a')); value.timer.scheduled_for = new Date(Date.now() - 61000).toISOString(); localStorage.setItem('qa-rest:qa-user-a', JSON.stringify(value)); window.dispatchEvent(new Event('focus')); });
  await expect(page.getByRole('timer')).toHaveCount(0);
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  await expect(button(page, 'Rest timer')).toHaveText('1:00');
});

for (const width of [390, 1024]) test(`progress shows a chart, records and weekly sets at ${width}`, async ({ page }, info) => {
  await page.setViewportSize({ width, height: 844 });
  const day = offset => localDate(-offset);
  const bench = (id, offset, weight, reps) => past(id, day(offset), [set(`${id}w`, 'Barbell Bench Press', { exercise_id: undefined, weight: 200, reps: 1, is_warmup: true, set_number: 1001 }), set(`${id}1`, 'Barbell Bench Press', { exercise_id: undefined, weight, reps }), set(`${id}2`, 'Pull-Up', { exercise_id: undefined, weight: 0, reps: 8 + reps })]);
  await seed(page, [bench('a', 60, 70, 8), bench('b', 40, 75, 8), bench('c', 20, 77.5, 7), bench('d', 0, 82.5, 6)]);
  await page.goto('/workout'); await button(page, 'Progress').click();
  await page.getByLabel('Exercise', { exact: true }).selectOption({ label: 'Barbell Bench Press' });
  await button(page, 'Heaviest weight').click();
  const card = page.getByRole('region', { name: 'Barbell Bench Press' });
  await expect(card).toContainText('+12.5 kg');
  const chart = card.locator('.progress-chart');
  await chart.focus(); await expect(card.getByRole('status')).toContainText('82.5 kg');
  await chart.press('Home'); await expect(card.getByRole('status')).toContainText('70 kg');
  await page.screenshot({ path: info.outputPath(`progress-${width}.png`), fullPage: true });
  await button(page, 'Show as table').click(); await expect(card.getByRole('row')).toHaveCount(5);
  await button(page, '4 weeks').click(); await expect(card.getByRole('row')).toHaveCount(3);
  await expect(page.getByRole('region', { name: 'Personal records' })).toContainText('82.5 kg × 6');
  await expect(page.getByRole('region', { name: 'Weekly sets per muscle' })).toContainText('Chest');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

for (const [width, height] of [[375, 667], [390, 844], [430, 932]]) test(`End Workout is reachable above the bottom bar at ${width}`, async ({ page }, info) => {
  await page.setViewportSize({ width, height });
  await seed(page, [active()]);
  await page.goto('/workout'); await selectExercise(page, 'Military Press');
  const gap = () => page.evaluate(() => document.querySelector('.mobile-dock').getBoundingClientRect().top - document.querySelector('.training-end').getBoundingClientRect().bottom);
  if (height >= 844) expect(await gap()).toBeGreaterThanOrEqual(12);
  await button(page, 'End Workout').scrollIntoViewIfNeeded(); await page.keyboard.press('End');
  await expect.poll(gap).toBeGreaterThanOrEqual(12);
  await page.screenshot({ path: info.outputPath(`live-${width}.png`) });
});
