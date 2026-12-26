import { t } from '../i18n/index.js';
import { exerciseIdentityKey, resolveExercise } from './exerciseCatalog.js';
import { formatDuration, formatFullDay } from './format.js';
import { plural } from './plural.js';
import { bestPerformance, exerciseMeasure } from './trainingMetrics.js';
import { formatSetResult, trainingExerciseLabel, workoutCompletionMetrics } from './workoutCompletion.js';

const WIDTH = 1080, PAD = 84, ROW = 104, SHOWN = 9;
const FONT = '-apple-system, "SF Pro Display", "Segoe UI", Roboto, sans-serif';
const INK = '#f2f4f7', MUTED = '#a3adba', LINE = '#262d35', BLUE = '#9dbbe8';

// One line per exercise: the best working set, exactly as it was lifted.
export function workoutImageRows(session, records = []) {
  const groups = new Map(), best = new Set(records.map(record => record.key));
  for (const set of session.workout_sets || []) if (!set.is_warmup) { const key = exerciseIdentityKey(set); groups.set(key, [...(groups.get(key) || []), set]); }
  return [...groups].map(([key, sets]) => ({ label: trainingExerciseLabel(sets[0]) || sets[0].exercise, sets: sets.length, result: formatSetResult(bestPerformance(sets, exerciseMeasure(resolveExercise(sets[0]), sets))), record: best.has(key) }));
}

function fit(context, text, width) {
  if (context.measureText(text).width <= width) return text;
  let short = text;
  while (short.length > 1 && context.measureText(`${short}…`).width > width) short = short.slice(0, -1);
  return `${short.trimEnd()}…`;
}

export function drawWorkout(session, records) {
  const rows = workoutImageRows(session, records), shown = rows.slice(0, SHOWN), left = rows.length - shown.length;
  const canvas = document.createElement('canvas'), context = canvas.getContext('2d');
  canvas.width = WIDTH; canvas.height = Math.max(1080, 372 + shown.length * ROW + (left ? 70 : 0) + 130);
  const font = (weight, size) => { context.font = `${weight} ${size}px ${FONT}`; };
  const write = (text, x, y, color, align = 'left') => { context.fillStyle = color; context.textAlign = align; context.fillText(text, x, y); };
  context.fillStyle = '#0d1115'; context.fillRect(0, 0, canvas.width, canvas.height);
  font(500, 34); write(formatFullDay(session.performed_on), PAD, 128, MUTED);
  font(700, 76); write(fit(context, session.name, WIDTH - 2 * PAD), PAD, 218, INK);
  const count = rows.reduce((sum, row) => sum + row.sets, 0), minutes = workoutCompletionMetrics(session).durationMinutes;
  font(500, 36); write([plural(rows.length, '{count} exercise', '{count} exercises'), plural(count, '{count} set', '{count} sets'), minutes ? formatDuration(minutes) : ''].filter(Boolean).join(', '), PAD, 280, MUTED);
  shown.forEach((row, index) => {
    const top = 340 + index * ROW, middle = top + ROW / 2 + 13;
    context.fillStyle = LINE; context.fillRect(PAD, top, WIDTH - 2 * PAD, 2);
    font(650, 38); write(row.result, WIDTH - PAD, middle, row.record ? BLUE : INK, 'right');
    const side = context.measureText(row.result).width;
    let badge = 0;
    if (row.record) { font(600, 26); const text = t('New best'); badge = context.measureText(text).width + 28; write(text, WIDTH - PAD - side - 28, middle - 1, BLUE, 'right'); }
    font(500, 38); write(fit(context, row.label, WIDTH - 2 * PAD - side - badge - 36), PAD, middle, INK);
  });
  if (left) { font(500, 32); write(plural(left, 'and {count} more', 'and {count} more'), PAD, 340 + shown.length * ROW + 50, MUTED); }
  font(650, 34); write('LifeOS', PAD, canvas.height - 72, MUTED);
  return canvas;
}

/** Opens the share sheet, or saves the picture where sharing files is not possible. */
export async function shareWorkoutImage(session, records) {
  const blob = await new Promise((resolve, reject) => drawWorkout(session, records).toBlob(value => value ? resolve(value) : reject(new Error('No image')), 'image/png'));
  const file = new File([blob], `${session.performed_on}-lifeos.png`, { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; }
    catch (error) { if (error.name === 'AbortError') return; }
  }
  const link = document.createElement('a'), url = URL.createObjectURL(blob);
  link.href = url; link.download = file.name; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
