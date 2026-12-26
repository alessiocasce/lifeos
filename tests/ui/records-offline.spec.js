import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
  await page.addInitScript(() => {
    if (localStorage.getItem('offline-seeded')) return;
    localStorage.setItem('offline-seeded', '1');
    for (const key of ['qa-expenses', 'qa-memos', 'qa-calendar']) localStorage.setItem(key, '[]');
  });
});

const network = (page, up) => page.evaluate(online => { if (online) localStorage.removeItem('qa-network-down'); else localStorage.setItem('qa-network-down', '1'); }, up);
const stored = (page, key) => page.evaluate(name => JSON.parse(localStorage.getItem(name) || '[]').length, key);

test('an expense, a memo and an event saved offline survive reopening and arrive once', async ({ page }) => {
  await page.goto('/finances');
  await expect(page.getByText('No expenses this month.')).toBeVisible();
  await network(page, false);
  await page.getByRole('button', { name: 'New expense', exact: true }).click();
  await page.getByLabel('Amount', { exact: true }).fill('12,50');
  await page.getByLabel('Where or what').fill('Bar');
  await page.getByRole('button', { name: 'Save expense', exact: true }).click();
  await expect(page.locator('.record-list article').filter({ hasText: 'Bar' })).toBeVisible();

  await page.goto('/memos');
  await page.getByRole('button', { name: 'Create memo', exact: true }).click();
  await page.getByRole('dialog').getByRole('textbox').first().fill('Call the plumber');
  await page.getByRole('dialog').getByRole('button', { name: /^Save/ }).click();
  await expect(page.locator('article').filter({ hasText: 'Call the plumber' })).toBeVisible();

  await page.goto('/calendar');
  await page.getByRole('button', { name: 'New event', exact: true }).click();
  await page.getByRole('dialog').getByRole('textbox').first().fill('Football');
  await page.getByRole('dialog').getByRole('button', { name: /^Save/ }).click();
  await expect(page.locator('article').filter({ hasText: 'Football' })).toBeVisible();

  // Closed and reopened while still offline: everything is there and nothing has been sent.
  for (const [path, text, key] of [['/finances', 'Bar', 'qa-expenses'], ['/memos', 'Call the plumber', 'qa-memos'], ['/calendar', 'Football', 'qa-calendar']]) {
    await page.goto(path);
    await expect(page.locator('article').filter({ hasText: text })).toHaveCount(1);
    expect(await stored(page, key)).toBe(0);
  }
  await network(page, true);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  for (const key of ['qa-expenses', 'qa-memos', 'qa-calendar']) await expect.poll(() => stored(page, key)).toBe(1);
  await page.reload();
  await expect(page.locator('article').filter({ hasText: 'Football' })).toHaveCount(1);
  for (const key of ['qa-expenses', 'qa-memos', 'qa-calendar']) expect(await stored(page, key)).toBe(1);
});

test('closing the app right after a deletion still deletes', async ({ page }) => {
  await page.goto('/memos');
  await page.getByRole('button', { name: 'Create memo', exact: true }).click();
  await page.getByRole('dialog').getByRole('textbox').first().fill('Short lived');
  await page.getByRole('dialog').getByRole('button', { name: /^Save/ }).click();
  const row = page.locator('article').filter({ hasText: 'Short lived' });
  await expect(row).toBeVisible();
  await row.getByRole('button', { name: /Short lived/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete memo', exact: true }).click();
  await expect(row).toHaveCount(0);
  await page.goto('/finances');
  await page.goto('/memos');
  await expect(page.getByText('No memos.')).toBeVisible();
  await expect.poll(() => stored(page, 'qa-memos')).toBe(0);
});
