import { test, expect } from '@playwright/test';
import { addDays, localDate } from '../../src/utils/date.js';
import { weekDates } from '../../src/utils/workoutHistoryFilter.js';

const today = localDate(), monday = weekDates(today)[0];
const weeksAgo = (weeks, day = 0) => addDays(monday, day - 7 * weeks);
let next = 0;
const set = (exercise, weight, reps, patch = {}) => ({ id: `set-${next += 1}`, exercise, set_number: next, is_warmup: false, weight, reps, rpe: null, notes: null, updated_at: '2026-01-01T10:00:00Z', ...patch });
const workout = (date, sets, patch = {}) => ({ id: `workout-${date}`, user_id: 'qa-user-a', name: `Workout ${date}`, notes: '', performed_on: date, started_at: `${date}T09:00:00Z`, ended_at: `${date}T10:00:00Z`, updated_at: `${date}T10:00:00Z`,
  workout_sets: sets.map(row => ({ performed_at: `${date}T09:30:00Z`, workout_id: `workout-${date}`, user_id: 'qa-user-a', ...row })), ...patch });
const BENCH = 'Barbell Bench Press', ROW = 'Barbell Row', PULL = 'Pull-Up', HELP = 'Assisted Pull-Up', RUN = 'Treadmill Run', LONG = 'Seated single arm cable variation with a very long custom name nobody shortened';
// One rep each, so every estimated 1RM is the weight itself. Six weeks, last week included.
const log = () => [6, 5, 4, 3, 2, 1].map((week, index) => workout(weeksAgo(week), [
  set(BENCH, 200, 1, { is_warmup: true }), set(BENCH, 100 + index * 2, 1), set(ROW, 100 - index * 5, 1), set(PULL, 0, 8), set(HELP, 40 - index * 4, 8), set(RUN, 0, 20 + index), ...(index > 3 ? [set(LONG, 12.5, 10)] : []),
]));

const seed = (page, rows, extra = {}, language = 'en') => page.addInitScript(({ rows, extra, language }) => {
  if (sessionStorage.getItem('seeded')) return;
  sessionStorage.setItem('seeded', '1');
  localStorage.setItem('qa-workouts', JSON.stringify(rows));
  for (const user of ['qa-user-a', 'qa-user-b']) localStorage.setItem(`qa-settings:${user}`, JSON.stringify({ profile: { user_id: user, username: 'qa' }, preferences: { language, workout_sharing: 'none', share_workout_notes: false } }));
  for (const [key, value] of Object.entries(extra)) localStorage.setItem(key, value);
}, { rows, extra, language });
const button = (page, name) => page.getByRole('button', { name, exact: true });
const row = (page, name) => page.locator('.progress-row', { hasText: name });
const flag = (page, key, value) => page.evaluate(([key, value]) => value === null ? localStorage.removeItem(key) : localStorage.setItem(key, value), [key, value]);
const hub = page => page.getByRole('navigation', { name: 'Progress', exact: true });
const topic = (page, name) => hub(page).getByRole('button', { name: new RegExp(`^${name}`) });
const exercise = async (page, group, name) => { await topic(page, group).click(); await row(page, name).click(); };
// A reload keeps the open page, so go through Live to start at the overview.
const open = async page => { await page.goto('/workout'); await button(page, 'Live').click(); await button(page, 'Progress').click(); };
const noOverflow = page => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
const wide = { width: 1440, height: 900 }, phone = { width: 390, height: 844 };

test.describe.configure({ mode: 'parallel' });

let problems;
test.beforeEach(async ({ page }) => {
  problems = [];
  // The QA server does not serve the app manifest, which WebKit reports.
  page.on('console', message => { if (['error', 'warning'].includes(message.type()) && !/manifest/.test(message.text())) problems.push(message.text()); });
  page.on('pageerror', error => problems.push(error.message));
  await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
});
test.afterEach(() => expect(problems).toEqual([]));

