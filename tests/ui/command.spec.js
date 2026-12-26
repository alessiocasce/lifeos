import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route('**/*', (route) => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
});

test('quiet Command has no invented metrics or missing-data nags', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('qa-workouts', '[]'));
  await page.goto('/');
  await expect(page.getByText('No dated commitments need your attention here.')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Recorded today' })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Open loops' })).toHaveCount(0);
  await expect(page.getByText(/missing sleep|missing habit|spend|0h sleep/i)).toHaveCount(0);
});

test('unavailable calendar is distinguished from a quiet day', async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem('qa-workouts', '[]'); localStorage.setItem('qa-calendar-fail', 'true'); });
  await page.goto('/');
  await expect(page.getByRole('alert')).toContainText('could not be refreshed');
  await expect(page.getByText('No dated commitments need your attention here.')).toHaveCount(0);
});

test('Home opens the exact record and completes a memo in place, with Undo', async ({ page }) => {
  await page.addInitScript(() => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(new Date());
    localStorage.setItem('qa-workouts', '[]');
    localStorage.setItem('qa-calendar', JSON.stringify([{ id: 'qa-event', title: 'Release planning', event_date: today, start_time: '23:30', status: 'planned', location: 'Studio' }]));
    localStorage.setItem('qa-memos', JSON.stringify([{ id: 'qa-memo', title: 'Review the checklist', memo_date: today, status: 'open' }]));
  });
  await page.goto('/');
  await page.getByRole('region', { name: "Today's agenda" }).getByRole('button', { name: /Release planning/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Release planning' });
  await expect(sheet).toContainText('Studio');
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await expect(page).toHaveURL(/\/$/);
  const loops = page.getByRole('region', { name: 'Open loops' }), stored = () => page.evaluate(() => JSON.parse(localStorage.getItem('qa-memos'))[0].status);
  await loops.getByRole('button', { name: 'Mark memo done' }).click();
  await expect(loops).toHaveCount(0);
  await expect.poll(stored).toBe('done');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(loops).toContainText('Review the checklist');
  await expect.poll(stored).toBe('open');
});

test('Home suggests the template done longest ago and links the week to its recap', async ({ page }) => {
  await page.addInitScript(() => {
    const day = offset => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(new Date(Date.now() + offset * 86400000));
    const template = (id, name) => ({ id, user_id: 'qa-user-a', name, color_key: 'blue', icon_key: 'chest', created_at: new Date().toISOString(), workout_template_exercises: [{ id: `${id}-x`, template_id: id, exercise: 'Lat Pulldown', exercise_order: 1 }] });
    const workout = (id, templateId, offset) => ({ id, user_id: 'qa-user-a', name: templateId, template_id: templateId, performed_on: day(offset), started_at: new Date(Date.now() + offset * 86400000 - 3600000).toISOString(), ended_at: new Date(Date.now() + offset * 86400000).toISOString(), workout_sets: [] });
    localStorage.setItem('qa-templates', JSON.stringify([template('push', 'Push day'), template('pull', 'Pull day')]));
    localStorage.setItem('qa-workouts', JSON.stringify([workout('w1', 'push', -9), workout('w2', 'pull', -8), workout('w3', 'push', -7)]));
    localStorage.setItem('qa-projects', JSON.stringify([{ id: '11111111-1111-4111-8111-111111111112', name: 'Thesis', status: 'active', goal_type: 'hours', target_value: 10, project_sessions: [{ id: 's1', project_id: '11111111-1111-4111-8111-111111111112', started_at: new Date(Date.now() - 1000).toISOString(), ended_at: new Date().toISOString(), duration_minutes: 90 }] }]));
  });
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'Next workout' })).toContainText('Pull day');
  await page.getByRole('region', { name: 'This week' }).getByRole('button').click();
  await expect(page).toHaveURL(/\/recap$/);
  await expect(page.getByRole('region', { name: 'Projects' })).toContainText('1 h 30 min');
  await page.getByRole('button', { name: 'Write it up with Companion' }).click();
  await expect(page).toHaveURL(/\/assistant$/);
  await expect(page.getByTestId('brain-message-input')).toHaveValue(/do not record, create or change anything[\s\S]*Thesis \(1 h 30 min\)/);
  await expect(page.getByTestId('brain-message-list')).not.toContainText('Thesis');
});

