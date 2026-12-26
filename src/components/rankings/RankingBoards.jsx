import { useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import { t } from '../../i18n';
import { addDays } from '../../utils/date';
import { normalizeExerciseText } from '../../utils/exerciseCatalog';
import { bodyweightProblem, MOVEMENT_DAYS, RANK_METRICS, rankLift, rankStrength, recordHistory, withMovement } from '../../utils/rankings';
import { formatTrainingNumber } from '../../utils/workoutCompletion';
import { muscleName } from '../ExerciseProgress';
import { countLabel, workoutDate } from '../SharedWorkout';
import { aboutLift, Choices, Face, Moved, nameOf, ordinal, Pick, rankedSet, reasonText, resultText, showsSet, signedPercent, WeekStrip } from './RankingParts';

const PAGE = 50;
const Head = ({ title, children }) => <header className="rank-head"><h2>{title}</h2><p>{children}</p></header>;
const MoreInfo = ({ go }) => <button type="button" className="rank-link" data-focus-key="page:method" onClick={() => go('method', 'page:method')}>{t('How this is calculated')}</button>;
const More = ({ hidden, onClick }) => hidden > 0 ? <button type="button" className="community-load-more" onClick={onClick}>{t('Show {count} more', { count: Math.min(PAGE, hidden) })}</button> : null;

/** Where you are among everybody: "You are 2nd of 14". */
function standing(ranked, fallback) {
  const mine = ranked.find(entry => entry.member.isViewer);
  if (!mine || ranked.length < 2) return fallback;
  const tied = ranked.filter(entry => entry.place === mine.place).length > 1;
  return t(tied ? 'You share {place} place of {count}' : 'You are {place} of {count}', { place: ordinal(mine.place), count: ranked.length });
}

/** One sorted list of members. Your own row stays reachable when it is further down. */
function Board({ rows, label, columns, children }) {
  const [limit, setLimit] = useState(PAGE), shown = rows.slice(0, limit), mine = rows.find(row => row.member.isViewer);
  return <div className={`rank-board${columns ? ' has-columns' : ''}`}>
    {columns}
    <ol className="rank-list" aria-label={label}>{shown.map(row => <li key={row.member.id}>{children(row)}</li>)}
      {mine && !shown.includes(mine) ? <li className="rank-own">{children(mine)}</li> : null}</ol>
    <More hidden={rows.length - limit} onClick={() => setLimit(limit + PAGE)} />
  </div>;
}

function Row({ row, detail, values, label, onOpen }) {
  const { member, entry } = row;
  return <button type="button" className={`rank-row${member.isViewer ? ' is-you' : ''}${entry ? '' : ' is-unranked'}`} data-focus-key={`member:${member.id}`} onClick={() => onOpen(member)} aria-label={[entry ? ordinal(entry.place) : t('Not ranked'), nameOf(member), label].filter(Boolean).join(', ')}>
    <span className="rank-place"><b>{entry ? entry.place : '–'}</b><Moved value={entry?.moved} /></span>
    <Face member={member} />
    <span className="rank-who"><strong>{nameOf(member)}</strong>{detail}</span>
    {values}
  </button>;
}

const TOPICS = {
  strength: { title: 'Strength', about: 'On every exercise you are compared with everyone who does it. The score is how often you are ahead.', format: entry => `${entry.value}%`, detail: entry => t('Ahead {count} of {total} times', { count: entry.wins, total: entry.met }) },
  consistency: { title: 'Consistency', about: 'Four training days fill a week, more add nothing. Counted since each member started, up to 12 weeks.', format: entry => `${entry.value}%`, detail: entry => t('{count} of {total} training days', { count: entry.done, total: entry.possible }) },
  progress: { title: 'Improvement', about: 'The middle change across each member’s own exercises in 12 weeks.', format: entry => signedPercent(entry.value), detail: entry => t('{up} of {count} exercises improving', { up: entry.up, count: entry.changes.length }) },
};
const KEYS = Object.keys(TOPICS);

/** Every member of the community in one table, ordered by the open ranking. */
export function MembersPage({ page, model, parts, go, set, openProfile, editBodyweight }) {
  const { members, today, viewer } = model, isStrength = page === 'strength', topic = TOPICS[page];
  const relative = isStrength && parts.includes('relative'), muscle = isStrength && parts.find(part => part && part !== 'relative' && part !== 'total') || null;
  const strength = useMemo(() => {
    if (!relative && !muscle) return model.strength;
    const now = rankStrength(members, today, { muscle, relative });
    return relative ? now : withMovement(now, rankStrength(members, addDays(today, -MOVEMENT_DAYS), { muscle }));
  }, [model, relative, muscle]);
  const muscles = useMemo(() => [...new Set(members.flatMap(member => [...member.lifts.values()].map(lift => lift.info.muscle)))].sort((a, b) => muscleName(a).localeCompare(muscleName(b))), [model]);
  const rankings = { strength, consistency: model.consistency, progress: model.progress }, ranking = rankings[page];
  const entries = Object.fromEntries(KEYS.map(key => [key, new Map(rankings[key].ranked.map(entry => [entry.member.id, entry]))]));
  // Nobody disappears: members without a result follow, by name, with the reason.
  const rows = [...ranking.ranked.map(entry => ({ member: entry.member, entry })), ...ranking.unranked.slice().sort((a, b) => nameOf(a.member).localeCompare(nameOf(b.member)))];
  const change = (nextRelative, nextMuscle) => set(['strength', nextRelative && 'relative', nextMuscle].filter(Boolean).join('.')), problem = relative && viewer && bodyweightProblem(viewer, today);
  return <><Head title={standing(ranking.ranked, t(topic.title))}>{t(topic.about)}</Head>
    {isStrength ? <div className="rank-controls"><Choices label={t('Strength by')} value={relative ? 'relative' : 'total'} onChange={next => change(next === 'relative', muscle)} options={[['total', t('Total')], ['relative', t('Per bodyweight')]]} />
      <Pick label={t('Muscle')} value={muscle || ''} onChange={next => change(relative, next)} options={[['', t('All muscles')], ...muscles.map(item => [item, muscleName(item)])]} /></div> : null}
    {relative && viewer ? <p className="rank-notice"><span>{problem ? t(problem === 'bodyweight' ? 'Add your bodyweight to get a place here.' : 'Confirm your bodyweight to get your place back.') : t('Your bodyweight: {weight} kg.', { weight: formatTrainingNumber(viewer.bodyweight) })}</span> <button type="button" className="rank-link" onClick={event => editBodyweight({ current: event.currentTarget })}>{t(viewer.bodyweight ? 'Change' : 'Add bodyweight')}</button></p> : null}
    <Board key={`${page}${relative}${muscle}`} rows={rows} label={t(topic.title)} columns={<div className="rank-columns" aria-hidden="true"><span>{t('Member')}</span>{KEYS.map(key => <span key={key} className={key === page ? 'is-current' : ''}>{t(TOPICS[key].title)}</span>)}</div>}>
      {row => <Row row={row} onOpen={openProfile} label={KEYS.map(key => { const entry = entries[key].get(row.member.id); return entry ? `${t(TOPICS[key].title)} ${TOPICS[key].format(entry)}` : ''; }).filter(Boolean).join(', ')}
        detail={<><small>{!row.entry ? reasonText(row.reason) : muscle ? row.entry.lifts.map(lift => <span key={lift.info.id} className="rank-reason">{lift.info.label}, {t('{place} of {count}', { place: ordinal(lift.place), count: lift.count })}</span>) : topic.detail(row.entry)}</small>{row.entry && page === 'consistency' ? <WeekStrip weeks={row.entry.weeks} /> : null}</>}
        values={KEYS.map(key => { const entry = entries[key].get(row.member.id); return <span key={key} className={`rank-value${key === page ? ' is-current' : ''}`}>{entry ? <><b>{TOPICS[key].format(entry)}</b>{key === page ? null : <small>{ordinal(entry.place)}</small>}</> : <b>–</b>}</span>; })} />}
    </Board>
    <p className="rank-foot"><MoreInfo go={go} /></p></>;
}

const SORTS = [['busy', 'Most members'], ['best', 'Your best places'], ['worst', 'Your lowest places'], ['name', 'Name']];
const share = board => board.mine && board.entries.length > 1 ? (board.mine.place - 1) / (board.entries.length - 1) : null;
const nullsLast = (a, b, order) => a === null || b === null ? Number(a === null) - Number(b === null) : order(a, b);
const busiest = (a, b) => b.entries.length - a.entries.length;
const ORDER = {
  busy: busiest,
  best: (a, b) => nullsLast(share(a), share(b), (x, y) => x - y) || busiest(a, b),
  worst: (a, b) => nullsLast(share(a), share(b), (x, y) => y - x) || busiest(a, b),
  name: () => 0,
};
const KINDS = [['', 'All types'], ['free', 'Free weights'], ['machine', 'Machines'], ['bodyweight', 'Bodyweight'], ['assisted', 'Assisted'], ['hold', 'Holds']];

export function ExercisesPage({ model, filter, setFilter, go }) {
  const { boards } = model, { query = '', muscle = '', kind = '', sort = 'busy' } = filter, [limit, setLimit] = useState(PAGE);
  const words = normalizeExerciseText(query).split(' ').filter(Boolean), muscles = [...new Set(boards.map(board => board.info.muscle))].sort((a, b) => muscleName(a).localeCompare(muscleName(b)));
  const kinds = KINDS.filter(([id]) => !id || boards.some(board => board.info.kind === id));
  const rows = boards.filter(board => (!muscle || board.info.muscle === muscle) && (!kind || board.info.kind === kind) && words.every(word => normalizeExerciseText(`${board.info.label} ${board.info.slug.replaceAll('_', ' ')}`).includes(word))).sort(ORDER[sort]);
  const change = patch => { setFilter({ ...filter, ...patch }); setLimit(PAGE); };
  const contested = boards.filter(board => board.mine && board.entries.length > 1), first = contested.filter(board => board.mine.place === 1).length;
  return <><Head title={first ? t('1st in {count} of {total} exercises', { count: first, total: contested.length }) : t('Exercises')}>{t('Open an exercise to see everyone who does it, best first.')}</Head>
    <div className="rank-filters"><div className="community-search"><Search size={17} aria-hidden="true" /><input type="text" inputMode="search" enterKeyHint="search" autoComplete="off" name="exercise-search" value={query} maxLength={60} aria-label={t('Search exercises')} placeholder={t('Search exercises')} onChange={event => change({ query: event.target.value })} onKeyDown={event => { if (event.key === 'Escape' && query) change({ query: '' }); }} />
        {query ? <button type="button" className="community-search-clear" aria-label={t('Clear search')} onClick={() => change({ query: '' })}><X size={14} strokeWidth={3} aria-hidden="true" /></button> : null}</div>
      <div className="rank-picks"><Pick label={t('Muscle')} value={muscle} onChange={next => change({ muscle: next })} options={[['', t('All muscles')], ...muscles.map(item => [item, muscleName(item)])]} />
        <Pick label={t('Type')} value={kind} onChange={next => change({ kind: next })} options={kinds.map(([id, text]) => [id, t(text)])} /><Pick label={t('Order')} value={sort} onChange={next => change({ sort: next })} options={SORTS.map(([id, text]) => [id, t(text)])} /></div></div>
    <p role="status" className="sr-only">{countLabel(rows.length, 'exercise', 'exercises')}</p>
    {rows.length ? <ul className="rank-lifts">{rows.slice(0, limit).map(({ info, metric, entries, mine }) => <li key={info.id}><button type="button" data-focus-key={`lift:${info.slug}`} onClick={() => go(`lift.${info.slug}`, `lift:${info.slug}`)}>
        <span><strong>{info.label}</strong><small>{t('1st: {name}, {value}', { name: nameOf(entries[0].member), value: resultText(info, metric, entries[0]) })}</small></span>
        <span className={`rank-at${mine?.place === 1 ? ' is-first' : ''}`}><b>{mine ? t('{place} of {count}', { place: ordinal(mine.place), count: entries.length }) : countLabel(entries.length, 'member', 'members')}</b><small>{mine ? resultText(info, metric, mine) : t('Not done by you')}</small></span></button></li>)}</ul>
      : <div className="rank-empty"><p>{t(boards.length ? 'No exercises match.' : 'No ranked exercises yet.')}</p>{boards.length ? <button type="button" className="rank-link" onClick={() => change({ query: '', muscle: '', kind: '' })}>{t('Clear filters')}</button> : null}</div>}
    <More hidden={rows.length - limit} onClick={() => setLimit(limit + PAGE)} /></>;
}

/** Who held the record, one entry for each time it changed hands, newest first. */
function reigns(history) {
  const list = [];
  for (const point of history) {
    if (list.at(-1)?.member === point.member) list.at(-1).last = point;
    else list.push({ member: point.member, first: point, last: point });
  }
  return list.reverse();
}

/** Everybody who does one exercise. */
export function LiftPage({ model, parts, set, openProfile, editBodyweight }) {
  const [slug, chosen, period] = parts, { members, today, viewer } = model, all = period === 'all';
  const info = useMemo(() => members.flatMap(member => [...member.lifts.values()]).find(lift => lift.info.slug === slug)?.info, [model, slug]);
  const metric = info?.metrics.includes(chosen) ? chosen : info?.metrics[0];
  const ranked = useMemo(() => info ? withMovement({ ranked: rankLift(members, info.id, metric, today, { current: !all }) }, { ranked: metric === 'relative' ? [] : rankLift(members, info.id, metric, addDays(today, -MOVEMENT_DAYS), { current: !all }) }).ranked : [], [model, info, metric, all]);
  const history = useMemo(() => info && info.kind !== 'machine' && info.kind !== 'assisted' ? recordHistory(members, info.id, info.metrics[0]) : [], [model, info]);
  if (!info) return <Head title={t('Exercise')}>{t('Nobody has logged this exercise yet.')}</Head>;
  const change = (nextMetric, nextAll) => set(['lift', slug, nextMetric, nextAll && 'all'].filter(Boolean).join('.'));
  const unusual = viewer?.lifts.get(info.id)?.unusual, contested = members.filter(member => member.lifts.has(info.id)).length > 1;
  const problem = metric === 'relative' && viewer?.lifts.has(info.id) && bodyweightProblem(viewer, today);
  return <><Head title={info.label}>{[standing(ranked, ''), aboutLift(info)].filter(Boolean).join('. ')}</Head>
    <div className="rank-controls">{info.metrics.length > 1 ? <Choices label={t('Ranked by')} value={metric} onChange={next => change(next, all)} options={info.metrics.map(key => [key, t(RANK_METRICS[key].label)])} /> : <span className="rank-only">{t(RANK_METRICS[metric].label)}</span>}
      <Pick label={t('Period')} value={all ? 'all' : ''} onChange={next => change(metric, next === 'all')} options={[['', t('12 weeks')], ['all', t('All time')]]} /></div>
    {problem ? <p className="rank-notice"><span>{t(problem === 'bodyweight' ? 'Add your bodyweight to get a place here.' : 'Confirm your bodyweight to get your place back.')}</span> <button type="button" className="rank-link" onClick={event => editBodyweight({ current: event.currentTarget })}>{t(viewer.bodyweight ? 'Change' : 'Add bodyweight')}</button></p> : null}
    {ranked.length ? <Board key={`${metric}${all}`} label={info.label} rows={ranked.map(entry => ({ member: entry.member, entry }))}>
      {row => { const result = resultText(info, metric, row.entry), detail = [!showsSet(metric) && rankedSet(info, row.entry.set), workoutDate(row.entry.date)].filter(Boolean).join(', '); return <Row row={row} onOpen={openProfile} label={`${result}, ${detail}`} detail={<small>{detail}</small>} values={<span className="rank-value is-current"><b>{result}</b></span>} />; }}
    </Board> : <p className="rank-empty">{t(all ? 'No results for this measure yet.' : 'Nobody has done this in the last 12 weeks.')}</p>}
    {info.kind === 'machine' ? <p className="rank-foot">{t('Machines differ between gyms, so this board is a rough guide.')}</p> : null}
    {['e1rm', 'relative'].includes(metric) ? <p className="rank-foot">{t(metric === 'e1rm' ? 'Each member’s best set, ordered by estimated max: weight × (1 + reps / 30). A lighter set with more reps can be ahead. Sets above 12 reps count as 12.' : 'Estimated from the best set: weight × (1 + reps / 30). Sets above 12 reps count as 12.')}</p> : null}
    {unusual ? <p className="rank-notice">{t('Your {set} on {date} is far above the sessions around it. It counts once another session comes close.', { set: rankedSet(info, unusual), date: workoutDate(unusual.date) })}</p> : null}
    {contested && history.length ? <section><h3>{t('rankings.record')}</h3><ol className="rank-history">{reigns(history).slice(0, 8).map(({ member, first, last }, index) => <li key={first.date} className={index ? '' : 'is-standing'}><Face member={member} /><span className="rank-who"><strong>{nameOf(member)}</strong><small>{showsSet(info.metrics[0]) ? '' : `${rankedSet(info, last.set)}, `}{workoutDate(last.date)}{first === last ? '' : `. ${t('Took it on {date} with {value}', { date: workoutDate(first.date), value: resultText(info, info.metrics[0], first) })}`}</small></span><b>{resultText(info, info.metrics[0], last)}</b></li>)}</ol></section> : null}</>;
}

export function RecordsPage({ model, go }) {
  const rows = model.records, held = rows.filter(record => record.holder.member.isViewer).length, [limit, setLimit] = useState(PAGE);
  return <><Head title={held ? t(held === 1 ? 'You hold {count} record' : 'You hold {count} records', { count: held }) : t('rankings.records')}>{t('The best ever of each exercise that at least two members do. Machines have no records.')}</Head>
    {rows.length ? <ul className="rank-lifts">{rows.slice(0, limit).map(({ info, metric, holder, previous }) => <li key={info.id}><button type="button" data-focus-key={`lift:${info.slug}`} onClick={() => go(`lift.${info.slug}`, `lift:${info.slug}`)}><Face member={holder.member} />
        <span><strong>{info.label}</strong><small>{nameOf(holder.member)}, {workoutDate(holder.date)}{previous ? `. ${t('Before: {name}, {value}', { name: nameOf(previous.member), value: resultText(info, metric, previous) })}` : ''}</small></span><span className="rank-at is-record"><b>{resultText(info, metric, holder)}</b></span></button></li>)}</ul>
      : <p className="rank-empty">{t('A record appears when two members have done the same exercise.')}</p>}
    <More hidden={rows.length - limit} onClick={() => setLimit(limit + PAGE)} /></>;
}

const METHOD = [
  ['Who is ranked', ['Every member is in the list. Results come from shared workouts, so a member who shares nothing is listed without a place.', 'Results are what members logged. Nobody has verified them.']],
  ['What counts', ['Working sets of catalog exercises in completed workouts. Warmups never count. Custom exercises count only toward training days.', 'Places use the last 12 weeks. Older bests stay in Records and under All time.', 'A result far above the sessions around it waits until another one comes close.']],
  ['Strength', ['On every exercise you are compared with everyone who does it, by the measure of that exercise’s own board. The score is how often you are ahead; a tie is half.', 'It starts from one win and one loss, so being ahead 9 of 10 times is worth more than 1 of 1. An exercise nobody else does changes nothing.', 'Only who is ahead counts, not by how much. Machines differ between gyms, and one odd machine would otherwise decide everything.']],
  ['Per bodyweight', ['The same score, with each result divided by bodyweight. It favours lighter members, as total weight favours heavier ones, so both exist. A bodyweight counts for 26 weeks.']],
  ['Consistency', ['Training days out of four a week, over the full weeks since you started, at most 12. More than four days add nothing. In the first month the score is out of four weeks.', 'A training day has at least 4 working sets or 10 minutes of cardio. Equal results are ordered by the current run of weeks with 2 days or more. One missed week pauses a run, two end it.']],
  ['Improvement', ['The middle change across your exercises with weights: first sessions against the latest in 12 weeks, exactly as in Progress. One spectacular exercise cannot decide it.', 'One exercise done 4 times over 4 weeks is enough. Beginners improve quickly, so new members often rank high here.']],
  ['Places', ['Equal results share a place. Arrows compare with 4 weeks ago. Past places are worked out again from today’s logs and members, so correcting a workout also corrects the past.']],
];
export const MethodPage = ({ model }) => <><header className="rank-head"><h2>{t('How this is calculated')}</h2></header><div className="rank-method">{METHOD.map(([title, lines]) => <section key={title}><h3>{t(title)}</h3>{lines.map(line => <p key={line}>{t(line)}</p>)}</section>)}{model.truncated ? <p>{t('Rankings cover the 250 most recently active members.')}</p> : null}</div></>;
