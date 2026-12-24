import { test, expect } from '@playwright/test';
import { localDate } from '../../src/utils/date.js';
import { searchExercise, selectExercise } from './exercisePicker.js';

test.beforeEach(async ({ page }) => {
  await page.route('**/*', (route) => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
  await page.addInitScript((today) => {
    if (sessionStorage.getItem('prefill-seeded')) return;
    sessionStorage.setItem('prefill-seeded', 'true');
    const set = (id, number, weight, reps, warmup = false) => ({ id, exercise: 'Barbell Bench Press', set_number: number, weight, reps, is_warmup: warmup, rpe: 9, notes: 'Historical outcome' });
    localStorage.setItem('qa-workouts', JSON.stringify([
      { id: 'current', user_id: 'qa-user-a', name: 'Push Day', performed_on: today, started_at: today + 'T12:00:00Z', workout_sets: [] },
      { id: 'previous', user_id: 'qa-user-a', name: 'Last Push', performed_on: '2026-09-28', started_at: '2026-09-28T12:00:00Z', ended_at: '2026-09-28T13:00:00Z', workout_sets: [
        set('w1', 1001, 40, 10, true), set('w2', 1002, 60, 6, true), set('s1', 1, 80, 8), set('s2', 2, 80, 7), set('s3', 3, 77.5, 8),
      ] },
    ]));
  }, localDate());
});
const field = (page, name) => page.getByRole('textbox', { name: name === 'Weight (kg)' ? /(?:Weight(?: per dumbbell| per implement)?|Total load) \(kg\)/ : name, exact: true });

test('committed exercise and saved sets prefill targets, never outcomes or manual values', async ({ page }) => {
  await page.goto('/workout');
  await selectExercise(page,'Barbell Bench Press');
  await expect(field(page, 'Weight (kg)')).toHaveValue('80');
  await expect(field(page, 'Reps')).toHaveValue('8');
  await field(page, 'Weight (kg)').fill('82.5');
  await page.getByRole('button',{name:'More options',exact:true}).click();
  await page.getByRole('button',{name:'RPE 8',exact:true}).click();
  await field(page,'Set notes').fill('Actual outcome');
  await page.getByRole('dialog').getByRole('button',{name:'Close',exact:true}).click();
  await page.getByRole('button',{name:'Save Set',exact:true}).click();
  await expect(field(page,'Weight (kg)')).toHaveValue('82.5');
  await expect(field(page,'Reps')).toHaveValue('8');
  await page.getByRole('button',{name:'More options',exact:true}).click();
  await expect(page.getByRole('button',{name:'None',exact:true})).toHaveAttribute('aria-pressed','true');
  await expect(field(page,'Set notes')).toHaveValue('');
  await page.getByRole('dialog').getByRole('button',{name:'Close',exact:true}).click();
  await page.getByRole('button',{name:'History',exact:true}).click();
  await page.getByRole('button',{name:/Last Push/}).click();
  await page.getByRole('button',{name:'Live',exact:true}).click();
  await expect(field(page,'Reps')).toHaveValue('8');
  await page.reload();
  await expect(field(page,'Reps')).toHaveValue('8');
  await field(page,'Weight (kg)').fill('');await field(page,'Reps').fill('');
  await page.getByRole('checkbox',{name:'Warmup set'}).check();
  await expect(field(page,'Weight (kg)')).toHaveValue('40');
  await expect(field(page,'Reps')).toHaveValue('10');
  await page.getByRole('button',{name:'Save Set',exact:true}).click();
  await expect(page.getByRole('checkbox',{name:'Warmup set'})).not.toBeChecked();
  await field(page,'Weight (kg)').fill('');await field(page,'Reps').fill('');
  await page.getByRole('checkbox',{name:'Warmup set'}).check();
  await expect(field(page,'Weight (kg)')).toHaveValue('60');
  await expect(field(page,'Reps')).toHaveValue('6');
});

test('rest timer stays off and a failed set save retains the workout draft', async ({page}) => {
  await page.goto('/workout');
  await selectExercise(page,'Barbell Bench Press');
  await expect(page.getByRole('button',{name:'Rest timer',exact:true})).toBeVisible();
  await page.evaluate(()=>localStorage.setItem('qa-fail-save','true'));
  await page.getByRole('button',{name:'Save Set',exact:true}).click();
  await expect(page.getByRole('alert')).toContainText('Test connection lost.');
  await expect(field(page,'Weight (kg)')).toHaveValue('80');
  await expect(page.getByRole('timer')).toHaveCount(0);
});
