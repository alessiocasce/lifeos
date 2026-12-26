import { ChevronDown, Plus } from 'lucide-react';
import { useMemo } from 'react';
import { CheckCircle, Failed, RecordRow, SkeletonRows, syncNote } from '../components/Records';
import { useLifeOS } from '../context/LifeOSContext';
import { useLocalDay } from '../hooks/useLocalDay';
import { useMemoCheck } from '../hooks/useMemoCheck';
import { t } from '../i18n';
import { memoWhen } from '../utils/format';
import { statusLabel } from '../utils/recordLabels';
import { openSheet } from '../utils/recordSheet';

export function MemosTab() {
  const { memos, memosError, memosStatus, reloadMemos } = useLifeOS();
  const today = useLocalDay(), check = useMemoCheck();
  const { open, closed } = useMemo(() => {
    const rows = memos.map(check.settled), when = memo => `${memo.memo_date || '9999-99-99'} ${memo.memo_time || '99'}`;
    return {
      open: rows.filter(memo => memo.status === 'open').sort((a, b) => when(a).localeCompare(when(b))),
      closed: rows.filter(memo => memo.status !== 'open').sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || ''))).slice(0, 30),
    };
  }, [memos, check.settled]);
  const loading = ['idle', 'loading'].includes(memosStatus) && !memos.length;
  const row = memo => <RecordRow key={memo.id} title={memo.title} done={memo.status !== 'open'} note={syncNote(memo)} tone={memo.status === 'open' && memo.memo_date && memo.memo_date < today ? 'late' : undefined}
    detail={[memo.status === 'dismissed' ? statusLabel('dismissed') : '', memoWhen(memo, today)].filter(Boolean).join(', ')} onOpen={() => openSheet('memo', { id: memo.id, row: memo })}
    check={<CheckCircle checked={check.checked(memo)} label={memo.status === 'open' ? t('Mark memo done') : t('Reopen memo')} onClick={() => check.toggle(memo)} />} />;
  return <div className="record-page">
    <div className="record-heading"><h2>{t('To remember')}</h2>
      <button type="button" className="primary-button" aria-label={t('Create memo')} onClick={() => openSheet('memo')}><Plus size={18} />{t('New')}</button></div>
    {memosError ? <Failed message={t(memosError)} onRetry={reloadMemos} /> : null}
    {loading ? <SkeletonRows /> : open.length ? <div className="record-list">{open.map(row)}</div>
      : memosError ? null : <p className="record-quiet">{t('No memos.')}</p>}
    {closed.length ? <details className="record-more"><summary>{t('Completed memos')}<ChevronDown size={18} /></summary><div className="record-list">{closed.map(row)}</div></details> : null}
  </div>;
}
