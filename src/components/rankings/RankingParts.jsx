import { getLanguage, t } from '../../i18n';
import { RANK_METRICS, WEEK_DAYS } from '../../utils/rankings';
import { formatTrainingNumber } from '../../utils/workoutCompletion';
import { muscleName, setText } from '../ExerciseProgress';
import { formatUnit } from '../ProgressCharts';
import { ProfileAvatar } from '../ProfileAvatar';
import { usernameOf } from '../SharedWorkout';

// The shared pieces of Rankings. Design: docs/specs/community-rankings.md
export function ordinal(place) {
  if (getLanguage() === 'it') return `${place}º`;
  const tens = place % 100, ending = tens > 10 && tens < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][place % 10] || 'th';
  return `${place}${ending}`;
}
export const nameOf = member => member.isViewer ? t('You') : usernameOf(member.profile);
export const signedPercent = value => `${value > 0 ? '+' : value < 0 ? '−' : ''}${formatTrainingNumber(Math.abs(value))}%`;
export function formatRank(value, metricKey) {
  const { unit, digits } = RANK_METRICS[metricKey], number = formatTrainingNumber(Math.round(value * 10 ** digits) / 10 ** digits);
  return unit === '×' ? `${number}×` : `${number} ${unit === 'reps' && value === 1 ? t('unit.rep') : formatUnit(unit)}`;
}
const MEASURES = { hold: 'seconds', bodyweight: 'added', assisted: 'assistance' };
export const rankedSet = (info, set) => setText(set, MEASURES[info.kind] || 'load');
/** Weights are shown as they were lifted, "32 kg × 8". The estimated max only decides the order. */
export const showsSet = metricKey => metricKey === 'e1rm' || metricKey === 'weight';
export const resultText = (info, metricKey, { value, set }) => showsSet(metricKey) ? rankedSet(info, set) : formatRank(value, metricKey);
export function aboutLift(info) {
  const unit = info.loadType === 'per_implement' ? t(info.equipment === 'dumbbell' ? 'kg per dumbbell' : 'kg per hand') : info.kind === 'machine' ? t('kg shown on the machine') : '';
  return [muscleName(info.muscle), unit].filter(Boolean).join(', ');
}

const REASONS = {
  nothing: 'No shared workouts',
  lifts: 'No results here in the last 12 weeks',
  shared: 'No exercise in common with the others yet',
  sessions: 'Needs one exercise done 4 times over 4 weeks',
  bodyweight: 'No bodyweight added',
  bodyweightOld: 'Bodyweight older than 26 weeks',
  alone: 'Nobody else has added a bodyweight',
};
export const reasonText = reason => t(REASONS[reason]);

export function Moved({ value }) {
  if (!value) return null;
  const up = value > 0, count = Math.abs(value);
  return <span className={`rank-moved is-${up ? 'up' : 'down'}`} role="img" aria-label={t(up ? 'Up {count} in 4 weeks' : 'Down {count} in 4 weeks', { count })}>
    <svg viewBox="0 0 8 7" aria-hidden="true"><path d={up ? 'M4 0 8 7H0Z' : 'M4 7 0 0h8Z'} /></svg>{count}</span>;
}

export function Face({ member }) {
  return <span className={`rank-face${member.isViewer ? ' is-you' : ''}`}><ProfileAvatar profile={member.profile} className="rank-photo" /></span>;
}

export function Choices({ label, options, value, onChange }) {
  return <div className="rank-choices" role="group" aria-label={label}>{options.map(([id, text]) => <button key={id} type="button" aria-pressed={id === value} onClick={() => onChange(id)}>{text}</button>)}</div>;
}
export function Pick({ label, value, options, onChange }) {
  return <label className="rank-pick"><span className="sr-only">{label}</span><select value={value} aria-label={label} onChange={event => onChange(event.target.value)}>{options.map(([id, text]) => <option key={id} value={id}>{text}</option>)}</select></label>;
}

/** Twelve weeks, each filled by its training days. */
export const WeekStrip = ({ weeks }) => <span className="rank-weeks" aria-hidden="true">{weeks.map(week => <i key={week.start} data-days={Math.min(WEEK_DAYS, week.days)} />)}</span>;
