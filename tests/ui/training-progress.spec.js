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
const open = async page => { await page.goto('/workout'); await button(page, 'Progress').click(); };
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

test('the overview states every verdict with correct numbers', async ({ page }) => {
  await page.setViewportSize(wide); await seed(page, log()); await open(page);
  await expect(page.getByRole('heading', { name: '2 of 4 exercises improving' })).toBeVisible();
  await expect(page.locator('.progress-head')).toContainText('1 steady, 1 down. Your first sessions against your latest, in the last 12 weeks.');
  // Medians of three: 102 to 108 kg, 95 to 80 kg, 36 to 24 kg of assistance.
  const up = page.getByRole('region', { name: 'Improving' }), down = page.getByRole('region', { name: 'Declining' });
  await expect(up.locator('.progress-row', { hasText: BENCH })).toContainText('+5.9%102 → 108 kg');
  await expect(up.locator('.progress-row', { hasText: HELP })).toContainText('−12 kg36 → 24 kg');
  await expect(down).toContainText('−15.8%95 → 80 kg');
  await expect(page.getByRole('region', { name: 'Steady' })).toContainText('0 reps8 → 8 reps');
  await expect(page.getByRole('region', { name: 'Cardio' })).toContainText('25 min6 sessions');
  await expect(page.getByRole('region', { name: 'Too early to tell' })).toContainText(LONG);
  // Six logged weeks: one day a week; 4 sets a week plus 2 extra, cardio excluded.
  const weeks = page.getByRole('region', { name: 'Training weeks' });
  await expect(weeks).toContainText('1 day'); await expect(weeks).toContainText('4.3 sets'); await expect(weeks).not.toContainText('before');
  const muscles = page.getByRole('region', { name: 'Sets by muscle' });
  await expect(muscles.getByRole('row', { name: /^Back/ })).toContainText('30');
  await expect(muscles.getByRole('row', { name: /^Chest/ })).toContainText('10');
  await expect(muscles).not.toContainText('Cardio');
  await expect(page.getByRole('region', { name: 'New bests' })).toContainText(`${BENCH}Estimated 1RM 110 kg`);
  await expect(page.getByRole('region', { name: 'New bests' })).not.toContainText('200');
});

test('periods rescope everything, survive leaving the page, and a reload returns here', async ({ page }) => {
  await page.setViewportSize(wide); await seed(page, log()); await open(page);
  await row(page, ROW).click();
  await expect(page.locator('.progress-pane').getByRole('heading', { name: ROW })).toBeVisible();
  await button(page, '4 weeks').click();
  await expect(button(page, '4 weeks')).toHaveAttribute('aria-pressed', 'true');
  // Four sessions: 90, 85 against 80, 75.
  await expect(row(page, ROW)).toContainText('87.5 → 77.5 kg');
  await expect(page.locator('.progress-pane')).toContainText('4 sessions');
  await button(page, 'Live').click(); await button(page, 'Progress').click();
  await expect(button(page, '4 weeks')).toHaveAttribute('aria-pressed', 'true');
  await expect(row(page, ROW)).toHaveAttribute('aria-current', 'true');
  await page.reload();
  await expect(button(page, '4 weeks')).toHaveAttribute('aria-pressed', 'true');
  await expect(row(page, ROW)).toHaveAttribute('aria-current', 'true');
  await button(page, 'Command').click(); await expect(page).toHaveURL(/\/$/); await page.reload(); await button(page, 'Training').click();
  await expect(button(page, 'Live')).toHaveAttribute('aria-pressed', 'true');
});

test('on a phone an exercise opens over the list; Back and the browser both return to the same place', async ({ page }) => {
  await page.setViewportSize(phone); await seed(page, log()); await open(page);
  await row(page, ROW).scrollIntoViewIfNeeded();
  const scroll = await page.evaluate(() => scrollY);
  await row(page, ROW).click();
  await expect(page.getByRole('heading', { name: ROW })).toBeVisible();
  await expect(page.locator('.progress-ledger')).toHaveCount(0);
  await expect(button(page, 'Back')).toBeFocused();
  expect(await page.evaluate(() => scrollY)).toBe(0);
  await button(page, 'Back').click();
  await expect(row(page, ROW)).toBeFocused();
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(scroll);
  await row(page, BENCH).click(); await expect(page.locator('.progress-detail')).toBeVisible();
  await page.goBack(); await expect(row(page, BENCH)).toBeFocused();
  expect(new URL(page.url()).pathname).toBe('/workout');
  await row(page, BENCH).click(); await page.reload();
  await expect(page.locator('.progress-detail').getByRole('heading', { name: BENCH })).toBeVisible();
  await button(page, 'Back').click(); await expect(row(page, BENCH)).toBeVisible();
  // Only a reload or a visit to a workout keeps the exercise open; the tab starts at the overview.
  await row(page, BENCH).click(); await button(page, 'Live').click(); await button(page, 'Progress').click();
  await expect(page.locator('.progress-ledger')).toBeVisible();
});

