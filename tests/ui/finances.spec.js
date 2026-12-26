import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route('**/*', (route) => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
  await page.addInitScript(() => {
    if (sessionStorage.getItem('qa-finances-seeded')) return;
    sessionStorage.setItem('qa-finances-seeded', 'true');
    const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' }).format(new Date());
    localStorage.setItem('qa-expenses', JSON.stringify([
      { id: 'qa-coffee', vendor: 'Coffee shop', category: 'Food', amount: 4.5, spent_on: today, notes: 'After training' },
      { id: 'qa-gym', vendor: 'Gym membership', category: 'Training', amount: 40, spent_on: today },
      { id: 'qa-old', vendor: 'Old train ticket', category: 'Transport', amount: 20, spent_on: '2025-01-12' },
    ]));
  });
});

const newExpense = async page => { await page.getByRole('button', { name: 'New expense', exact: true }).click(); return page.getByRole('form', { name: 'New expense' }); };
const month = page => page.getByRole('region', { name: 'Expenses this month' });
const stored = page => page.evaluate(() => JSON.parse(localStorage.getItem('qa-expenses')));

test('expense capture, comma decimals, custom category, edit, delete with Undo and reload', async ({ page }) => {
  await page.goto('/finances');
  const capture = await newExpense(page);
  await expect(capture.getByLabel('Amount', { exact: true })).toBeFocused();
  await capture.getByLabel('Where or what', { exact: true }).fill('Bookshop');
  await capture.getByLabel('Amount', { exact: true }).fill('12,50');
  await capture.getByLabel('Category', { exact: true }).selectOption({ label: 'New category…' });
  await capture.getByLabel('Category', { exact: true }).fill('Learning');
  await capture.getByLabel('Notes', { exact: true }).fill('Technical reference');
  await capture.getByRole('button', { name: 'Save expense', exact: true }).click();
  await expect(page.getByText('Expense saved', { exact: true })).toBeVisible();
  const row = page.locator('article').filter({ hasText: 'Bookshop' });
  await expect(row).toContainText('€12.50');
  await expect(row).toContainText('Learning');
  await row.getByRole('button').click();
  const edit = page.getByRole('form', { name: 'Edit expense' });
  await edit.getByLabel('Where or what', { exact: true }).fill('Bookshop revised');
  await edit.getByLabel('Amount', { exact: true }).fill('15');
  await edit.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Bookshop revised', { exact: true })).toBeVisible();
  await page.reload();
  const revised = page.locator('article').filter({ hasText: 'Bookshop revised' });
  const remove = async () => { await revised.getByRole('button').click(); await page.getByRole('dialog').getByRole('button', { name: 'Delete expense', exact: true }).click(); await expect(revised).toHaveCount(0); };
  await remove();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(revised).toHaveCount(1);
  expect((await stored(page)).some(item => item.vendor === 'Bookshop revised')).toBe(true);
  await remove();
  await expect.poll(async () => (await stored(page)).some(item => item.vendor === 'Bookshop revised'), { timeout: 15000 }).toBe(false);
  await page.reload();
  await expect(page.getByText('Coffee shop', { exact: true })).toBeVisible();
  await expect(revised).toHaveCount(0);
});

test('selected month controls the list and real category totals without duplicate rows', async ({ page }) => {
  await page.goto('/finances');
  await expect(page.getByText('Coffee shop', { exact: true })).toHaveCount(1);
  await expect(page.getByRole('region', { name: 'By category' })).toContainText('€40.00');
  await expect(page.getByRole('group', { name: 'Spent this month' })).toContainText('€44.50');
  await page.getByLabel('Choose month', { exact: true }).fill('2025-01');
  await expect(month(page)).toContainText('Old train ticket');
  await expect(month(page)).not.toContainText('Coffee shop');
  await page.getByRole('button', { name: 'Next month' }).click();
  await expect(page.getByLabel('Choose month', { exact: true })).toHaveValue('2025-02');
  await expect(page.getByText('No expenses this month.', { exact: true })).toBeVisible();
});

test('a known vendor brings its usual category', async ({ page }) => {
  await page.goto('/finances');
  const capture = await newExpense(page);
  await capture.getByLabel('Where or what', { exact: true }).fill('gym');
  await capture.getByRole('group', { name: 'Used before' }).getByRole('button', { name: /Gym membership/ }).click();
  await expect(capture.getByLabel('Where or what', { exact: true })).toHaveValue('Gym membership');
  await expect(capture.getByLabel('Category', { exact: true })).toHaveValue('Training');
});

test('the optional budget shows what is left and can be removed', async ({ page }) => {
  await page.goto('/finances');
  await page.getByRole('button', { name: 'Set a monthly budget' }).click();
  const form = page.getByRole('form', { name: 'Monthly budget' });
  await form.getByLabel('Amount').fill('100');
  await form.getByRole('button', { name: 'Save budget' }).click();
  await expect(page.getByRole('button', { name: /€55\.50 left/ })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: /€55\.50 left/ }).click();
  await form.getByRole('button', { name: 'Remove budget' }).click();
  await expect(page.getByRole('button', { name: 'Set a monthly budget' })).toBeVisible();
});

