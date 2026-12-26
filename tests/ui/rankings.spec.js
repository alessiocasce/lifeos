import { test, expect } from '@playwright/test';
import { ME, plan, seed, scenarios, share } from './rankingsFixture.js';

const heading = (page, name) => page.getByRole('heading', { name, exact: true });
const nav = (page, name) => page.getByRole('navigation', { name: 'Rankings' }).getByRole('button', { name, exact: true });
const back = (page, name) => page.getByRole('button', { name: `Back to ${name}`, exact: true });
const hash = page => page.evaluate(() => decodeURIComponent(location.hash));
const noOverflow = page => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
const open = async (page, path = '') => { await page.goto(`/rankings${path && `#${path}`}`); await expect(page.locator('.rankings')).toBeVisible(); };

let problems;
test.beforeEach(async ({ page }) => {
  problems = [];
  page.on('pageerror', error => problems.push(error.message));
  page.on('console', message => { if (message.type() === 'error' && !/manifest/.test(message.text())) problems.push(message.text()); });
  await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
});
test.afterEach(() => expect(problems).toEqual([]));

const rows = page => page.locator('.rank-row');
const order = page => rows(page).locator('.rank-who strong').allTextContents();

test('every member is ranked in one table, in every ranking, and nothing is one against one', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 }); await seed(page); await open(page);
  await expect(heading(page, 'You are 1st of 4')).toBeVisible();
  expect(await order(page)).toEqual(['You', 'marta', 'luca', 'sara']);
  await expect(rows(page).first()).toHaveAccessibleName(/^1st, You, Strength .*Consistency .*Improvement/);
  await nav(page, 'Consistency').click(); await expect(heading(page, 'You are 2nd of 4')).toBeVisible(); expect(await order(page)).toEqual(['marta', 'You', 'luca', 'sara']); // Four days a week, one week off, beats three.
  await nav(page, 'Improvement').click(); await expect(heading(page, 'You are 2nd of 3')).toBeVisible();
  expect(await order(page)).toEqual(['luca', 'You', 'marta', 'sara']); await expect(rows(page).last()).toContainText('Needs one exercise done 4 times over 4 weeks');
  await expect(page.locator('.rankings')).not.toContainText(/compare with|12 weeks ago/i);
});

test('the phone journey: table, a member, an exercise with everyone on it, and Back', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 }); await seed(page); await page.goto('/');
  await page.getByRole('button', { name: 'More', exact: true }).click(); await page.getByRole('button', { name: 'Rankings', exact: true }).click();
  await expect(page).toHaveURL('/rankings'); await expect(rows(page)).toHaveCount(4);
  await expect(rows(page).first().locator('.rank-value:visible')).toHaveCount(1);
  await rows(page).filter({ hasText: 'marta' }).click(); await expect(heading(page, '@marta')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Compare with you' })).toHaveCount(0);
  await back(page, 'Rankings').click(); await expect(rows(page).filter({ hasText: 'marta' })).toBeFocused();
  await nav(page, 'Exercises').click(); await page.getByRole('button', { name: /^Barbell Bench Press/ }).click();
  await expect(rows(page)).toHaveCount(4); expect(await order(page)).toContain('sara');
  await back(page, 'Exercises').click(); await expect(page.getByRole('button', { name: /^Barbell Bench Press/ })).toBeFocused();
});

test('exercises can be searched, filtered and ordered, and the choice survives a visit', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 }); await seed(page); await open(page, 'exercises');
  const lifts = page.locator('.rank-lifts li'), search = page.getByRole('textbox', { name: 'Search exercises' });
  await expect(lifts).toHaveCount(10); await expect(lifts.first()).toContainText('Barbell Bench Press'); await expect(lifts.first()).toContainText('of 4');
  await page.getByLabel('Type').selectOption('machine'); await expect(lifts).toHaveCount(1);
  await page.getByLabel('Type').selectOption(''); await page.getByLabel('Muscle').selectOption('chest'); await expect(lifts).toHaveCount(1);
  await page.getByLabel('Muscle').selectOption(''); await page.getByLabel('Order').selectOption('best'); await expect(lifts.first()).toContainText('1st of');
  await search.fill('zzz'); await expect(page.getByText('No exercises match.')).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters' }).click(); await expect(lifts).toHaveCount(10);
  await search.fill('squat'); await lifts.getByRole('button').click(); await expect(heading(page, 'Squat')).toBeVisible();
  await page.getByRole('button', { name: 'Heaviest set' }).click(); await page.getByLabel('Period').selectOption('all');
  expect(await hash(page)).toBe('#lift.barbell_back_squat.weight.all');
  await page.reload(); await expect(page.getByRole('button', { name: 'Heaviest set' })).toHaveAttribute('aria-pressed', 'true');
  await back(page, 'Exercises').click(); await expect(search).toHaveValue('squat');
});

