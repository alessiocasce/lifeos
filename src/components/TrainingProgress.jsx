import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { workoutSetApi } from '../services/lifeosApi';
import { formatDate, t, useLanguage } from '../i18n';
import { formatSetResult, formatTrainingNumber } from '../utils/workoutCompletion';
import { friendlyWorkoutError } from '../utils/workoutOutbox';
import { groupProgress, niceTicks, personalRecords, PROGRESS_RANGES, progressMetrics, progressSeries, rangeStart, weeklyMuscleSets } from '../utils/trainingProgress';
import { countLabel } from './SharedWorkout';
import '../styles/trainingProgress.css';

const unitText = unit => unit === 'reps' ? t('reps') : unit;
const valueText = (value, unit) => `${formatTrainingNumber(value)} ${unitText(unit)}`;
const HEIGHT = 220, PAD = { top: 22, right: 16, bottom: 28, left: 40 };

function ProgressChart({ points, metric, name }) {
  const frame = useRef(null);
  const [width, setWidth] = useState(320);
  const [active, setActive] = useState(null);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(240, entry.contentRect.width)));
    observer.observe(frame.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => { setActive(null); }, [points]);
  const values = points.map(point => point.value);
  const ticks = niceTicks(Math.min(...values), Math.max(...values));
  const low = ticks[0], high = ticks.at(-1);
  const times = points.map(point => Date.parse(`${point.date}T12:00:00Z`));
  const span = times.at(-1) - times[0];
  const x = index => span ? PAD.left + (times[index] - times[0]) / span * (width - PAD.left - PAD.right) : (PAD.left + width - PAD.right) / 2;
  const y = value => PAD.top + (high - value) / (high - low) * (HEIGHT - PAD.top - PAD.bottom);
  const nearest = event => {
    const position = event.clientX - frame.current.getBoundingClientRect().left;
    setActive(points.reduce((best, _, index) => Math.abs(x(index) - position) < Math.abs(x(best) - position) ? index : best, 0));
  };
  const move = event => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (event.key === 'Escape') { setActive(null); return; }
    if (!step && !['Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    setActive(current => event.key === 'Home' ? 0 : event.key === 'End' ? points.length - 1
      : Math.max(0, Math.min(points.length - 1, (current ?? points.length - 1) + step)));
  };
  const shown = active === null ? null : points[active];
  const last = points.length - 1;
  return <div ref={frame} className="progress-chart" role="group" tabIndex={0} aria-label={`${name}: ${t(metric.label)}. ${t('Use the arrow keys to read each workout.')}`}
    onKeyDown={move} onFocus={() => setActive(current => current ?? last)} onBlur={() => setActive(null)}
    onPointerMove={nearest} onPointerDown={nearest} onPointerLeave={event => { if (event.pointerType === 'mouse') setActive(null); }}>
    <svg width={width} height={HEIGHT} aria-hidden="true">
      {ticks.map(tick => <g key={tick}><line x1={PAD.left} x2={width - PAD.right} y1={y(tick)} y2={y(tick)} className="progress-grid" /><text x={PAD.left - 8} y={y(tick) + 4} textAnchor="end">{formatTrainingNumber(tick)}</text></g>)}
      <text x={span ? PAD.left : x(0)} y={HEIGHT - 8} textAnchor={span ? 'start' : 'middle'}>{formatDate(points[0].date)}</text>
      {span ? <text x={width - PAD.right} y={HEIGHT - 8} textAnchor="end">{formatDate(points[last].date)}</text> : null}
      {shown ? <line x1={x(active)} x2={x(active)} y1={PAD.top} y2={HEIGHT - PAD.bottom} className="progress-crosshair" /> : null}
      {span ? <polyline points={points.map((point, index) => `${x(index)},${y(point.value)}`).join(' ')} className="progress-line" /> : null}
      {points.map((point, index) => points.length <= 30 || index === last || index === active
        ? <circle key={point.id} cx={x(index)} cy={y(point.value)} r={index === active ? 6 : 4} className="progress-point" /> : null)}
      {!shown ? <text x={Math.min(x(last), width - PAD.right)} y={Math.max(13, y(points[last].value) - 12)} textAnchor={span ? 'end' : 'middle'} className="progress-value">{valueText(points[last].value, metric.unit)}</text> : null}
    </svg>
    {shown ? <div className="progress-tooltip" role="status" style={{ left: Math.max(76, Math.min(width - 76, x(active))) }}>
      <strong>{valueText(shown.value, metric.unit)}</strong><span>{formatDate(shown.date)}</span>{metric.key === 'e1rm' ? <span>{formatSetResult(shown.set)}</span> : null}
    </div> : null}
  </div>;
}