test('the overview and its pages state every verdict with correct numbers', async ({ page }) => {
  await page.setViewportSize(wide); await seed(page, log()); await open(page);
  await expect(page.getByRole('heading', { name: '2 of 4 exercises improving' })).toBeVisible();
  await expect(page.locator('.progress-head')).toContainText('1 steady, 1 down. Your first sessions against your latest, in the last 12 weeks.');
  for (const [name, count] of [['Improving', 2], ['Steady', 1], ['Declining', 1], ['No trend yet', 2], ['Consistency', 1], ['New bests', 2]]) await expect(topic(page, name).locator('b')).toHaveText(String(count));
  // Medians of three: 102 to 108 kg, 95 to 80 kg, 36 to 24 kg of assistance.
  await expect(topic(page, 'Improving')).toHaveAttribute('aria-current', 'page');
  await expect(row(page, BENCH)).toContainText('+5.9%102 → 108 kg');
  await expect(row(page, HELP)).toContainText('−12 kg36 → 24 kg');
  await topic(page, 'Declining').click(); await expect(row(page, ROW)).toContainText('−15.8%95 → 80 kg');
  await topic(page, 'Steady').click(); await expect(row(page, PULL)).toContainText('0 reps8 → 8 reps');
  await topic(page, 'No trend yet').click(); await expect(row(page, RUN)).toContainText('25 min6 sessions'); await expect(row(page, LONG)).toBeVisible();
  // Six logged weeks: one day a week; 4 sets a week plus 2 extra, cardio excluded.
  await topic(page, 'Consistency').click();
  const weeks = page.getByRole('region', { name: 'Training weeks' });
  await expect(weeks).toContainText('1 day'); await expect(weeks).toContainText('4.3 sets'); await expect(weeks).not.toContainText('before');
  await topic(page, 'Sets by muscle').click();
  const muscles = page.getByRole('region', { name: 'Sets by muscle' });
  await expect(muscles.getByRole('row', { name: /^Back/ })).toContainText('30');
  await expect(muscles.getByRole('row', { name: /^Chest/ })).toContainText('10');
  await expect(muscles).not.toContainText('Cardio');
});

test('new bests show the gain in colour and open their exercise', async ({ page }) => {
  await page.setViewportSize(phone); await seed(page, log()); await open(page); await topic(page, 'New bests').click();
  // 100 to 110 kg, counted from the first session because nothing is older than the period.
  await expect(row(page, BENCH)).toContainText('110 kg × 1+10%100 → 110 kg');
  await expect(row(page, HELP)).toContainText('−20 kg40 → 20 kg');
  await expect(page.locator('.progress-page')).not.toContainText('200');
  const colour = selector => page.locator(selector).first().evaluate(item => getComputedStyle(item).color);
  expect([await colour('.progress-page h2'), await colour('.is-best .is-up strong')]).toEqual(['rgb(196, 169, 255)', 'rgb(126, 214, 160)']);
  await row(page, HELP).click(); await expect(page.getByRole('heading', { name: HELP })).toBeVisible();
  await button(page, 'Back').click(); await expect(row(page, HELP)).toBeFocused();
});

test('the method has no period control', async ({ page }) => {
  await seed(page, log());
  for (const size of [phone, wide]) {
    await page.setViewportSize(size); await open(page); await expect(page.getByRole('group', { name: 'Period' })).toBeVisible();
    await topic(page, 'How this is calculated').click(); await expect(page.locator('.progress-page')).toContainText('never warmups');
    await expect(page.getByRole('group', { name: 'Period' })).toHaveCount(0);
  }
});