test('every address opens directly and survives a reload, unknown ones explain themselves', async ({ page }) => {
  await seed(page);
  for (const [path, text] of [['strength.relative', 'You are 3rd of 3'], ['strength.chest', 'of 4'], ['consistency', 'Four training days'], ['progress', 'of 3'], ['records', 'You hold'], ['method', 'Who is ranked'], ['lift.pull_up.reps', 'marta'], ['lift.nope', 'Nobody has logged'], ['duel.nobody', 'does not exist'], ['nonsense', 'does not exist']]) {
    await page.goto('about:blank'); await open(page, path); await expect(page.locator('.rank-page')).toContainText(text);
    await page.reload(); await expect(page.locator('.rank-page')).toContainText(text);
  }
  await back(page, 'Rankings').click(); await expect(rows(page)).toHaveCount(4);
});

test('a bodyweight is optional, checked and can be removed', async ({ page }) => {
  await seed(page, 'three', { change: data => { delete data.bodyweights[ME]; } }); await open(page, 'strength.relative');
  await expect(rows(page)).toHaveCount(4); await expect(page.locator('.rank-row.is-you')).toContainText('No bodyweight added');
  await page.getByRole('button', { name: 'Add bodyweight' }).click();
  const dialog = page.getByRole('dialog'), weight = dialog.getByLabel('Bodyweight in kg'), save = dialog.getByRole('button', { name: 'Save' });
  await expect(dialog).toContainText('Other members can work it out');
  await weight.fill('12'); await save.click(); await expect(dialog.getByRole('alert')).toContainText('between 30 and 300');
  await page.evaluate(() => localStorage.setItem('qa-ranking-write-fail', '1'));
  await weight.fill('78,5'); await save.click(); await expect(dialog.getByRole('alert')).toContainText('Not saved');
  await page.evaluate(() => localStorage.removeItem('qa-ranking-write-fail'));
  await save.click(); await expect(dialog).toHaveCount(0); await expect(page.locator('.rank-notice')).toContainText('78.5 kg'); await expect(heading(page, 'You are 3rd of 3')).toBeVisible();
  await page.getByRole('button', { name: 'Change', exact: true }).click(); await weight.fill(''); await save.click();
  await expect(page.locator('.rank-row.is-you')).toContainText('No bodyweight added');
});

test('a new, corrected and deleted workout changes the places', async ({ page }) => {
  await seed(page, 'two'); await open(page, 'lift.barbell_flat_bench_press');
  const first = rows(page).first(); await expect(first).toContainText('marta');
  const base = scenarios.two().shares, me = scenarios.two().members[0];
  const log = shares => page.evaluate(shares => { localStorage.setItem('qa-community-shares', JSON.stringify(shares)); window.dispatchEvent(new CustomEvent('lifeos:community-invalidated')); }, shares);
  await log([...base, share('new', me, 0, [['bench', 95, 5]])]); await expect(first).toContainText('YouToday95 kg × 5');
  await log([...base, share('new', me, 0, [['bench', 60, 5]])]); await expect(first).toContainText('marta');
  await log([...base, share('new', me, 0, [['bench', 95, 5]])]); await expect(first).toContainText('You');
  await log(base); await expect(first).toContainText('marta');
});

test('weights are shown as they were lifted, never as an estimated max', async ({ page }) => {
  await seed(page); const lifted = /^\d+(\.\d+)? kg × \d+$/;
  const texts = async selector => { await expect(page.locator(selector).first()).toBeVisible(); return page.locator(selector).allTextContents(); };
  await open(page, 'lift.barbell_back_squat'); for (const text of [...await texts('.rank-board .rank-value b'), ...await texts('.rank-history li > b')]) expect(text).toMatch(lifted);
  await expect(page.locator('.rank-page')).toContainText('A lighter set with more reps can be ahead');
  await open(page, 'lift.barbell_back_squat.weight'); for (const text of await texts('.rank-board .rank-value b')) expect(text).toMatch(lifted);
  for (const path of ['records', 'exercises']) {
    await open(page, path); await expect(page.locator('.rank-lifts li').first()).toBeVisible();
    const squat = page.locator('.rank-lifts li').filter({ hasText: 'Squat' }).first(); await expect(squat).toContainText(/\d kg × \d/);
    // No weight anywhere without its repetitions, except assistance.
    for (const text of await page.locator('.rank-lifts li').filter({ hasNotText: 'Assisted' }).allTextContents()) expect(text).not.toMatch(/\d kg(?! ×)/);
  }
});