test('a week with nothing recorded says so', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('qa-workouts', '[]'));
  await page.goto('/recap');
  await expect(page.getByText('Nothing recorded in this week.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Write it up with Companion' })).toHaveCount(0);
});

test('search and quick add open a filled form and never save alone', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('qa-expenses', JSON.stringify([{ id: 'old', vendor: 'Coffee shop', category: 'Food', amount: 3, spent_on: '2026-01-10' }])));
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Search or add' })).toBeVisible();
  await page.keyboard.press('Control+k');
  const search = page.getByRole('dialog', { name: 'Search or add' });
  await search.getByRole('searchbox').fill('12,50 coffee shop');
  await search.getByRole('button', { name: /Add expense/ }).click();
  const form = page.getByRole('form', { name: 'New expense' });
  await expect(form.getByLabel('Amount', { exact: true })).toHaveValue('12,5');
  await expect(form.getByLabel('Where or what', { exact: true })).toHaveValue(/coffee shop/i);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('qa-expenses')).length)).toBe(1);
  await form.getByRole('button', { name: 'Save expense' }).click();
  await expect(form).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('qa-expenses')).length)).toBe(2);
});

test('an app icon shortcut opens its form once', async ({ page }) => {
  await page.goto('/memos?new=memo');
  await expect(page.getByRole('dialog', { name: 'New memo' })).toBeVisible();
  await expect(page).toHaveURL(/\/memos$/);
  await page.keyboard.press('Escape');
  await page.reload();
  await expect(page.getByRole('button', { name: 'Create memo' })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('coming back to a screen finds the place it was left at', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 600 });
  await page.addInitScript(() => {
    localStorage.setItem('qa-workouts', '[]');
    localStorage.setItem('qa-memos', JSON.stringify(Array.from({ length: 30 }, (_, index) => ({ id: `m${index}`, title: `Memo ${index}`, memo_date: '2026-01-02', status: 'open' }))));
  });
  await page.goto('/memos');
  await expect(page.getByText('Memo 29', { exact: true })).toBeAttached();
  await page.evaluate(() => window.scrollTo(0, 700));
  await page.waitForTimeout(100);
  await page.getByRole('button', { name: 'Command', exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeLessThan(5);
  await page.goBack();
  await expect(page).toHaveURL(/\/memos$/);
  await expect.poll(() => page.evaluate(() => Math.round(window.scrollY))).toBeGreaterThan(680);
});

for (const [width, height] of [[375, 812], [390, 844], [393, 852], [430, 932], [1280, 800], [1440, 900], [1920, 1080]]) {
  test(`populated Command fits ${width}x${height}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height });
    await page.addInitScript(() => {
      const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
      localStorage.setItem('qa-calendar', JSON.stringify([{ id: 'qa-event', title: 'Release planning with the engineering team', event_date: today, start_time: '18:30', end_time: '19:30', status: 'planned' }, { id: 'qa-cancelled', title: 'Cancelled item must stay hidden', event_date: today, status: 'cancelled' }]));
      localStorage.setItem('qa-memos', JSON.stringify([{ id: 'qa-memo', title: 'Review the release checklist before publishing', memo_date: today, memo_time: '17:00', status: 'open' }, { id: 'qa-memo-done', title: 'Completed memo must stay hidden', memo_date: today, status: 'done' }]));
      localStorage.setItem('qa-health', JSON.stringify([{ id: 'qa-health', logged_on: today, sleep_hours: 5.5, hygiene: { creatine: { count: 1, times: ['14:00'] } } }]));
    });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto('/');
    await expect(page.getByRole('region', { name: "Today's agenda" })).toContainText('Release planning');
    await expect(page.getByRole('region', { name: 'Open loops' })).toContainText('release checklist');
    await expect(page.getByRole('region', { name: 'Recorded today' })).toContainText('5 h 30 min of sleep');
    await expect(page.getByText('Cancelled item must stay hidden')).toHaveCount(0);
    await expect(page.getByText('Completed memo must stay hidden')).toHaveCount(0);
    await page.screenshot({ path: info.outputPath('command.png'), fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.getByRole('region', { name: 'Active work' }).getByRole('button', { name: /Active Training/ }).click();
    await expect(page.getByRole('button', { name: 'Exercise' })).toBeVisible();
    expect(errors).toEqual([]);
  });
}
