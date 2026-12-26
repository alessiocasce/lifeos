import { test, expect } from '@playwright/test';
import { exerciseCatalog, resolveExercise } from '../../src/utils/exerciseCatalog.js';

test.beforeEach(async ({ page }) => {
  await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
});

async function seed(page, long = false) {
  await page.addInitScript(({ long, id }) => {
    if (sessionStorage.getItem('completion-seeded')) return;
    sessionStorage.setItem('completion-seeded', '1');
    const now = new Date();
    localStorage.setItem('qa-workouts', JSON.stringify([{
      id: 'completion-workout', user_id: 'qa-user-a', name: long ? 'Strength and accessories - full training session' : 'Chest',
      performed_on: now.toLocaleDateString('en-CA', { timeZone: 'Europe/Rome' }),
      started_at: new Date(now.getTime() - 45 * 60000).toISOString(), ended_at: null,
      workout_sets: Array.from({ length: long ? 24 : 1 }, (_, index) => ({
        id: 'completion-set-' + index, workout_id: 'completion-workout', user_id: 'qa-user-a',
        exercise: long ? ['Barbell Bench Press','Custom accessory with a longer exercise name','Bodyweight finisher'][Math.floor(index / 8)] : 'Barbell Bench Press',
        exercise_id: !long || index < 8 ? id : null,
        set_number: index % 8 + 1, is_warmup: index === 0 && long, weight: 30, reps: 10,
        rpe: index % 2 ? 8.5 : null, notes: index === 3 ? 'Controlled tempo. Keep shoulders comfortable.' : null,
        performed_at: now.toISOString(),
      })),
    }]));
  }, { long, id: resolveExercise('Barbell Bench Press').id });
}

