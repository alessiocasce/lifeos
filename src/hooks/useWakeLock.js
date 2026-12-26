import { useEffect } from 'react';

// Keeps the screen on while `active`. The system drops the lock whenever the app is hidden,
// so it is asked for again on return. A refusal (low battery) changes nothing else.
export function useWakeLock(active) {
  useEffect(() => {
    if (!active || !navigator.wakeLock) return undefined;
    let lock = null, wanted = true;
    const request = async () => {
      if (!wanted || document.visibilityState !== 'visible' || lock && !lock.released) return;
      try {
        const next = await navigator.wakeLock.request('screen');
        if (wanted) lock = next; else void next.release();
      } catch { /* The screen simply follows the phone's own setting. */ }
    };
    void request();
    document.addEventListener('visibilitychange', request);
    return () => { wanted = false; document.removeEventListener('visibilitychange', request); void lock?.release().catch(() => {}); };
  }, [active]);
}
