import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLanguage } from '../i18n';
import { communityApi } from '../services/lifeosApi';
import { communityKey, communityRevision, forgetCommunityList, readCommunityList, writeCommunityList } from '../utils/communityCache';
import { addDays, localDate } from '../utils/date';
import { buildRankings, HISTORY_DAYS } from '../utils/rankings';

const CHECK_MS = 60000;
const EMPTY = { payload: null, error: false };

// One read feeds every Rankings page. Like the rest of Community it lives in memory only,
// is dropped when the app is hidden, and a failed check removes what was shown.
export function useRankings(userId) {
  const key = communityKey(userId, 'rankings');
  const [state, setState] = useState(() => readCommunityList(key) || EMPTY);
  const [today, setToday] = useState(localDate);
  const language = useLanguage();
  const current = useRef(state), generation = useRef(0), busy = useRef(false);
  const show = useCallback(next => { current.current = next; setState(next); }, []);
  const load = useCallback(async () => {
    const request = ++generation.current, revision = communityRevision();
    const valid = () => generation.current === request && communityRevision() === revision;
    busy.current = true;
    try {
      const day = localDate(), known = current.current.payload;
      const result = await communityApi.rankings(userId, { since: addDays(day, -HISTORY_DAYS), version: known?.version || null });
      if (!valid()) return;
      const payload = result.unchanged ? known : result;
      writeCommunityList(key, { payload, error: false, checkedAt: Date.now() }, revision);
      setToday(day);
      if (payload !== known) show({ payload, error: false });
    } catch {
      if (!valid()) return;
      forgetCommunityList(key);
      show({ payload: null, error: true });
    } finally { if (generation.current === request) busy.current = false; }
  }, [userId, key, show]);
  useEffect(() => {
    const drop = () => { generation.current += 1; busy.current = false; show(EMPTY); };
    const refresh = () => { if (document.visibilityState === 'visible' && !busy.current && !current.current.error) void load(); };
    const visibility = () => { if (document.visibilityState === 'hidden') drop(); else refresh(); };
    const invalidate = event => { drop(); if (event.detail?.refresh !== false) refresh(); };
    if (!current.current.payload) void load();
    window.addEventListener('focus', refresh); document.addEventListener('visibilitychange', visibility); window.addEventListener('lifeos:community-invalidated', invalidate);
    const interval = setInterval(refresh, CHECK_MS);
    return () => { generation.current += 1; busy.current = false; clearInterval(interval); window.removeEventListener('focus', refresh); document.removeEventListener('visibilitychange', visibility); window.removeEventListener('lifeos:community-invalidated', invalidate); };
  }, [load, show]);
  const retry = useCallback(() => { show(EMPTY); void load(); }, [load, show]);
  // Exercise names depend on the language.
  const model = useMemo(() => state.payload ? buildRankings(state.payload, userId, today) : null, [state.payload, userId, today, language]);
  return { model, payload: state.payload, error: state.error, retry, reload: load };
}