test('the chart is read by mouse, keyboard and touch without leaving its box', async ({ page }) => {
  await page.setViewportSize(wide); await seed(page, log()); await open(page);
  await row(page, BENCH).click();
  const pane = page.locator('.progress-pane'), chart = pane.locator('.progress-chart'), callout = pane.locator('.progress-callout');
  await expect(callout).toHaveCount(0);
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
  const weeks = page.locator('.is-weeks'); await weeks.focus();
  await expect(weeks.locator('.progress-callout')).toContainText('0 sets, 0 daysThis week so far');
  await weeks.press('ArrowLeft'); await expect(weeks.locator('.progress-callout')).toContainText('5 sets, 1 day');
});

test('measures switch the chart and its figures', async ({ page }) => {
  await page.setViewportSize(wide); await seed(page, log()); await open(page); await row(page, BENCH).click();
  const pane = page.locator('.progress-pane');
  await button(pane, 'Volume').click();
  await expect(button(pane, 'Volume')).toHaveAttribute('aria-pressed', 'true');
  await expect(pane.locator('.progress-bar')).toHaveCount(6); await expect(pane.locator('.progress-line')).toHaveCount(0);
  await expect(pane.locator('.progress-hero .is-up')).toHaveCount(0); // More volume is not better by itself.
  await button(pane, 'Top weight').click(); await expect(pane.locator('.progress-line')).toHaveCount(1);
  await expect(pane.locator('.progress-reps')).toContainText('1+110');
  await row(page, HELP).click();
  await expect(pane.locator('.progress-hero .is-up')).toHaveText('−12 kg'); await expect(pane).toContainText('Less assistance is better.');
  await row(page, RUN).click();
  await expect(pane.locator('.progress-hero .is-up, .progress-hero .is-down')).toHaveCount(0); await expect(pane.locator('.progress-measures')).toHaveCount(0);
});

test('a session opens its workout, an edit there changes Progress, and Back returns', async ({ page }) => {
  await page.setViewportSize(phone); await seed(page, log()); await open(page);
  await row(page, BENCH).click();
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
  await row(page, BENCH).click(); await expect(page.locator('.progress-facts')).toContainText('110 kg');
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
  await open(page); await button(page, 'All time').click(); await page.getByRole('region', { name: 'Not trained recently' }).getByRole('button', { name: 'Show', exact: true }).click();
  await row(page, 'Old favourite').click(); await page.locator('.progress-sessions button').click();
  await expect(page.getByRole('heading', { name: 'Ancient' })).toBeVisible();
  await button(page, 'Back to Progress').click(); await expect(row(page, 'Old favourite')).toHaveAttribute('aria-current', 'true');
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
  if (await page.locator('.progress-row').count()) {
    await page.locator('.progress-row').first().click(); await expect(page.locator('.progress-detail .progress-chart')).toBeVisible();
    await expect(page.locator('.training-progress')).not.toContainText(/NaN|Infinity|undefined|null/);
  }
  expect(await noOverflow(page)).toBe(true);
});

test('two workouts on one day are one session, and a typing mistake is pointed out', async ({ page }) => {
  await page.setViewportSize(wide);
  const rows = log(); rows.push(workout(weeksAgo(1), [set(BENCH, 1080, 1)], { id: 'second' }));
  await seed(page, rows); await open(page); await row(page, BENCH).click();
  const pane = page.locator('.progress-pane');
  await expect(pane.locator('.progress-sessions li')).toHaveCount(6);
  await expect(pane).toContainText('is far above your other sessions. It may be a typing mistake.');
  await expect(row(page, BENCH)).toContainText('+5.9%'); // The middle of three ignores it.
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
  // Five sessions are left: the means of 100, 102 and of 106, 108.
  await expect(row(page, BENCH)).toContainText('108 kg × 1+5.9%101 → 107 kg', { timeout: 9000 });
});