for (const width of [375,390,430]) test('persisted completion and History navigation at ' + width, async ({ page }, info) => {
  await page.setViewportSize({ width, height: 844 });
  await seed(page);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/workout');
  await page.evaluate(() => localStorage.setItem('qa-session-update-fail', 'true'));
  await page.getByRole('button', { name: 'End Workout', exact: true }).click();await page.getByRole('button', { name: 'Finish workout', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Workout completed!' })).toHaveCount(0);
  await page.evaluate(() => localStorage.removeItem('qa-session-update-fail'));
  await page.getByRole('button', { name: 'Finish workout', exact: true }).click();
  const completed = page.getByRole('region', { name: 'Completed workout', exact: true });
  await expect(completed).toBeVisible();
  await expect(completed).toContainText('1 set');
  await expect(completed).not.toContainText('1 sets');
  await expect(completed).toContainText('300');
  await expect(completed).toContainText('30 kg × 10');
  await expect(completed.getByRole('button', { name: /Save set|Edit set/ })).toHaveCount(0);
  if (width === 390) await page.screenshot({ path: info.outputPath('completion-short.png') });
  const before = await page.evaluate(() => localStorage.getItem('qa-workouts'));
  await page.getByRole('button', { name: 'History', exact: true }).click();
  await page.getByRole('button', { name: /Chest/ }).click();
  await expect(page.getByLabel('Historical workout detail', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Live', exact: true }).click();
  await completed.getByRole('button', { name: 'Back to training', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Start your workout', exact: true })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('qa-workouts'))).toBe(before);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});

test('long completion uses recorded exercises, omits unreliable volume and clears dock', async ({ page }, info) => {
  await seed(page, true);
  await page.goto('/workout');
  await page.getByRole('button', { name: 'End Workout', exact: true }).click();await page.getByRole('button', { name: 'Finish workout', exact: true }).click();
  const completed = page.getByRole('region', { name: 'Completed workout', exact: true });
  await expect(completed.locator('.completion-exercise')).toHaveCount(3);
  await expect(completed.getByText('Load-volume', { exact: true })).toHaveCount(0);
  await expect(completed).toContainText('RPE 8.5');
  await expect(completed).toContainText('Controlled tempo.');
  await page.screenshot({ path: info.outputPath('completion-long.png') });
  await page.evaluate(() => scrollTo(0,document.documentElement.scrollHeight));
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const bottom = await completed.getByRole('button', { name: 'Save as template', exact: true }).boundingBox();
  const dock = await page.getByRole('navigation', { name: 'Mobile navigation' }).boundingBox();
  expect(bottom.y + bottom.height).toBeLessThan(dock.y);
  await page.screenshot({ path: info.outputPath('completion-long-bottom.png') });
});

test('the ending shows new bests as lifted, the last time and places among all members', async ({ page }) => {
  const [bench, raise] = ['barbell_flat_bench_press', 'dumbbell_lateral_raise'].map(slug => exerciseCatalog.find(item => item.slug === slug).id);
  await page.addInitScript(({ bench, raise }) => {
    if (sessionStorage.getItem('completion-seeded')) return;
    sessionStorage.setItem('completion-seeded', '1');
    const day = offset => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(new Date(Date.now() + offset * 86400000));
    const workout = (id, offset, press, side) => ({ id, user_id: 'qa-user-a', name: 'Chest', performed_on: day(offset), started_at: new Date(Date.now() + offset * 86400000 - 1800000).toISOString(), ended_at: offset ? new Date(Date.now() + offset * 86400000).toISOString() : null,
      workout_sets: [[bench, 'Barbell Flat Bench Press', press], [raise, 'Dumbbell Lateral Raise', side]].map(([exercise_id, exercise, weight], index) => ({ id: `${id}-${index}`, workout_id: id, user_id: 'qa-user-a', exercise_id, exercise, weight, set_number: 1, reps: 8, is_warmup: false, performed_at: new Date(Date.now() + offset * 86400000 - 60000 + index).toISOString() })) });
    const share = (id, author, offset, weight) => ({ id, author_id: author, workout_id: `w-${id}`, name: 'Push', performed_on: day(offset), set_count: 1, sets: [{ exercise: 'Barbell Flat Bench Press', exercise_id: bench, set_number: 1, is_warmup: false, weight, reps: 8 }] });
    localStorage.setItem('qa-workouts', JSON.stringify([workout('now', 0, 66, 12), workout('before', -8, 62.5, 14)]));
    localStorage.setItem('qa-community-members', JSON.stringify([{ user_id: 'ada', username: 'ada' }, { user_id: 'bob', username: 'bob' }]));
    localStorage.setItem('qa-community-shares', JSON.stringify([share('1', 'ada', -3, 64), share('2', 'bob', -3, 80), share('3', 'qa-user-a', -8, 62.5)]));
    Navigator.prototype.canShare = undefined;
  }, { bench, raise });
  await page.addInitScript(() => { Navigator.prototype.canShare = undefined; });
  await page.goto('/workout');
  await page.getByRole('button', { name: 'End Workout', exact: true }).click();
  await page.getByRole('button', { name: 'Finish workout', exact: true }).click();
  const changed = page.getByRole('region', { name: 'What changed' });
  await expect(changed).toContainText('New best');
  await expect(changed).toContainText('66 kg × 8');
  await expect(changed).toContainText('before 62.5 kg × 8');
  await expect(changed).toContainText('Better than last time in 1 of 2 exercises.');
  await expect(changed).toContainText('2nd of 3');
  await expect(changed).toContainText('before 3rd');
  await expect(changed).not.toContainText(/1RM|estimated/i);
  await expect(page.getByRole('region', { name: 'Dumbbell Lateral Raise' })).toContainText('14 kg × 8');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Share as image' }).click();
  expect((await download).suggestedFilename()).toMatch(/lifeos\.png$/);
});

test('the screen stays on only while a workout is live', async ({ page }) => {
  await page.addInitScript(() => {
    window.awake = 0;
    Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: async () => { const lock = { released: false, release: async () => { lock.released = true; window.awake -= 1; } }; window.awake += 1; return lock; } } });
  });
  await seed(page);
  await page.goto('/workout');
  await expect(page.getByRole('button', { name: 'End Workout', exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.awake)).toBe(1);
  await page.getByRole('button', { name: 'End Workout', exact: true }).click();
  await page.getByRole('button', { name: 'Finish workout', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Completed workout', exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.awake)).toBe(0);
});
