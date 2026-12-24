import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { formatDate, getLocale, t } from '../i18n';
import { addDays } from '../utils/date';
import { daysBetween, monthColumns, niceTicks, thinPoints, trainingGaps, valueDomain } from '../utils/trainingProgress';
import { formatTrainingNumber } from '../utils/workoutCompletion';
import { countLabel } from './SharedWorkout';

// Logged weights keep their quarter kilos; estimates and averages do not pretend to that precision.
const rounded = (value, digits = 1) => Math.round(value * 10 ** digits) / 10 ** digits;
export const formatValue = (value, metric) => formatTrainingNumber(rounded(value, metric?.digits));
export const formatUnit = unit => unit === 'reps' ? t('unit.reps') : unit;
export const formatMeasured = (value, metric) => `${formatValue(value, metric)} ${metric.unit === 'reps' && value === 1 ? t('unit.rep') : formatUnit(metric.unit)}`;

const CALLOUT = 48, AXIS = 22, GUTTER = 38;

function useWidth() {
  const ref = useRef(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const element = ref.current;
    // The first layout pass can be too narrow to hold a plot.
    const measure = () => setWidth(element.clientWidth > 160 ? Math.floor(element.clientWidth) : 0);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

// One input model for every chart: hover, touch or drag, arrow keys, Escape.
function ChartFrame({ label, positions, callout, height, className = '', children }) {
  const [ref, width] = useWidth();
  const [active, setActive] = useState(null);
  const places = width ? positions(width) : [];
  const last = places.length - 1, index = active === null ? null : Math.min(active, last);
  // iOS does not blur on a tap elsewhere, so clear the callout here.
  useEffect(() => {
    if (active === null) return undefined;
    const outside = event => { if (!ref.current?.contains(event.target)) setActive(null); };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [active, ref]);
  const nearest = event => {
    const at = event.clientX - ref.current.getBoundingClientRect().left;
    setActive(places.reduce((best, place, item) => Math.abs(place - at) < Math.abs(places[best] - at) ? item : best, 0));
  };
  const key = event => {
    if (event.key === 'Escape') { setActive(null); return; }
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const from = index ?? last;
    setActive(event.key === 'Home' ? 0 : event.key === 'End' ? last : Math.max(0, Math.min(last, from + (event.key === 'ArrowLeft' ? -1 : 1))));
  };
  const content = index === null ? null : callout(index);
  return <div ref={ref} className={`progress-chart ${className}`} style={{ height }} role="group" tabIndex={0} aria-label={`${label}. ${t('Use the arrow keys to read the chart.')}`}
    onKeyDown={key} onFocus={() => setActive(current => current ?? last)} onBlur={() => setActive(null)}
    onPointerDown={nearest} onPointerMove={event => { if (event.pointerType === 'mouse' || event.buttons) nearest(event); }}
    onPointerLeave={event => { if (event.pointerType === 'mouse' && document.activeElement !== ref.current) setActive(null); }}>
    {width ? <svg width={width} height={height} aria-hidden="true">{children({ width, places, index })}</svg> : null}
    <div className="progress-callout-track" role="status">{content ? <div className="progress-callout" style={{ '--at': `${places[index]}px` }}><strong>{content[0]}</strong><span>{content[1]}</span></div> : null}</div>
  </div>;
}

const monthName = (date, year) => new Intl.DateTimeFormat(getLocale(), { timeZone: 'UTC', month: 'short', ...(year ? { year: 'numeric' } : {}) }).format(new Date(`${date}T12:00:00Z`));
// On long axes January carries the year, so the other months stay short.
const monthLabel = (date, long) => long && date.slice(5, 7) === '01' ? date.slice(0, 4) : monthName(date);
function thinMonths(labels, width) {
  const every = [1, 2, 3, 6, 12, 24].find(step => labels.length / step <= Math.max(1, width / 44)) || 36;
  return labels.filter(({ date }) => (Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1) % every === 0);
}

// Labels at real calendar boundaries, thinned until they fit.
function timeLabels(from, to, x, width) {
  const span = daysBetween(from, to), labels = [];
  if (span < 45) {
    const step = Math.max(7, Math.ceil(span / Math.max(1, Math.floor(width / 76)) / 7) * 7);
    for (let date = from; date <= to; date = addDays(date, step)) labels.push({ date, text: formatDate(date, { day: 'numeric', month: 'short' }) });
  } else {
    const months = [];
    for (let [year, month] = [Number(from.slice(0, 4)), Number(from.slice(5, 7))]; ;) {
      month += 1; if (month > 12) { month = 1; year += 1; }
      const date = `${year}-${String(month).padStart(2, '0')}-01`;
      if (date > to) break;
      months.push(date);
    }
    labels.push(...thinMonths(months.map(date => ({ date, text: monthLabel(date, span > 330) })), width));
  }
  return labels.map(label => ({ ...label, at: x(label.date) }));
}

function fitLabels(labels, width) {
  let end = -Infinity;
  return labels.map(label => { const half = label.text.length * 3.1; return { ...label, half, at: Math.max(half, Math.min(width - half, label.at)) }; })
    .filter(label => { if (label.at - label.half < end + 8) return false; end = label.at + label.half; return true; });
}

const barPath = (x, width, top, bottom) => {
  const radius = Math.min(3, width / 2, bottom - top);
  return `M${x},${bottom}V${top + radius}Q${x},${top} ${x + radius},${top}H${x + width - radius}Q${x + width},${top} ${x + width},${top + radius}V${bottom}Z`;
};

export function Sparkline({ points: all, metric, status, width = 64, height = 32 }) {
  if (!all.length) return <span />;
  const points = thinPoints(all), values = points.map(point => point.value), [low, high] = metric.total ? [0, Math.max(...values)] : valueDomain(values, metric);
  const span = daysBetween(points[0].date, points.at(-1).date);
  const x = point => span ? 4 + daysBetween(points[0].date, point.date) / span * (width - 8) : width - 4;
  const y = point => 4 + (high - point.value) / (high - low) * (height - 8);
  return <svg className={`progress-spark is-${status}`} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
    {span ? <polyline points={points.map(point => `${x(point).toFixed(1)},${y(point).toFixed(1)}`).join(' ')} /> : null}
    <circle cx={x(points.at(-1))} cy={y(points.at(-1))} r="3" />
  </svg>;
}

export function TrendChart({ points, metric, comparison, today, name, height, describe }) {
  const from = points[0].date, days = daysBetween(from, today);
  const values = points.map(point => point.value);
  const ticks = metric.total ? niceTicks(0, Math.max(...values), 3) : niceTicks(...valueDomain(values, metric), 4);
  const low = metric.total ? 0 : ticks[0], high = ticks.at(-1);
  const gaps = trainingGaps(points);
  const best = points.findLastIndex(point => point.best);
  const label = `${name}: ${t(metric.label)}, ${formatMeasured(values[0], metric)} – ${formatMeasured(values.at(-1), metric)}`;
  const place = width => date => days ? 8 + daysBetween(from, date) / days * (width - GUTTER - 16) : (width - GUTTER) / 2;
  return <ChartFrame label={label} height={height} positions={width => points.map(point => place(width)(point.date))}
    callout={index => [formatMeasured(points[index].value, metric), describe(points[index])]}>
    {({ width, places, index }) => {
      const plot = width - GUTTER, bottom = height - AXIS, x = place(width);
      const y = value => CALLOUT + (high - value) / (high - low) * (bottom - CALLOUT);
      const closest = Math.min(...places.slice(1).map((at, item) => at - places[item]), 40), spacing = places.length > 1 ? (places.at(-1) - places[0]) / (places.length - 1) : 40;
      const dots = spacing >= 9, bar = Math.max(2, Math.min(14, closest * .7));
      const band = (first, last, text) => <g><rect className="progress-band" x={places[first] - 8} y={CALLOUT} width={places[last] - places[first] + 16} height={bottom - CALLOUT} rx="6" />
        {places[last] - places[first] + 16 >= text.length * 5.6 ? <text x={(places[first] + places[last]) / 2} y={bottom - 7} textAnchor="middle">{text}</text> : null}</g>;
      const solid = [];
      points.forEach((point, item) => { if (!item || gaps.has(item - 1)) solid.push([]); solid.at(-1).push(`${places[item].toFixed(1)},${y(point.value).toFixed(1)}`); });
      return <>
        {ticks.map(tick => <g key={tick}><line className={tick === 0 ? 'progress-base' : 'progress-grid'} x1="0" x2={plot} y1={y(tick)} y2={y(tick)} /><text x={width} y={y(tick) + 4} textAnchor="end">{formatTrainingNumber(tick)}</text></g>)}
        {comparison && !metric.total ? <>{band(comparison.start, comparison.start + comparison.count - 1, t('First {count}', { count: comparison.count }))}{band(points.length - comparison.count, points.length - 1, t('Last {count}', { count: comparison.count }))}</> : null}
        {fitLabels(timeLabels(from, today, x, plot), plot).map(item => <text key={item.date} x={item.at} y={height - 4} textAnchor="middle">{item.text}</text>)}
        {index !== null ? <line className="progress-cursor" x1={places[index]} x2={places[index]} y1={CALLOUT - 4} y2={bottom} /> : null}
        {metric.total ? points.map((point, item) => <path key={point.date} className={`progress-bar${index !== null && index !== item ? ' is-quiet' : ''}`} d={barPath(places[item] - bar / 2, bar, y(point.value), bottom)} />) : <>
          {[...gaps].map(item => <line key={item} className="progress-gap" x1={places[item]} y1={y(values[item])} x2={places[item + 1]} y2={y(values[item + 1])} />)}
          {solid.map((segment, item) => segment.length > 1 ? <polyline key={item} className="progress-line" points={segment.join(' ')} /> : null)}
          {points.map((point, item) => {
            const isolated = (item === 0 || gaps.has(item - 1)) && (item === points.length - 1 || gaps.has(item));
            const marked = point.best && (dots || item === best);
            return dots || marked || isolated || item === index || item === points.length - 1
              ? <circle key={point.date} className={marked ? 'progress-best' : 'progress-dot'} cx={places[item]} cy={y(point.value)} r={(marked ? 5 : 3.5) + (item === index ? 1 : 0)} /> : null;
          })}
        </>}
      </>;
    }}
  </ChartFrame>;
}

const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6];
export function WeeksChart({ columns }) {
  const monthly = columns.length > 60, rows = monthly ? monthColumns(columns) : columns;
  const high = niceTicks(0, Math.max(4, ...rows.map(row => row.sets)), 2).at(-1);
  const bars = 88, cell = rows.length > 30 ? 5 : 11, step = cell + (rows.length > 30 ? 2 : 4);
  const grid = CALLOUT + bars + 14, height = grid + (monthly ? 0 : 7 * step) + AXIS;
  const place = width => (_, index) => (index + .5) * (width - GUTTER) / rows.length;
  const weekday = index => new Intl.DateTimeFormat(getLocale(), { timeZone: 'UTC', weekday: 'narrow' }).format(new Date(Date.UTC(2024, 0, 1 + index, 12)));
  const count = value => formatValue(value);
  return <ChartFrame className="is-weeks" label={t(monthly ? 'Sets and training days a week, by month' : 'Sets and training days, by week')} height={height} positions={width => rows.map(place(width))}
    callout={index => { const row = rows[index]; return monthly
      ? [`${count(row.sets)} ${t(row.sets === 1 ? 'set' : 'sets')}, ${count(row.days)} ${t(row.days === 1 ? 'day' : 'days')}`, `${t('a week')}, ${monthName(row.start, true)}`]
      : [`${countLabel(row.sets, 'set', 'sets')}, ${countLabel(row.days.length, 'day', 'days')}`, row.current ? t('This week so far') : `${formatDate(row.start, { day: 'numeric', month: 'short' })} – ${formatDate(addDays(row.start, 6), { day: 'numeric', month: 'short' })}`]; }}>
    {({ width, places, index }) => {
      const plot = width - GUTTER, gap = plot / rows.length, bar = Math.max(2, Math.min(28, gap * .66)), size = Math.min(cell, gap - 1.5), bottom = CALLOUT + bars;
      const y = value => bottom - value / high * bars;
      // A label sits under the first column of each month.
      const labels = rows.flatMap((row, item) => item && row.start.slice(0, 7) !== rows[item - 1].start.slice(0, 7) ? [{ date: row.start, text: monthLabel(row.start, rows.length > 40 || monthly), at: places[item] }] : []);
      return <>
        <line className="progress-grid" x1="0" x2={plot} y1={y(high)} y2={y(high)} /><text x={width} y={y(high) + 4} textAnchor="end">{formatTrainingNumber(high)}</text>
        <line className="progress-grid" x1="0" x2={plot} y1={y(high / 2)} y2={y(high / 2)} /><text x={width} y={y(high / 2) + 4} textAnchor="end">{formatTrainingNumber(high / 2)}</text>
        <line className="progress-base" x1="0" x2={plot} y1={bottom} y2={bottom} />
        {index !== null ? <rect className="progress-band is-column" x={places[index] - Math.max(gap, 8) / 2} y={CALLOUT} width={Math.max(gap, 8)} height={height - AXIS - CALLOUT} rx={Math.min(6, gap / 2)} /> : null}
        {rows.map((row, item) => row.sets ? <path key={row.start} className={`progress-bar${row.current ? ' is-current' : ''}`} d={barPath(places[item] - bar / 2, bar, y(row.sets), bottom)} /> : null)}
        {monthly ? null : <>
          {rows.map((row, item) => WEEKDAYS.map(day => <rect key={`${row.start}-${day}`} className={row.days.includes(addDays(row.start, day)) ? 'progress-day is-trained' : 'progress-day'} x={places[item] - size / 2} y={grid + day * step} width={size} height={size} rx={size * .28} />))}
          {cell > 8 ? [0, 2, 4, 6].map(day => <text key={day} x={width} y={grid + day * step + cell - 1.5} textAnchor="end">{weekday(day)}</text>) : null}
        </>}
        {fitLabels(thinMonths(labels, plot), plot).map(item => <text key={item.date} x={item.at} y={height - 4} textAnchor="middle">{item.text}</text>)}
      </>;
    }}
  </ChartFrame>;
}
