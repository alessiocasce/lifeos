import { ChevronRight, Trophy } from 'lucide-react';
import { t } from '../i18n';
import { countLabel, workoutDate } from './SharedWorkout';
import { changeText, muscleName, rangeText, setText } from './ExerciseProgress';
import { formatMeasured, formatValue, Sparkline, WeeksChart } from './ProgressCharts';

// The Progress overview and the pages behind its rows. Design: docs/specs/training-progress.md
export const VERDICTS = [['up', 'Improving'], ['steady', 'Steady'], ['down', 'Declining']];
// Exercises without a verdict: cardio, too few sessions, or not trained recently.
const otherExercises = groups => [...groups.cardio, ...groups.early, ...groups.idle];
function ExerciseRow({ summary, periodName, chart, onOpen }) {
  const { exercise, metric, points, comparison, long, recentCount, status, lastDate, lastSet } = summary;
  const judged = ['up', 'steady', 'down'].includes(status), latest = points.at(-1);
  return <li><button type="button" className={`progress-row${status === 'idle' ? ' is-idle' : ''}`} data-exercise={exercise.key} data-focus-key={`exercise:${exercise.key}`} onClick={() => onOpen(exercise.key)}>
    <span className="progress-row-name"><strong>{exercise.label}</strong><small>{workoutDate(lastDate)}, {setText(lastSet, exercise.measure)}</small></span>
    {status === 'idle' ? null : <><Sparkline points={points} metric={metric} status={status} width={chart} />
    <span className={`progress-row-change is-${status}`}>{judged ? <><strong>{changeText(comparison, metric)}</strong><small>{long ? `${periodName}: ${changeText(long, metric)}` : rangeText(comparison, metric)}</small></>
      : latest ? <><strong>{formatMeasured(latest.value, metric)}</strong><small>{countLabel(status === 'early' ? recentCount : points.length, 'session', 'sessions')}</small></> : null}</span></>}
  </button></li>;
}

function ExerciseRows({ rows, ...list }) {
  return <ul>{rows.map(summary => <ExerciseRow key={summary.exercise.key} summary={summary} {...list} />)}</ul>;
}

function Weeks({ weeks, shared }) {
  const { columns, average, before } = weeks;
  const stat = (value, label, previous) => <div><strong>{formatValue(value)} {t(label)}</strong><span>{previous === null ? t('a week') : t('a week, {value} before', { value: formatValue(previous) })}</span></div>;
  return <section className="progress-weeks" aria-label={t('Training weeks')}>
    {average ? <div className="progress-stats">{stat(average.days, average.days === 1 ? 'day' : 'days', before?.days ?? null)}{stat(average.sets, average.sets === 1 ? 'set' : 'sets', before?.sets ?? null)}</div>
      : <p className="progress-sub">{t(shared ? 'Averages start after the first full week.' : 'Averages start after your first full week.')}</p>}
    <WeeksChart columns={columns} />
  </section>;
}

function Muscles({ muscles, periodWeeks }) {
  const { rows, weeks, compared } = muscles;
  const longest = Math.max(1, ...rows.map(row => Math.max(row.perWeek ?? row.current, row.before ?? 0)));
  return <section aria-label={t('Sets by muscle')}>
    <table className="progress-muscles"><thead><tr><th scope="col"><span className="sr-only">{t('Muscle')}</span></th><td />{weeks ? <th scope="col">{t('Per week')}</th> : null}<th scope="col">{t('This week')}</th></tr></thead>
      <tbody>{rows.map(row => <tr key={row.muscle}><th scope="row">{muscleName(row.muscle)}</th>
        <td><span className="progress-track"><i style={{ width: `${(row.perWeek ?? row.current) / longest * 100}%` }} />{compared ? <b style={{ left: `${row.before / longest * 100}%` }} /> : null}</span></td>
        {weeks ? <td>{formatValue(row.perWeek)}</td> : null}<td>{row.current}</td></tr>)}</tbody></table>
    <p className="progress-sub">{t('Each set counts once, for its main muscle.')}{compared ? ` ${t('White mark: the {count} weeks before.', { count: periodWeeks })}` : ''}</p>
  </section>;
}

// Reads like a verdict row: what was done on the left, how much it gained on the right.
function Bests({ bests, onOpen }) {
  return <ul>{bests.map(({ key, exercise, metric, point, previous }) => <li key={key}><button type="button" className="progress-row is-best" data-exercise={key} data-focus-key={`exercise:${key}`} onClick={() => onOpen(key)}>
    <i aria-hidden="true"><Trophy size={17} /></i>
    <span className="progress-row-name"><strong>{exercise.label}</strong><small><time dateTime={point.date}>{workoutDate(point.date)}</time>, {setText(point.set, exercise.measure)}</small></span>
    <span className="progress-row-change is-up"><strong>{changeText({ change: point.value - previous, ratio: previous > 0 ? (point.value - previous) / previous : null }, metric)}</strong><small>{rangeText({ from: previous, to: point.value }, metric)}</small></span>
  </button></li>)}</ul>;
}