test('failed writes preserve capture and edit fields; failed delete brings the row back', async ({ page }) => {
  await page.goto('/finances');
  const capture = await newExpense(page);
  await capture.getByLabel('Where or what', { exact: true }).fill('Keep this draft');
  await capture.getByLabel('Amount', { exact: true }).fill('10');
  await page.evaluate(() => localStorage.setItem('qa-expense-fail', 'true'));
  await capture.getByRole('button', { name: 'Save expense', exact: true }).click();
  await expect(capture.getByRole('alert')).toContainText('not saved');
  await expect(capture.getByLabel('Where or what', { exact: true })).toHaveValue('Keep this draft');
  await expect(page.getByText('Expense saved', { exact: true })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(capture).toHaveCount(0);
  const row = page.locator('article').filter({ hasText: 'Coffee shop' });
  await row.getByRole('button').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete expense', exact: true }).click();
  await expect(row).toHaveCount(0);
  await expect(page.getByRole('alert').getByText(/back in the list/)).toBeVisible({ timeout: 15000 });
  await expect(row).toBeVisible();
  await row.getByRole('button').click();
  const edit = page.getByRole('form', { name: 'Edit expense' });
  await edit.getByLabel('Amount', { exact: true }).fill('9');
  await edit.getByRole('button', { name: 'Save changes' }).click();
  await expect(edit.getByRole('alert')).toContainText('not saved');
  await expect(edit.getByLabel('Amount', { exact: true })).toHaveValue('9');
  await page.evaluate(() => localStorage.removeItem('qa-expense-fail'));
  await edit.getByRole('button', { name: 'Save changes' }).click();
  await expect(edit).toHaveCount(0);
});

test('empty and failed month loads are distinct and recoverable', async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem('qa-expenses', '[]'); localStorage.setItem('qa-expense-load-fail', 'true'); });
  await page.goto('/finances');
  await expect(month(page).getByRole('alert')).toBeVisible();
  await expect(page.getByText('No expenses this month.', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('group', { name: 'Spent this month' })).not.toContainText('€0');
  await page.evaluate(() => localStorage.removeItem('qa-expense-load-fail'));
  await page.getByRole('button', { name: 'Retry month' }).click();
  await expect(page.getByText('No expenses this month.', { exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'By category' })).toHaveCount(0);
});

test('delayed expense save prevents duplicate submits and editing captured fields', async ({ page }) => {
  await page.goto('/finances');
  const capture = await newExpense(page);
  await capture.getByLabel('Where or what', { exact: true }).fill('One receipt');
  await capture.getByLabel('Amount', { exact: true }).fill('8');
  await page.evaluate(() => localStorage.setItem('qa-expense-delay', '1000'));
  await capture.getByRole('button', { name: 'Save expense', exact: true }).click();
  await expect(capture.getByRole('button', { name: 'Saving...' })).toBeDisabled();
  await expect(capture.getByLabel('Where or what', { exact: true })).toBeDisabled();
  await expect(page.getByText('Expense saved', { exact: true })).toBeVisible();
  expect((await stored(page)).filter((row) => row.vendor === 'One receipt').length).toBe(1);
});

test('expense validation blocks zero and negative amounts without a write', async ({ page }) => {
  await page.goto('/finances');
  const capture = await newExpense(page);
  await capture.getByLabel('Where or what', { exact: true }).fill('Invalid receipt');
  for (const amount of ['0', '-3', 'not a number']) {
    await capture.getByLabel('Amount', { exact: true }).fill(amount);
    await capture.getByRole('button', { name: 'Save expense', exact: true }).click();
    await expect(capture.getByRole('alert')).toContainText('greater than zero');
  }
  expect((await stored(page)).some((row) => row.vendor === 'Invalid receipt')).toBe(false);
});

test('Rome midnight updates untouched defaults but preserves explicitly selected dates and month', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-10-31T22:59:00Z') });
  await page.goto('/finances');
  await expect(page.getByLabel('Choose month', { exact: true })).toHaveValue('2026-10');
  const capture = await newExpense(page);
  await expect(capture.getByLabel('Date', { exact: true })).toHaveValue('2026-10-31');
  await page.clock.fastForward(120000);
  await expect(capture.getByLabel('Date', { exact: true })).toHaveValue('2026-11-01');
  await expect(page.getByLabel('Choose month', { exact: true })).toHaveValue('2026-11');
  await capture.getByLabel('Date', { exact: true }).fill('2026-10-15');
  await page.clock.fastForward(86400000);
  await expect(capture.getByLabel('Date', { exact: true })).toHaveValue('2026-10-15');
  await page.keyboard.press('Escape');
  await page.clock.fastForward(1000);
  await page.getByLabel('Choose month', { exact: true }).fill('2025-01');
  await page.clock.fastForward(86400000);
  await expect(page.getByLabel('Choose month', { exact: true })).toHaveValue('2025-01');
});

for (const [width, height] of [[375, 812], [390, 844], [393, 852], [430, 932], [1280, 800], [1440, 900], [1920, 1080]]) {
  test('Finances workspace fits ' + width + 'x' + height, async ({ page }, info) => {
    await page.setViewportSize({ width, height });
    const errors = []; page.on('pageerror', (error) => errors.push(error.message));
    await page.goto('/finances');
    await expect(page.getByText('Gym membership', { exact: true })).toBeVisible();
    if (width < 640) {
      const add = await page.getByRole('button', { name: 'New expense', exact: true }).boundingBox();
      const dock = await page.locator('.mobile-dock').boundingBox();
      expect(add.height).toBeGreaterThanOrEqual(44);
      expect(add.y + add.height).toBeLessThanOrEqual(dock.y);
    }
    await page.screenshot({ path: info.outputPath('finances.png'), fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.locator('article').filter({ hasText: 'Gym membership' }).getByRole('button').click();
    const edit = page.getByRole('form', { name: 'Edit expense' }), save = edit.getByRole('button', { name: 'Save changes' });
    await save.scrollIntoViewIfNeeded();
    await expect(save).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: info.outputPath('finances-edit.png') });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect((await save.boundingBox()).height).toBeGreaterThanOrEqual(44);
    expect(errors).toEqual([]);
  });
}