test('one member, strangers and an empty log still list everybody', async ({ page }) => {
  for (const [scenario, count, text] of [['alone', 1, 'No exercise in common'], ['strangers', 2, 'No exercise in common'], ['new', 1, 'No shared workouts']]) {
    const other = await page.context().browser().newPage({ baseURL: 'http://127.0.0.1:4178' }); await seed(other, scenario); await open(other);
    await expect(rows(other)).toHaveCount(count); await expect(rows(other).first()).toContainText(text); await other.close();
  }
});

test('loading, an error with retry, and sharing turned off', async ({ page }) => {
  await seed(page); await page.addInitScript(() => { if (!sessionStorage.getItem('once')) { sessionStorage.setItem('once', '1'); localStorage.setItem('qa-community-delay', '600'); localStorage.setItem('qa-community-fail', '1'); } });
  await page.goto('/rankings#strength');
  await expect(page.getByRole('status', { name: 'Loading rankings...' })).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('Rankings are unavailable');
  await page.evaluate(() => { localStorage.removeItem('qa-community-fail'); localStorage.removeItem('qa-community-delay'); });
  await page.getByRole('button', { name: 'Retry' }).click(); await expect(page.locator('.rank-row')).toHaveCount(4);
  await page.evaluate(id => { const key = `qa-settings:${id}`, saved = JSON.parse(localStorage.getItem(key)); saved.preferences.workout_sharing = false; localStorage.setItem(key, JSON.stringify(saved)); }, ME);
  await page.goto('/community'); await page.goto('/rankings');
  await expect(page.locator('.rankings')).toContainText('Workout Sharing is off');
  // Still in the list, like every other member.
  await expect(page.locator('.rank-row')).toHaveCount(4); await expect(page.locator('.rank-row.is-you')).toContainText('No shared workouts');
});

test('seventy members: fifty rows, your own always reachable, and the rest on request', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await seed(page, 'many', { change: data => { data.shares = [...data.shares.filter(row => row.author_id !== ME), ...plan(data.members[0], { base: { bench: [32, 6], squat: [45, 5], dead: [55, 4], press: [20, 6] } })]; } });
  await open(page, 'strength');
  await expect(page.locator('.rank-row')).toHaveCount(51);
  const own = page.locator('.rank-own'); await expect(own).toContainText('You'); await expect(own).toBeInViewport();
  const dock = await page.locator('nav').filter({ hasText: 'Companion' }).last().boundingBox(), box = await own.boundingBox();
  expect(box.y + box.height).toBeLessThanOrEqual(dock.y + 1);
  await page.getByRole('button', { name: 'Show 22 more' }).click(); await expect(page.locator('.rank-row')).toHaveCount(72); await expect(own).toHaveCount(0);
});

test('Italian is complete', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 }); await seed(page, 'three', { language: 'it' }); await open(page);
  await expect(heading(page, 'Sei 1º su 4')).toBeVisible();
  for (const path of ['strength.relative', 'consistency', 'progress', 'exercises', 'lift.barbell_back_squat', 'records', 'method']) {
    await page.goto(`/rankings#${path}`); await expect(page.locator('.rank-page')).toBeVisible();
    await expect(page.locator('.rankings')).not.toContainText(/\b(the|with|your|weeks|exercises|ranked|members)\b/i);
  }
});

for (const width of [360, 390, 430, 768, 1024, 1440, 1920]) test(`every page fits at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 }); await seed(page, 'three', { language: width === 360 ? 'it' : 'en' });
  for (const path of ['', 'strength.relative', 'consistency', 'progress', 'exercises', 'lift.barbell_back_squat', 'records', 'method']) {
    await page.goto(`/rankings${path && `#${path}`}`); await expect(page.locator('.rank-page')).toBeVisible();
    expect(await noOverflow(page), path).toBe(true);
    const small = await page.locator('.rankings button:visible').evaluateAll(list => list.filter(item => item.getBoundingClientRect().height < 43.5).map(item => item.textContent));
    expect(small, path).toEqual([]);
  }
});

test('Rankings is its own page: Community keeps two views and the sidebar opens it', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 }); await seed(page); await page.goto('/community');
  await expect(page.getByRole('tablist', { name: 'Community views' }).getByRole('tab')).toHaveText(['Feed', 'Members']);
  await page.getByRole('button', { name: 'Rankings', exact: true }).click();
  await expect(page).toHaveURL('/rankings'); await expect(page.locator('.workspace-header')).toContainText('Rankings');
  await page.goBack(); await expect(page).toHaveURL('/community');
});
