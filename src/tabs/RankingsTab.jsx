import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ChevronLeft } from 'lucide-react';
import { Rankings } from '../components/rankings/Rankings';
import { useLifeOS } from '../context/LifeOSContext';
import { t } from '../i18n';
import { openMemberProfile, RANKINGS_STATE } from '../utils/rankingsRoute';
import '../styles/community.css';
import '../styles/settings.css';

// The page is the hash: '' is Strength, '#consistency', '#lift.<slug>'.
const pathOf = () => { try { return decodeURIComponent(window.location.hash.slice(1)); } catch { return ''; } };
const hashOf = path => path ? `#${encodeURIComponent(path)}` : '';
const entry = path => ({ path, key: crypto.randomUUID(), scrollY: 0, origins: [] });

function read(userId) {
  const saved = window.history.state?.[RANKINGS_STATE];
  return saved?.userId === userId && saved.path === pathOf() ? { ...entry(saved.path), ...saved } : { ...entry(pathOf()), userId };
}
const write = (value, method = 'replaceState') => window.history[method]({ ...window.history.state, [RANKINGS_STATE]: value }, '', `/rankings${hashOf(value.path)}`);

// Accessible name and visible title of Back, from the page it returns to.
function backTo(origins) {
  const from = origins.at(-1) ?? '';
  if (from === 'exercises') return ['Back to Exercises', 'Exercises'];
  if (from === 'records') return ['Back to Records', 'rankings.records'];
  return ['Back to Rankings', 'Rankings'];
}

export function RankingsTab() {
  const { authUser } = useLifeOS();
  return authUser ? <RankingsWorkspace key={authUser.id} userId={authUser.id} /> : null;
}

function RankingsWorkspace({ userId }) {
  const { userSettings, setActiveTab } = useLifeOS();
  const [place, setPlace] = useState(() => read(userId));
  const current = useRef(place), pending = useRef(place.key);
  const show = useCallback(next => { current.current = next; setPlace(next); }, []);
  // Each browser entry keeps its scroll, filters and the control that opened the next page.
  useEffect(() => {
    write(current.current);
    const restoration = window.history.scrollRestoration;
    window.history.scrollRestoration = 'manual';
    const update = () => { if (window.location.pathname !== '/rankings') return; const next = read(userId); write(next); show(next); };
    const scroll = () => { if (!pending.current && window.location.pathname === '/rankings') write({ ...read(userId), scrollY: window.scrollY }); };
    window.addEventListener('popstate', update); window.addEventListener('hashchange', update); window.addEventListener('scroll', scroll, { passive: true });
    return () => { window.history.scrollRestoration = restoration; window.removeEventListener('popstate', update); window.removeEventListener('hashchange', update); window.removeEventListener('scroll', scroll); };
  }, [userId, show]);
  useLayoutEffect(() => { pending.current = place.key; window.scrollTo({ top: 0, behavior: 'instant' }); }, [place.key]);
  const restoreScroll = useCallback(() => {
    if (pending.current !== place.key) return;
    pending.current = null;
    window.scrollTo({ top: place.scrollY, behavior: 'instant' });
    if (place.focusKey) document.querySelector(`.rankings [data-focus-key="${CSS.escape(place.focusKey)}"]`)?.focus({ preventScroll: true });
  }, [place]);
  const leave = focusKey => write({ ...current.current, scrollY: window.scrollY, focusKey });
  const navigate = (path, focusKey) => { leave(focusKey); const next = { ...entry(path), userId, origins: [...place.origins, place.path] }; write(next, 'pushState'); show(next); };
  const back = () => { if (place.origins.length) { window.history.back(); return; } const next = { ...entry(''), userId }; write(next); show(next); };
  const replace = patch => { const next = { ...current.current, scrollY: window.scrollY, ...patch }; write(next); show(next); };
  const [label, title] = backTo(place.origins);
  const backBar = <div className="community-backbar"><button type="button" className="community-back" aria-label={t(label)} onClick={back}><ChevronLeft size={22} strokeWidth={2.25} aria-hidden="true" /><span aria-hidden="true">{t(title)}</span></button></div>;
  return <div className="community">
    <Rankings key={userId} userId={userId} path={place.path} sharing={userSettings?.status === 'ready' ? userSettings.preferences.workout_sharing : undefined} backBar={backBar} restoreScroll={restoreScroll}
      filter={place.filter || {}} setFilter={filter => replace({ filter })} navigate={navigate} setPath={path => replace({ path })}
      openProfile={member => { leave(`member:${member.id}`); openMemberProfile(setActiveTab, userId, member.id); }} />
  </div>;
}
