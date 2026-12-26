import { Loader2, Share2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLifeOS } from '../context/LifeOSContext';
import { useLocalDay } from '../hooks/useLocalDay';
import { useRankings } from '../hooks/useRankings';
import { t, useLanguage } from '../i18n';
import { plural } from '../utils/plural';
import { buildRankings } from '../utils/rankings';
import { showToast } from '../utils/toast';
import { formatSetResult } from '../utils/workoutCompletion';
import { payloadWithout, rankingChanges } from '../utils/workoutHighlights';
import { shareWorkoutImage } from '../utils/workoutImage';
import { ordinal } from './rankings/RankingParts';

const BOARDS = { strength: 'Strength', consistency: 'Consistency', progress: 'Improvement' };

// What this workout changed. Nothing is shown when nothing did.
export function WorkoutHighlights({ session, highlights }) {
  const { authUser } = useLifeOS(), today = useLocalDay(), language = useLanguage();
  const { model, payload, reload } = useRankings(authUser?.id), asked = useRef(false);
  const before = useMemo(() => session.performed_on === today ? payloadWithout(payload, authUser?.id, session) : null, [payload, authUser?.id, session, today]);
  // Rankings read before the last set was saved are read once more.
  useEffect(() => { if (payload && !before && !asked.current && session.performed_on === today && session.workout_sets?.length) { asked.current = true; void reload(); } }, [payload, before, reload, session, today]);
  const places = useMemo(() => before && model ? rankingChanges(model, buildRankings(before, authUser.id, today)) : [], [before, model, authUser?.id, today, language]);
  const { records, better, compared } = highlights || { records: [], better: 0, compared: 0 };
  if (!records.length && !compared && !places.length) return null;
  return <section className="completion-highlights" aria-label={t('What changed')}>
    {records.length ? <div><h3>{plural(records.length, 'New best', '{count} new bests')}</h3>
      <dl>{records.map(record => <div key={record.key}><dt>{record.label}</dt><dd><strong>{formatSetResult(record.set)}</strong><span>{t('before {previous}', { previous: formatSetResult(record.before) })}</span></dd></div>)}</dl></div> : null}
    {compared ? <p>{better ? t('Better than last time in {better} of {count} exercises.', { better, count: compared }) : t('No exercise beat last time. Every session still counts.')}</p> : null}
    {places.length ? <div><h3>{t('In Rankings')}</h3>
      <dl>{places.map(({ key, label, from, to, count }) => <div key={key}><dt>{label || t(BOARDS[key])}</dt><dd><strong>{t('{place} of {count}', { place: ordinal(to), count })}</strong><span>{from ? t('before {previous}', { previous: ordinal(from) }) : t('First result')}</span></dd></div>)}</dl></div> : null}
  </section>;
}

export function ShareWorkoutButton({ session, records, disabled }) {
  const [busy, setBusy] = useState(false);
  const share = async () => {
    setBusy(true);
    try { await shareWorkoutImage(session, records); }
    catch { showToast({ message: t('The image could not be created.'), tone: 'error' }); }
    finally { setBusy(false); }
  };
  return <button type="button" className="completion-reopen" disabled={busy || disabled} onClick={share}>{busy ? <Loader2 size={17} className="animate-spin" /> : <Share2 size={17} />}{t('Share as image')}</button>;
}