test('periods rescope everything, survive leaving the page, and a reload returns here', async ({ page }) => {
  await page.setViewportSize(wide); await seed(page, log()); await open(page);
  await topic(page, 'Declining').click(); await button(page, '4 weeks').click();
  await expect(button(page, '4 weeks')).toHaveAttribute('aria-pressed', 'true');
  // Four sessions: 90, 85 against 80, 75.
  await expect(row(page, ROW)).toContainText('87.5 → 77.5 kg');
  await row(page, ROW).click(); await expect(page.locator('.progress-exercise')).toContainText('4 sessions');
  await page.reload();
  await expect(button(page, '4 weeks')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.progress-exercise').getByRole('heading', { name: ROW })).toBeVisible();
  await button(page, 'Live').click(); await button(page, 'Progress').click();
  await expect(button(page, '4 weeks')).toHaveAttribute('aria-pressed', 'true');
  await expect(topic(page, 'Improving')).toHaveAttribute('aria-current', 'page');
  await button(page, 'Command').click(); await expect(page).toHaveURL(/\/$/); await page.reload(); await button(page, 'Training').click();
  await expect(button(page, 'Live')).toHaveAttribute('aria-pressed', 'true');
});

test('on a phone every step back returns to the same place', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 560 }); await seed(page, log()); await open(page);
  const scroll = () => page.evaluate(() => scrollY);
  // The app's Back and the browser's own both find the overview where it was left.
  for (const back of [() => button(page, 'Back').click(), () => page.goBack()]) {
    await topic(page, 'New bests').scrollIntoViewIfNeeded(); await page.evaluate(() => window.scrollTo(0, 260));
    const left = await scroll(); expect(left).toBeGreaterThan(100);
    // A real click would let the test scroll first.
    await topic(page, 'New bests').evaluate(item => item.click()); await expect(hub(page)).toHaveCount(0); await expect.poll(scroll).toBe(0); await expect(button(page, 'Back')).toBeFocused();
    await row(page, BENCH).click(); await expect(page.locator('.progress-hero')).toBeVisible(); expect(await scroll()).toBe(0);
    await back(); await expect(row(page, BENCH)).toBeFocused();
    await back(); await expect(topic(page, 'New bests')).toBeFocused(); await expect.poll(scroll).toBe(left);
  }
  expect(new URL(page.url()).pathname).toBe('/workout');
  // A workout visited on the way does not lose the place.
  const left = await scroll();
  await topic(page, 'New bests').evaluate(item => item.click()); await row(page, BENCH).click(); await page.locator('.progress-sessions button').first().click();
  await button(page, 'Back to Progress').click(); await button(page, 'Back').click(); await button(page, 'Back').click();
  await expect(hub(page)).toBeVisible(); await expect.poll(scroll).toBe(left);
  // A reload keeps the exercise open; the tab always starts at the overview.
  await exercise(page, 'Improving', BENCH); await page.reload();
  await expect(page.locator('.progress-detail').getByRole('heading', { name: BENCH })).toBeVisible();
  await button(page, 'Live').click(); await button(page, 'Progress').click(); await expect(hub(page)).toBeVisible();
});

test('the chart is read by mouse, keyboard and touch without leaving its box', async ({ page }) => {
  await page.setViewportSize(wide); await seed(page, log()); await open(page);
  await row(page, BENCH).click();
  const pane = page.locator('.progress-exercise'), chart = pane.locator('.progress-chart'), callout = pane.locator('.progress-callout');
  await expect(callout).toHaveCount(0);
  await page.locator('.progress-stage > .progress-detail').evaluate(item => Promise.all(item.getAnimations().map(animation => animation.finished)));
  const box = await chart.boundingBox();
  for (const [x, text] of [[box.x + 2, '100 kg'], [box.x + box.width - 2, '110 kg']]) {
    await page.mouse.move(x, box.y + 150); await expect(callout).toContainText(text);
    const tip = await callout.boundingBox();
    expect(tip.x).toBeGreaterThanOrEqual(box.x - 1); expect(tip.x + tip.width).toBeLessThanOrEqual(box.x + box.width + 1);
  }
  await page.mouse.move(5, 5); await expect(callout).toHaveCount(0);
  await chart.focus(); await expect(callout).toContainText('110 kg');
  await chart.press('Home'); await expect(callout).toContainText('100 kg × 1');
  await chart.press('ArrowLeft'); await expect(callout).toContainText('100 kg × 1');
  await chart.press('ArrowRight'); await expect(callout).toContainText('102 kg × 1');
  await chart.press('End'); await expect(callout).toContainText('110 kg × 1');
  await chart.press('Escape'); await expect(callout).toHaveCount(0);
  // Every session is a point; five of the six beat all earlier ones.
  await expect(chart.locator('.progress-best')).toHaveCount(5); await expect(chart.locator('.progress-dot')).toHaveCount(1);
  await expect(chart).toHaveAttribute('aria-label', /Barbell Bench Press: Estimated 1RM, 100 kg – 110 kg/);
  await topic(page, 'Consistency').click();
  const weeks = page.locator('.is-weeks.progress-chart'); await weeks.focus();
  await expect(weeks.locator('.progress-callout')).toContainText('0 sets, 0 daysThis week so far');
  await weeks.press('ArrowLeft'); await expect(weeks.locator('.progress-callout')).toContainText('5 sets, 1 day');
});

