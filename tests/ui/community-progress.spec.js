import { test, expect } from '@playwright/test';
import { addDays, localDate } from '../../src/utils/date.js';
import { weekDates } from '../../src/utils/workoutHistoryFilter.js';

const monday = weekDates(localDate())[0];
const BENCH = 'Barbell Bench Press', ROW = 'Barbell Row', PULL = 'Pull-Up';
const degra = { user_id: 'qa-user-b', username: 'degra', avatar_url: null, avatar_path: null };
const owner = { user_id: 'qa-user-a', username: 'owner', avatar_url: null, avatar_path: null };
// Six weeks: bench goes up, row goes down, pull-ups stay. One rep, so the estimate is the weight itself.
const shares = () => [6, 5, 4, 3, 2, 1].map((week, index) => {
  const sets = [[BENCH, 200, 1, true], [BENCH, 100 + index * 2, 1], [ROW, 100 - index * 5, 1], [PULL, 0, 8]].map(([exercise, weight, reps, is_warmup = false], at) => ({ exercise, weight, reps, is_warmup, set_number: at + 1, rpe: 8, notes: null }));
  return { id: `share-${index}`, author_id: degra.user_id, author: degra, title: `Workout ${index}`, performed_on: addDays(monday, -7 * week), exercise_count: 3, set_count: sets.length, exercise_preview: [], sets };
});
const seed = (page, { rows = shares(), language = 'en' } = {}) => page.addInitScript(({ rows, language, members }) => {
  if (sessionStorage.getItem('seeded')) return;
  sessionStorage.setItem('seeded', '1');
  localStorage.setItem('qa-community-members', JSON.stringify(members));
  localStorage.setItem('qa-community-shares', JSON.stringify(rows));
  for (const profile of members) localStorage.setItem(`qa-settings:${profile.user_id}`, JSON.stringify({ profile, preferences: { language, workout_sharing: true, share_workout_notes: false } }));
}, { rows, language, members: [owner, degra] });
const tab = (page, name) => page.getByRole('tab', { name, exact: true });
const topic = (page, name) => page.getByRole('navigation', { name: 'Progress', exact: true }).getByRole('button', { name: new RegExp(`^${name}`) });
const row = (page, name) => page.locator('.progress-row', { hasText: name });
const back = page => page.getByRole('button', { name: 'Back', exact: true });
const open = async page => { await page.goto('/community'); await page.getByRole('button', { name: '@degra', exact: true }).first().click(); await tab(page, 'Progress').click(); };
const noOverflow = page => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

let problems;
test.beforeEach(async ({ page }) => {
  problems = [];
  page.on('pageerror', error => problems.push(error.message));
  page.on('console', message => { if (message.type() === 'error' && !/manifest/.test(message.text())) problems.push(message.text()); });
  await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
});
test.afterEach(() => expect(problems).toEqual([]));

test('a profile opens on Workouts and shows everyone the full Progress, Declining included', async ({ page }) => {
  await seed(page); await page.goto('/community');
  await page.getByRole('button', { name: '@degra', exact: true }).first().click();
  await expect(tab(page, 'Workouts')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('article')).toHaveCount(6);
  await tab(page, 'Progress').click();
  await expect(page.getByRole('heading', { name: '1 of 3 exercises improving' })).toBeVisible();
  await expect(page.locator('.progress-head')).toContainText('First sessions against the latest');
  for (const name of ['Improving', 'Steady', 'Declining']) await expect(topic(page, name).locator('b')).toHaveText('1');
  await topic(page, 'Declining').click();
  await expect(row(page, ROW)).toContainText('−15.8%95 → 80 kg');
  await expect(page.locator('.community')).not.toContainText(/\byour\b/i);
  // Back leaves the profile in one step from either view.
  await back(page).click();
  await page.getByRole('button', { name: 'Back to Feed' }).click();
  await expect(tab(page, 'Feed')).toHaveAttribute('aria-selected', 'true');
});

