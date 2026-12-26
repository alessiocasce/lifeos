import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { useRankings } from '../../hooks/useRankings';
import { t } from '../../i18n';
import { communityApi } from '../../services/lifeosApi';
import { SettingsDialog } from '../SettingsDialog';
import { ExercisesPage, LiftPage, MembersPage, MethodPage, RecordsPage } from './RankingBoards';
import '../../styles/trainingProgress.css';
import '../../styles/rankings.css';

/** The optional bodyweight. Says who can see it before anything is saved. */
function BodyweightDialog({ userId, viewer, onClose, onSaved, triggerRef }) {
  const [bodyweight, setBodyweight] = useState(viewer?.bodyweight ? String(viewer.bodyweight) : ''), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const save = async event => {
    event.preventDefault();
    if (busy) return;
    const text = bodyweight.trim().replace(',', '.'), kilos = text ? Math.round(Number(text) * 10) / 10 : null;
    if (kilos !== null && !(kilos >= 30 && kilos <= 300)) { setError('Enter a bodyweight between 30 and 300 kg, or leave it empty.'); return; }
    setBusy(true); setError('');
    try { await communityApi.saveRankingBodyweight(userId, kilos); await onSaved(); if (alive.current) onClose(); }
    catch { if (alive.current) { setError('Not saved. Check your connection and try again.'); setBusy(false); } }
  };
  return <SettingsDialog title="Your bodyweight" className="rank-dialog" busy={busy} triggerRef={triggerRef} onClose={onClose}>
    <form onSubmit={save} noValidate>
      <label htmlFor="rank-bodyweight">{t('Bodyweight in kg')}</label>
      <input id="rank-bodyweight" name="bodyweight" type="text" inputMode="decimal" autoComplete="off" value={bodyweight} aria-describedby="rank-bodyweight-help" aria-invalid={Boolean(error)} onChange={event => { setBodyweight(event.target.value); setError(''); }} />
      <p id="rank-bodyweight-help" className="rank-help">{t('Only for the Per bodyweight ranking. Other members can work it out from your results. Leave it empty to stay out of that ranking.')}</p>
      {error ? <p role="alert" className="rank-error">{t(error)}</p> : null}
      <button type="submit" className="rank-primary" disabled={busy}>{t(busy ? 'Saving' : 'Save')}</button>
    </form>
  </SettingsDialog>;
}

const Loading = () => <div role="status" aria-label={t('Loading rankings...')} className="rank-loading"><i /><i />{Array.from({ length: 8 }, (_, index) => <u key={index} />)}</div>;
const TABS = [['strength', 'Strength'], ['consistency', 'Consistency'], ['progress', 'Improvement'], ['exercises', 'Exercises'], ['records', 'rankings.records']];
const PAGES = { strength: MembersPage, consistency: MembersPage, progress: MembersPage, exercises: ExercisesPage, records: RecordsPage, lift: LiftPage, method: MethodPage };

export function Rankings({ userId, path, sharing, navigate, setPath, backBar, restoreScroll, filter, setFilter, openProfile }) {
  const { model, error, retry, reload } = useRankings(userId), [dialog, setDialog] = useState(null), tabs = useRef(null);
  const [page, ...parts] = (path || 'strength').split('.'), Page = PAGES[page], isTab = TABS.some(([id]) => id === page), ready = Boolean(model);
  useLayoutEffect(() => { if (ready || error) restoreScroll(); }, [ready, error, restoreScroll]);
  // On a phone the open tab may start outside the row.
  useEffect(() => { const row = tabs.current, open = row?.querySelector('[aria-current]'); if (open) row.scrollLeft = open.offsetLeft - (row.clientWidth - open.offsetWidth) / 2; }, [page, ready]);
  if (error) return <div className="rankings"><div role="alert" className="community-state"><p className="community-state-title">{t('Rankings are unavailable. Try again.')}</p><button type="button" className="community-pill-button" onClick={retry}><RefreshCw size={16} aria-hidden="true" />{t('Retry')}</button></div></div>;
  const go = (id, focusKey) => { if (id !== path) navigate(id, focusKey); };
  return <div className="rankings training-progress">
    {isTab ? <nav ref={tabs} className="rank-choices rank-tabs" aria-label={t('Rankings')}>{TABS.map(([id, title]) => <button key={id} type="button" aria-current={id === page ? 'page' : undefined} onClick={() => { if (id !== page) setPath(id); }}>{t(title)}</button>)}</nav> : backBar}
    {!model ? <Loading /> : <div key={page === 'lift' ? parts[0] : page} className="rank-page">
      {sharing === false && isTab ? <p className="rank-notice">{t('Workout Sharing is off, so you have no place. Turn it on in Settings to be ranked.')}</p> : null}
      {Page ? <Page page={page} model={model} parts={parts} go={go} set={setPath} filter={filter} setFilter={setFilter} openProfile={openProfile} editBodyweight={setDialog} /> : <p className="rank-empty">{t('This page does not exist.')}</p>}
    </div>}
    {dialog ? <BodyweightDialog userId={userId} viewer={model?.viewer} triggerRef={dialog} onClose={() => setDialog(null)} onSaved={reload} /> : null}
  </div>;
}