test('a long period keeps the recent verdict and shows the longer change beside it', async ({ page }) => {
  await page.setViewportSize(wide);
  // One session a week: 60 to 89 kg over 30 weeks, then 10 weeks down to 79.
  await seed(page, Array.from({ length: 40 }, (_, index) => workout(weeksAgo(40 - index), [set(BENCH, index < 30 ? 60 + index : 89 - (index - 29), 1)]))); await open(page);
  await button(page, '1 year').click();
  await topic(page, 'Declining').click(); await expect(row(page, BENCH)).toContainText('−9.1%1 yr: +31.1%'); await row(page, BENCH).click();
  const hero = page.locator('.progress-hero');
  await expect(hero.locator('.is-down')).toHaveText('−9.1%');
  await expect(hero).toContainText('last 12 weeks'); await expect(hero).toContainText('+31.1% (61 → 80 kg), last year');
});

test('headings lead their items at every width', async ({ page }) => {
  await seed(page, log());
  for (const size of [{ width: 320, height: 568 }, phone, wide]) {
    await page.setViewportSize(size); await open(page);
    const type = selector => page.locator(selector).first().evaluate(item => { const style = getComputedStyle(item); return [parseFloat(style.fontSize), Number(style.fontWeight)]; });
    const [title, cell, detail] = await Promise.all(['.progress-head h2', '.progress-cell strong', '.progress-cell small'].map(type));
    await topic(page, 'Improving').click();
    const [heading, item] = await Promise.all(['.progress-page h2', '.progress-row strong'].map(type));
    expect(title[0]).toBeGreaterThan(cell[0]); expect(cell[0]).toBeGreaterThan(detail[0] + 3);
    expect(heading[0]).toBeGreaterThanOrEqual(item[0] + 4); expect(heading[1]).toBeGreaterThan(item[1]);
  }
});

test('every topic opens its page on a phone and fits it', async ({ page }) => {
  await page.setViewportSize(phone); await seed(page, log()); await open(page);
  for (const [name, text] of [['Improving', BENCH], ['Steady', PULL], ['Declining', ROW], ['No trend yet', LONG], ['Consistency', '4.3 sets'], ['Sets by muscle', 'Chest'], ['New bests', BENCH], ['How this is calculated', 'never warmups']]) {
    await topic(page, name).click();
    await expect(page.locator('.progress-page')).toContainText(text); expect(await noOverflow(page)).toBe(true);
    await button(page, 'Back').click(); await expect(hub(page)).toBeVisible();
  }
});

test('measures switch the chart and its figures', async ({ page }) => {
  await page.setViewportSize(wide); await seed(page, log()); await open(page); await row(page, BENCH).click();
  const pane = page.locator('.progress-exercise');
  await button(pane, 'Volume').click();
  await expect(button(pane, 'Volume')).toHaveAttribute('aria-pressed', 'true');
  await expect(pane.locator('.progress-bar')).toHaveCount(6); await expect(pane.locator('.progress-line')).toHaveCount(0);
  await expect(pane.locator('.progress-hero .is-up')).toHaveCount(0); // More volume is not better by itself.
  await button(pane, 'Top weight').click(); await expect(pane.locator('.progress-line')).toHaveCount(1);
  await expect(pane.locator('.progress-reps')).toContainText('1+110');
  await exercise(page, 'Improving', HELP);
  await expect(pane.locator('.progress-hero .is-up')).toHaveText('−12 kg'); await expect(pane).toContainText('Less assistance is better.');
  await exercise(page, 'No trend yet', RUN);
  await expect(pane.locator('.progress-hero .is-up, .progress-hero .is-down')).toHaveCount(0); await expect(pane.locator('.progress-measures')).toHaveCount(0);
});