export function TrainingProgress({ userId, today }) {
  useLanguage();
  const exerciseId = useId(), tableId = useId();
  const [state, setState] = useState({ status: 'loading', rows: [], truncated: false, error: '' });
  const [attempt, setAttempt] = useState(0);
  const [range, setRange] = useState('12w');
  const [selected, setSelected] = useState('');
  const [metricKey, setMetricKey] = useState('e1rm');
  const [table, setTable] = useState(false);
  const [allRecords, setAllRecords] = useState(false);
  useEffect(() => {
    if (!userId) return undefined;
    let active = true;
    setState(previous => ({ ...previous, status: 'loading', error: '' }));
    workoutSetApi.history().then(result => { if (active) setState({ status: 'ready', ...result, error: '' }); },
      error => { if (active) setState(previous => ({ ...previous, status: 'error', error: friendlyWorkoutError(error).message || 'Progress could not be loaded.' })); });
    return () => { active = false; };
  }, [userId, attempt]);
  const from = rangeStart(range, today);
  const groups = useMemo(() => groupProgress(state.rows), [state.rows]);
  const records = useMemo(() => personalRecords(groups), [groups]);
  const muscles = useMemo(() => weeklyMuscleSets(state.rows, today, from), [state.rows, today, from]);
  const group = groups.find(item => item.key === selected) || groups[0];
  const metrics = group ? progressMetrics(group.measure) : [];
  const metric = metrics.find(item => item.key === metricKey) || metrics[0];
  const points = useMemo(() => group ? progressSeries(group.sets, metric, from) : [], [group, metric?.key, from]);
  const most = Math.max(1, ...muscles.rows.map(row => row.current));
  const change = points.length > 1 ? Math.round((points.at(-1).value - points[0].value) * 100) / 100 : null;

  if (state.status === 'loading' && !state.rows.length) return <p role="status" className="progress-note col-span-12"><Loader2 size={16} className="animate-spin" />{t('Loading progress...')}</p>;
  return <section className="training-progress col-span-12" aria-label={t('Training progress')}>
    {state.error ? <p role="alert" className="text-sm text-red-300">{t(state.error)}<button type="button" className="min-h-11 px-3" onClick={() => setAttempt(value => value + 1)}>{t('Retry')}</button></p> : null}
    {!groups.length ? state.error ? null : <p className="progress-note">{t('Log some working sets to see your progress here.')}</p> : <>
      <div className="progress-filters">
        <label htmlFor={exerciseId}>{t('Exercise')}</label>
        <select id={exerciseId} value={group.key} onChange={event => setSelected(event.target.value)}>{groups.map(item => <option key={item.key} value={item.key}>{item.label}</option>)}</select>
        <div role="group" aria-label={t('Period')} className="progress-choices">{PROGRESS_RANGES.map(([key, , label]) => <button key={key} type="button" aria-pressed={range === key} onClick={() => setRange(key)}>{t(label)}</button>)}</div>
      </div>
      <section className="progress-card" aria-label={group.label}>
        <header><h3>{group.label}</h3><p>{t(metric.label)}{metric.lower ? ` · ${t('lower is better')}` : ''}{change ? ` · ${change > 0 ? '+' : '−'}${valueText(Math.abs(change), metric.unit)} ${t('in this period')}` : ''}</p></header>
        {metrics.length > 1 ? <div role="group" aria-label={t('Measure')} className="progress-choices">{metrics.map(item => <button key={item.key} type="button" aria-pressed={metric.key === item.key} onClick={() => setMetricKey(item.key)}>{t(item.label)}</button>)}</div> : null}
        {points.length ? <>
          <ProgressChart points={points} metric={metric} name={group.label} />
          <button type="button" className="progress-toggle" aria-expanded={table} aria-controls={tableId} onClick={() => setTable(value => !value)}>{t(table ? 'Hide table' : 'Show as table')}</button>
          {table ? <div id={tableId} className="progress-table"><table><thead><tr><th scope="col">{t('Date')}</th><th scope="col">{t(metric.label)}</th><th scope="col">{t('Set')}</th></tr></thead>
            <tbody>{points.slice().reverse().map(point => <tr key={point.id}><td>{formatDate(point.date)}</td><td>{valueText(point.value, metric.unit)}</td><td>{formatSetResult(point.set)}</td></tr>)}</tbody></table></div> : null}
        </> : <p className="progress-note">{t('No sets for this exercise in this period.')}</p>}
      </section>
      <section className="progress-card" aria-label={t('Weekly sets per muscle')}>
        <header><h3>{t('Weekly sets per muscle')}</h3><p>{t('Working sets this week, by main muscle.')}{muscles.weeks ? ` ${t('Average is per full week in the selected period.')}` : ''}</p></header>
        {muscles.rows.length ? <table className="progress-muscles"><thead><tr><th scope="col">{t('Muscle')}</th><th scope="col">{t('This week')}</th><th scope="col">{t('Average')}</th></tr></thead>
          <tbody>{muscles.rows.map(row => <tr key={row.muscle}><th scope="row">{t(row.muscle === 'other' ? 'Other' : `muscle.${row.muscle}`)}</th>
            <td><span className="progress-bar"><i style={{ width: `calc((100% - 34px) * ${row.current / most})` }} /><b>{row.current}</b></span></td><td>{row.average === null ? '—' : formatTrainingNumber(row.average)}</td></tr>)}</tbody></table>
          : <p className="progress-note">{t('No working sets in this period.')}</p>}
      </section>
      <section className="progress-card" aria-label={t('Personal records')}>
        <header><h3>{t('Personal records')}</h3><p>{t(state.truncated ? 'Best of your most recent 20,000 sets.' : 'All time, whatever period is selected.')}</p></header>
        <ul className="progress-records">{(allRecords ? records : records.slice(0, 8)).map(record => <li key={record.key}>
          <button type="button" aria-pressed={record.key === group.key} onClick={() => setSelected(record.key)}><span><strong>{record.label}</strong><small>{formatDate(record.date)}</small></span>
            <span><strong>{formatSetResult(record.heaviest)}</strong>{record.e1rm ? <small>{t('Estimated 1RM')} {formatTrainingNumber(record.e1rm)} kg</small> : null}</span></button>
        </li>)}</ul>
        {records.length > 8 ? <button type="button" className="progress-toggle" aria-expanded={allRecords} onClick={() => setAllRecords(value => !value)}>{allRecords ? t('Show fewer') : `${t('Show all')} (${countLabel(records.length, 'exercise', 'exercises')})`}</button> : null}
      </section>
    </>}
  </section>;
}