test('Back undoes one step at a time, also through a shared workout and a reload', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 600 }); await seed(page); await open(page);
  await topic(page, 'Improving').scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollTo(0, 260));
  await topic(page, 'Improving').click();
  await expect(page.getByRole('heading', { name: 'Improving' })).toBeVisible();
  await expect(page.getByText('@degra', { exact: true })).toBeVisible();
  await expect(back(page)).toBeFocused();
  expect(await page.evaluate(() => scrollY)).toBe(0);
  await row(page, BENCH).click();
  await expect(page.getByRole('heading', { name: BENCH })).toBeVisible();
  const session = page.locator('.progress-sessions button').nth(1);
  await session.scrollIntoViewIfNeeded();
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0);
  const place = await page.evaluate(() => scrollY);
  await session.click();
  await expect(page.getByRole('heading', { name: 'Workout 4' })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Back to Progress' }).click();
  await expect(page.getByRole('heading', { name: BENCH })).toBeVisible();
  await expect.poll(async () => Math.abs(await page.evaluate(() => scrollY) - place)).toBeLessThan(5);
  await expect(session).toBeFocused();
  await page.reload();
  await expect(page.getByRole('heading', { name: BENCH })).toBeVisible();
  await back(page).click();
  await expect(row(page, BENCH)).toBeFocused();
  await page.goBack();
  await expect(topic(page, 'Improving')).toBeFocused();
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(260);
  await page.goForward();
  await expect(page.getByRole('heading', { name: 'Improving' })).toBeVisible();
  await page.goBack(); await page.goBack();
  await expect(tab(page, 'Feed')).toHaveAttribute('aria-selected', 'true');
});

test('the period stays chosen across steps, and the profile stays mounted', async ({ page }) => {
  await seed(page); await open(page);
  await expect(topic(page, 'Declining')).toBeVisible();
  const reads = () => page.evaluate(() => localStorage.getItem('qa-history-reads')), first = await reads();
  await page.getByRole('button', { name: '4 wk', exact: true }).click();
  await topic(page, 'Improving|^No trend yet').first().click();
  await page.getByRole('button', { name: 'All', exact: true }).click();
  await back(page).click();
  await expect(page.getByRole('button', { name: 'All', exact: true })).toHaveAttribute('aria-pressed', 'true');
  expect(await reads()).toBe(first);
  await tab(page, 'Workouts').click(); await tab(page, 'Progress').click();
  await expect(topic(page, 'Declining')).toBeVisible();
  expect(await reads()).toBe(first);
});

test('a suspected typing mistake is not pointed out to other members', async ({ page }) => {
  const rows = shares(); rows[2].sets[1].weight = 900;
  await seed(page, { rows }); await open(page);
  await topic(page, 'New bests').click(); await row(page, BENCH).click();
  await expect(page.getByRole('heading', { name: BENCH })).toBeVisible();
  await expect(page.locator('.community')).not.toContainText('typing mistake');
});

test('withdrawn sharing hides an open Progress; a failed check hides it until Retry', async ({ page }) => {
  await seed(page); await open(page); await topic(page, 'Improving').click(); await row(page, BENCH).click();
  await expect(page.getByRole('heading', { name: BENCH })).toBeVisible();
  await page.evaluate(() => { localStorage.setItem('qa-community-fail', '1'); window.dispatchEvent(new Event('focus')); });
  await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible();
  await expect(page.getByRole('heading', { name: BENCH })).toHaveCount(0);
  await page.evaluate(() => localStorage.removeItem('qa-community-fail'));
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.getByRole('heading', { name: BENCH })).toBeVisible();
  await page.evaluate(() => { localStorage.setItem('qa-community-shares', '[]'); window.dispatchEvent(new Event('focus')); });
  await expect(page.getByText('No progress to show yet.')).toBeVisible();
  // Still inside the opened page, so a way out must remain.
  for (let step = 0; step < 2; step++) await page.getByRole('button', { name: 'Back to Progress' }).click();
  await expect(tab(page, 'Progress')).toBeVisible();
});

test('a slow answer for a previous member never appears on the next one', async ({ page }) => {
  await seed(page); await page.goto('/community#member=qa-user-b&view=progress');
  await expect(topic(page, 'Declining')).toBeVisible();
  await page.evaluate(() => localStorage.setItem('qa-community-delay', '600'));
  await page.goto('/community#member=qa-user-a&view=progress');
  await expect(page.getByRole('heading', { name: '@owner' })).toBeVisible();
  await expect(page.getByText('No progress to show yet.')).toBeVisible();
  await expect(page.locator('.progress-hub')).toHaveCount(0);
});

for (const [width, language] of [[320, 'it'], [390, 'en'], [390, 'it'], [768, 'en'], [1440, 'en']]) test(`fits ${width} in ${language}`, async ({ page }, info) => {
  await page.setViewportSize({ width, height: 844 }); await seed(page, { language });
  await page.goto('/community#member=qa-user-b&view=progress');
  const shot = async name => { expect(await noOverflow(page)).toBe(true); await page.waitForTimeout(450); await page.screenshot({ path: info.outputPath(`${name}.png`), fullPage: true }); };
  await expect(page.locator('.progress-hub')).toBeVisible(); await shot('hub');
  await page.locator('[data-page="down"]').click(); await expect(page.locator('.progress-page')).toBeVisible(); await shot('page');
  await page.locator('.progress-row').click(); await expect(page.locator('.progress-exercise')).toBeVisible(); await shot('exercise');
});