test('a session opens its workout, an edit there changes Progress, and Back returns', async ({ page }) => {
  await page.setViewportSize(phone); await seed(page, log()); await open(page);
  await exercise(page, 'Improving', BENCH);
  await page.locator('.progress-sessions button').first().click();
  await expect(page.getByLabel('Historical workout detail')).toBeVisible();
  await button(page, 'Edit workout').click();
  await button(page, `Edit ${BENCH}`).click();
  await page.getByRole('button', { name: /^Edit set/ }).last().click();
  const editor = page.getByRole('form', { name: 'Historical set editor' });
  await editor.getByRole('textbox', { name: 'Weight (kg)', exact: true }).fill('130');
  await editor.getByRole('button', { name: 'Save set', exact: true }).click();
  await button(page, 'Back to workout').click(); await button(page, 'Done editing').click();
  await button(page, 'Back to Progress').click();
  await expect(page.locator('.progress-detail').getByRole('heading', { name: BENCH })).toBeVisible();
  await expect(page.locator('.progress-facts')).toContainText('130 kg');
  await button(page, 'Back').click(); await expect(row(page, BENCH)).toBeVisible();
});

test('a deleted workout leaves Progress', async ({ page }) => {
  await page.setViewportSize(phone); await seed(page, log()); await open(page);
  await exercise(page, 'Improving', BENCH); await expect(page.locator('.progress-facts')).toContainText('110 kg');
  await page.locator('.progress-sessions button').first().click();
  await button(page, 'Edit workout').click(); await button(page, 'Delete workout').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete workout', exact: true }).click();
  await expect(page.locator('.progress-facts')).toContainText('108 kg');
  await expect(page.locator('.progress-sessions li')).toHaveCount(5);
});

test('an older workout outside the loaded history still opens', async ({ page }) => {
  const filler = Array.from({ length: 30 }, (_, index) => workout(addDays(today, -index - 1), [set('Curl', 20, 8)]));
  await page.setViewportSize(wide);
  await seed(page, [...filler, workout('2024-03-04', [set('Old favourite', 37.5, 9)], { name: 'Ancient' })]);
  await open(page); await button(page, 'All time').click(); await topic(page, 'No trend yet').click();
  await row(page, 'Old favourite').click(); await page.locator('.progress-sessions button').click();
  await expect(page.getByRole('heading', { name: 'Ancient' })).toBeVisible();
  await button(page, 'Back to Progress').click(); await expect(page.locator('.progress-exercise').getByRole('heading', { name: 'Old favourite' })).toBeVisible();
});

for (const [name, rows, text] of [
  ['no workouts', [], 'Your progress appears here after your first workout.'],
  ['a workout without sets', [workout(weeksAgo(1), [])], 'Your progress appears here after your first workout.'],
  ['only warmups', [workout(weeksAgo(1), [set(BENCH, 40, 5, { is_warmup: true })])], 'Your progress appears here after your first workout.'],
  ['one workout', [workout(today, [set(BENCH, 80, 5)])], 'Not enough sessions for a trend yet'],
  ['only old workouts', [workout('2024-03-04', [set(BENCH, 80, 5)])], 'No workouts in the last 12 weeks'],
  ['only cardio', [workout(weeksAgo(1), [set(RUN, 0, 20)])], 'Not enough sessions for a trend yet'],
]) test(`says what is known with ${name}`, async ({ page }, info) => {
  await page.setViewportSize(phone); await seed(page, rows); await open(page);
  await expect(page.locator('.training-progress')).toContainText(text);
  await page.screenshot({ path: info.outputPath('state.png'), fullPage: true });
  await expect(page.locator('.training-progress')).not.toContainText(/NaN|Infinity|undefined|null/);
  if (name === 'only old workouts') { await button(page, 'Show all time').click(); await expect(button(page, 'All')).toHaveAttribute('aria-pressed', 'true'); }
  if (await hub(page).count()) {
    await topic(page, 'No trend yet').click();
    await page.locator('.progress-row').first().click(); await expect(page.locator('.progress-detail .progress-chart')).toBeVisible();
    await expect(page.locator('.training-progress')).not.toContainText(/NaN|Infinity|undefined|null/);
  }
  expect(await noOverflow(page)).toBe(true);
});

