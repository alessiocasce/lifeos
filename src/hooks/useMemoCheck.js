import { useRef, useState } from 'react';
import { useLifeOS } from '../context/LifeOSContext';
import { t } from '../i18n';
import { showToast } from '../utils/toast';

const SETTLE_MS = 650;

// Tick a memo: the mark answers at once, the row leaves a moment later, and Undo brings it back.
export function useMemoCheck() {
  const { updateMemo } = useLifeOS();
  const [ticked, setTicked] = useState({}), busy = useRef(new Set());
  const mark = (id, value) => setTicked(({ [id]: _, ...rest }) => value === undefined ? rest : { ...rest, [id]: value });
  const toggle = async memo => {
    if (busy.current.has(memo.id)) return;
    busy.current.add(memo.id);
    const done = memo.status === 'open';
    mark(memo.id, { done, row: memo });
    try {
      await Promise.all([updateMemo(memo.id, { status: done ? 'done' : 'open' }), new Promise(resolve => setTimeout(resolve, SETTLE_MS))]);
      if (done) showToast({ message: t('Memo done'), action: () => updateMemo(memo.id, { status: 'open' }).catch(error => showToast({ message: t(error.message), tone: 'error' })) });
    } catch (error) { showToast({ message: t(error.message || 'Failed to update memo.'), tone: 'error', duration: 6000 }); }
    finally { busy.current.delete(memo.id); mark(memo.id); }
  };
  // While its mark is settling, a memo keeps the place it had.
  const settled = memo => ticked[memo.id]?.row || memo;
  const checked = memo => ticked[memo.id]?.done ?? memo.status !== 'open';
  return { toggle, settled, checked };
}