function Method({ truncated, shared }) {
  return <div className="progress-method">
    {shared ? <p>{t('Only completed workouts shared with members count.')}</p> : null}
    <p>{t('Only working sets count, never warmups. Two workouts on one day are one session.')}</p>
    <p>{t('Estimated 1RM is weight × (1 + reps / 30), from the best set of the session.')}</p>
    <p>{t(shared ? 'The change compares the middle value of the first 3 sessions and of the last 3. With 4 or 5 sessions it uses 2 and 2.' : 'The change compares the middle value of your first 3 sessions and of your last 3. With 4 or 5 sessions it uses 2 and 2.')}</p>
    <p>{t('Improving and down always look at the last 12 weeks at most. Longer periods also show the change over all of it.')}</p>
    <p>{t('A change counts from 3.5% of estimated 1RM, 2 reps, 1 kg of assistance or added weight, or 10% for holds. From 1%, 1 rep or 5% it counts only when all the latest sessions compared are beyond all the first ones. The rest is steady.')}</p>
    <p>{t('Weekly averages leave out the current week, because it is not finished.')}</p>
    {truncated ? <p>{t(shared ? 'Based on the most recent 20,000 sets.' : 'Based on your most recent 20,000 sets.')}</p> : null}
  </div>;
}

const names = rows => rows.length > 2 ? `${rows.slice(0, 2).map(row => row.exercise.label).join(', ')}, ${t('{count} more', { count: rows.length - 2 })}` : rows.map(row => row.exercise.label).join(', ');

function Cell({ id, title, value, detail, current, onOpen }) {
  return <li><button type="button" className={`progress-cell is-${id}`} data-page={id} data-focus-key={`page:${id}`} aria-current={current === id ? 'page' : undefined} onClick={() => onOpen(id)}>
    <span><strong>{title}</strong>{detail ? <small>{detail}</small> : null}</span><b>{value}</b><ChevronRight size={18} aria-hidden="true" /></button></li>;
}

export function ProgressHub({ data, current, onOpen }) {
  const { overview: { groups, judged }, weeks, muscles, bests, trained } = data;
  const others = otherExercises(groups), top = muscles.rows[0], cell = { current, onOpen };
  return <nav className="progress-hub" aria-label={t('Progress')}>
    {judged ? <div className="progress-share" aria-hidden="true">{VERDICTS.map(([key]) => groups[key].length ? <i key={key} className={`is-${key}`} style={{ flexGrow: groups[key].length }} /> : null)}</div> : null}
    <ul>{VERDICTS.map(([key, label]) => <Cell key={key} id={key} title={t(label)} value={groups[key].length} detail={names(groups[key])} {...cell} />)}
      {others.length ? <Cell id="other" title={t('No trend yet')} value={others.length} detail={names(others)} {...cell} /> : null}</ul>
    <ul>{trained ? <Cell id="weeks" title={t('Consistency')} value={weeks.average ? formatValue(weeks.average.days) : '–'} detail={t('Training days a week')} {...cell} /> : null}
      {trained && top ? <Cell id="muscles" title={t('Sets by muscle')} value={formatValue(top.perWeek ?? top.current)} detail={t('Most: {muscle}, sets a week', { muscle: muscleName(top.muscle) })} {...cell} /> : null}
      {bests.length ? <Cell id="bests" title={t('New bests')} value={bests.length} detail={`${bests[0].exercise.label}, ${workoutDate(bests[0].point.date)}`} {...cell} /> : null}
      <Cell id="method" title={t('How this is calculated')} {...cell} /></ul>
  </nav>;
}

const TITLES = { ...Object.fromEntries(VERDICTS), other: 'No trend yet', weeks: 'Consistency', muscles: 'Sets by muscle', bests: 'New bests', method: 'How this is calculated' };

export function ProgressPage({ page, data, trendText, periodText, periodWeeks, truncated, shared, onOpen, ...list }) {
  const { overview: { groups }, weeks, muscles, bests } = data;
  const verdict = Boolean(groups[page] && page !== 'other'), rows = verdict ? groups[page] : page === 'other' ? otherExercises(groups) : null;
  const intro = verdict ? t(shared ? 'First sessions against the latest, {period}.' : 'Your first sessions against your latest, {period}.', { period: trendText })
    : page === 'other' ? t('Cardio, fewer than 4 recent sessions, or not trained recently.')
    : page === 'bests' && bests.length ? t(shared ? 'The best result so far in each exercise, reached {period}.' : 'Your best result so far in each exercise, reached {period}.', { period: periodText }) : null;
  const empty = text => <p className="progress-empty">{t(text)}</p>;
  return <article className="progress-page" aria-label={t(TITLES[page])}>
    <header><h2 className={`is-${page}`}>{t(TITLES[page])}</h2>{intro ? <p>{intro}</p> : null}</header>
    {rows ? rows.length ? <ExerciseRows rows={rows} onOpen={onOpen} {...list} /> : empty('No exercises here right now.')
      : page === 'weeks' ? <Weeks weeks={weeks} shared={shared} />
      : page === 'muscles' ? muscles.rows.length ? <Muscles muscles={muscles} periodWeeks={periodWeeks} /> : empty('No sets in this period.')
      : page === 'bests' ? bests.length ? <Bests bests={bests} onOpen={onOpen} /> : empty('No new bests in this period.')
      : <Method truncated={truncated} shared={shared} />}
  </article>;
}