test('two workouts on one day are one session, and a typing mistake is pointed out', async ({ page }) => {
  await page.setViewportSize(wide);
  const rows = log(); rows.push(workout(weeksAgo(1), [set(BENCH, 1080, 1)], { id: 'second' }));
  await seed(page, rows); await open(page); await row(page, BENCH).click();
  const pane = page.locator('.progress-exercise');
  await expect(pane.locator('.progress-sessions li')).toHaveCount(6);
  await expect(pane).toContainText('is far above your other sessions. It may be a typing mistake.');
  await expect(pane.locator('.progress-hero')).toContainText('+5.9%'); // The middle of three ignores it.
  await button(pane, 'Check the workout').click(); 
  await page.getByRole('button', { name: new RegExp(BENCH) }).click();
  await expect(page.getByLabel('Historical workout detail')).toContainText(/1,?080/);
});

test('a read that started before a deletion cannot bring the workout back', async ({ page }) => {
  await page.setViewportSize(phone); await seed(page, log(), { 'qa-progress-delay': '4000' }); await open(page);
  await expect(page.getByRole('status', { name: 'Loading progress...' })).toBeVisible();
  await button(page, 'History').click(); await page.getByRole('button', { name: new RegExp(`Workout ${weeksAgo(1)}`) }).click();
  await button(page, 'Edit workout').click(); await button(page, 'Delete workout').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete workout', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await button(page, 'Progress').click();
  await topic(page, 'Improving').click({ timeout: 9000 });
  // Five sessions are left: the means of 100, 102 and of 106, 108.
  await expect(row(page, BENCH)).toContainText('108 kg × 1+5.9%101 → 107 kg', { timeout: 9000 });
});

test('a failed load explains itself and can be retried; old data stays readable', async ({ page }) => {
  await page.setViewportSize(phone); await seed(page, log(), { 'qa-progress-fail': '1' }); await open(page);
  await expect(page.getByRole('alert')).toContainText('Progress could not be loaded.');
  await flag(page, 'qa-progress-fail', null); await button(page, 'Try again').click();
  await expect(hub(page)).toBeVisible(); await expect(page.getByRole('alert')).toHaveCount(0);
  // Deleting a workout refreshes the data; that read now fails.
  await flag(page, 'qa-progress-fail', '1'); await exercise(page, 'Improving', BENCH); await page.locator('.progress-sessions button').first().click();
  await button(page, 'Edit workout').click(); await button(page, 'Delete workout').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete workout', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('This may be out of date.');
  await expect(page.getByRole('heading', { name: BENCH })).toBeVisible();
});

test('a slow connection shows placeholders once, then reopens at once and without another read', async ({ page }) => {
  await page.setViewportSize(phone); await seed(page, log(), { 'qa-progress-delay': '900' }); await open(page);
  await expect(page.getByRole('status', { name: 'Loading progress...' })).toBeVisible();
  await expect(hub(page)).toBeVisible();
  const reads = await page.evaluate(() => localStorage.getItem('qa-progress-reads'));
  await button(page, 'Live').click(); await button(page, 'Progress').click();
  await expect(hub(page)).toBeVisible({ timeout: 300 });
  expect(await page.evaluate(() => localStorage.getItem('qa-progress-reads'))).toBe(reads);
});