test('choosing an exercise far down the page brings its panel into view', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 600 }); await seed(page, log()); await open(page);
  const best = page.getByRole('region', { name: 'New bests' }).getByRole('button', { name: /Barbell Bench Press/ });
  await page.evaluate(() => window.scrollTo(0, 900)); await best.click();
  await expect(page.locator('.progress-pane').getByRole('heading', { name: BENCH })).toBeInViewport();
});

test('a failed load explains itself and can be retried; old data stays readable', async ({ page }) => {
  await page.setViewportSize(phone); await seed(page, log(), { 'qa-progress-fail': '1' }); await open(page);
  await expect(page.getByRole('alert')).toContainText('Progress could not be loaded.');
  await flag(page, 'qa-progress-fail', null); await button(page, 'Try again').click();
  await expect(row(page, BENCH)).toBeVisible(); await expect(page.getByRole('alert')).toHaveCount(0);
  // Deleting a workout refreshes the data; that read now fails.
  await flag(page, 'qa-progress-fail', '1'); await row(page, BENCH).click(); await page.locator('.progress-sessions button').first().click();
  await button(page, 'Edit workout').click(); await button(page, 'Delete workout').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete workout', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('This may be out of date.');
  await expect(page.getByRole('heading', { name: BENCH })).toBeVisible();
});

test('a slow connection shows placeholders once, then reopens at once and without another read', async ({ page }) => {
  await page.setViewportSize(phone); await seed(page, log(), { 'qa-progress-delay': '900' }); await open(page);
  await expect(page.getByRole('status', { name: 'Loading progress...' })).toBeVisible();
  await expect(row(page, BENCH)).toBeVisible();
  const reads = await page.evaluate(() => localStorage.getItem('qa-progress-reads'));
  await button(page, 'Live').click(); await button(page, 'Progress').click();
  await expect(row(page, BENCH)).toBeVisible({ timeout: 300 });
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
  await expect(row(page, 'Private B lift')).toBeVisible(); await expect(row(page, BENCH)).toHaveCount(0);
  await expect(button(page, '12 weeks')).toHaveAttribute('aria-pressed', 'true');
});

for (const [width, height] of [[320, 568], [375, 812], [390, 844], [430, 932], [768, 1024], [1024, 768], [1440, 900], [1920, 1080]]) for (const language of ['en', 'it']) test(`fits ${width}×${height} in ${language}`, async ({ page }, info) => {
  await page.setViewportSize({ width, height }); await seed(page, log(), {}, language);
  await page.goto('/workout'); await page.getByRole('button', { name: /^Progress/ }).click();
  await expect(page.locator('.progress-row').first()).toBeVisible();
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
  if (width < 1024) { await page.locator('.progress-row').first().click(); await expect(page.locator('.progress-detail')).toBeVisible(); await check(); await page.screenshot({ path: info.outputPath('detail.png'), fullPage: true }); }
  else await expect(page.locator('.progress-pane .progress-chart')).toBeVisible();
});

test('reduced motion removes the slide', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' }); await page.setViewportSize(phone); await seed(page, log()); await open(page);
  await row(page, BENCH).click();
  expect(await page.locator('.progress-detail').evaluate(item => getComputedStyle(item).animationName)).toBe('none');
});

test('three years of training stay quick and readable', async ({ page }) => {
  const rows = Array.from({ length: 450 }, (_, index) => workout(addDays(today, -Math.round(index * 2.4)), [BENCH, ROW, PULL, HELP].flatMap(name => Array.from({ length: 4 }, (_, item) => set(name, name === PULL ? 0 : 60 + item, 5 + item)))));
  await page.setViewportSize(wide); await seed(page, rows); await open(page);
  await expect(row(page, BENCH)).toBeVisible();
  const took = await page.evaluate(async () => { const start = performance.now(); [...document.querySelectorAll('.progress-ranges button')].at(-1).click(); await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))); return performance.now() - start; });
  expect(took).toBeLessThan(1000);
  await expect(page.locator('.is-weeks .progress-day')).toHaveCount(0); // Months, without the day rows.
  expect(await page.locator('.progress-pane .progress-dot, .progress-pane .progress-best').count()).toBeLessThan(5);
});