test('one account never sees another account’s progress', async ({ page }) => {
  await page.setViewportSize(wide);
  await seed(page, [...log(), workout(weeksAgo(2), [set('Private B lift', 50, 5)], { id: 'b', user_id: 'qa-user-b' })]);
  await open(page); await expect(row(page, BENCH)).toBeVisible(); await button(page, '4 weeks').click();
  await expect(page.locator('.training-progress')).not.toContainText('Private B lift');
  await page.evaluate(() => window.__qaSignIn('qa-user-b'));
  await expect(page.locator('.training-progress')).toHaveCount(0);
  await button(page, 'Progress').click();
  await topic(page, 'No trend yet').click(); await expect(row(page, 'Private B lift')).toBeVisible(); await expect(row(page, BENCH)).toHaveCount(0);
  await expect(button(page, '12 weeks')).toHaveAttribute('aria-pressed', 'true');
});

for (const [width, height] of [[320, 568], [375, 812], [390, 844], [430, 932], [768, 1024], [1024, 768], [1440, 900], [1920, 1080]]) for (const language of ['en', 'it']) test(`fits ${width}×${height} in ${language}`, async ({ page }, info) => {
  await page.setViewportSize({ width, height }); await seed(page, log(), {}, language);
  await page.goto('/workout'); await page.getByRole('button', { name: /^Progress/ }).click();
  await expect(page.locator('.progress-cell').first()).toBeVisible();
  const check = async () => {
    expect(await noOverflow(page)).toBe(true);
    expect(await page.evaluate(() => [...document.querySelectorAll('.training-progress button, .training-progress summary')].filter(item => {
      const box = item.getBoundingClientRect(), after = getComputedStyle(item, '::after');
      return box.height + (after.content !== 'none' ? 8 : 0) < 44;
    }).map(item => item.textContent))).toEqual([]);
    // No text is cut off or runs outside the page.
    expect(await page.evaluate(() => [...document.querySelectorAll('.training-progress :is(strong, small, p, h2, h3, td, th, dd, dt, time, span)')].filter(item => {
      const box = item.getBoundingClientRect(); return box.width > 1 && (box.right > innerWidth + 1 || box.left < -1 || item.scrollWidth > item.clientWidth + 1 && getComputedStyle(item).display !== 'inline');
    }).map(item => item.textContent.slice(0, 40)))).toEqual([]);
  };
  await check(); await page.screenshot({ path: info.outputPath('overview.png'), fullPage: true });
  for (const id of ['up', 'other', 'weeks', 'muscles', 'bests', 'method']) {
    await page.locator(`[data-page=${id}]`).click(); await expect(page.locator('.progress-page')).toBeVisible(); await check();
    await page.screenshot({ path: info.outputPath(`${id}.png`), fullPage: true });
    if (width < 900) await page.locator('.progress-back').click();
  }
  await page.locator('[data-page=up]').click(); await page.locator('.progress-row').first().click(); await expect(page.locator('.progress-exercise .progress-chart')).toBeVisible(); await check();
  await page.screenshot({ path: info.outputPath('detail.png'), fullPage: true });
});

test('reduced motion removes the slide', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' }); await page.setViewportSize(phone); await seed(page, log()); await open(page);
  await exercise(page, 'Improving', BENCH);
  expect(await page.locator('.progress-detail').evaluate(item => getComputedStyle(item).animationName)).toBe('none');
});

test('three years of training stay quick and readable', async ({ page }) => {
  const rows = Array.from({ length: 450 }, (_, index) => workout(addDays(today, -Math.round(index * 2.4)), [BENCH, ROW, PULL, HELP].flatMap(name => Array.from({ length: 4 }, (_, item) => set(name, name === PULL ? 0 : 60 + item, 5 + item)))));
  await page.setViewportSize(wide); await seed(page, rows); await open(page);
  await topic(page, 'Consistency').click(); await expect(page.locator('.is-weeks.progress-chart')).toBeVisible();
  const took = await page.evaluate(async () => { const start = performance.now(); [...document.querySelectorAll('.progress-ranges button')].at(-1).click(); await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))); return performance.now() - start; });
  expect(took).toBeLessThan(1000);
  await expect(page.locator('.is-weeks .progress-day')).toHaveCount(0); // Months, without the day rows.
  await exercise(page, 'Steady', BENCH); expect(await page.locator('.progress-dot, .progress-best').count()).toBeLessThan(5);
});
