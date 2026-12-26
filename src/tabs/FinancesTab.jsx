import { Plus } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Failed, RecordRow, SkeletonRows, Stepper, syncNote } from '../components/Records';
import { useLifeOS } from '../context/LifeOSContext';
import { useLocalDay } from '../hooks/useLocalDay';
import { t } from '../i18n';
import { addDays } from '../utils/date';
import { categoryTotals, comparisonRange, monthRange, shiftMonth, sumExpenses } from '../utils/expenses';
import { formatDay, formatMoney, formatMonth } from '../utils/format';
import { categoryLabel } from '../utils/recordLabels';
import { openSheet } from '../utils/recordSheet';

const SHOWN = 12;

export function FinancesTab() {
  const { expenses, loadExpenseMonth, loadExpenseRange, monthlyExpenses, monthlyExpensesError, monthlyExpensesStatus, personal, personalStatus } = useLifeOS();
  const today = useLocalDay(), current = today.slice(0, 7);
  const [choice, setChoice] = useState(null), month = choice || current, [all, setAll] = useState(false);
  const [read, setRead] = useState(''), [before, setBefore] = useState(null);
  const { start, end } = monthRange(month), comparison = comparisonRange(month, today);
  const load = () => { let active = true; loadExpenseMonth(start, end).then(() => { if (active) setRead(month); }); return () => { active = false; }; };
  useEffect(load, [loadExpenseMonth, start, end]);
  useEffect(() => {
    let active = true;
    setBefore(null);
    loadExpenseRange(comparison.start, comparison.end).then(rows => { if (active) setBefore(sumExpenses(rows)); }, () => {});
    return () => { active = false; };
  }, [loadExpenseRange, comparison.start, comparison.end]);
  const failed = monthlyExpensesStatus === 'error', ready = read === month && !failed;
  // The recent expenses already on this device answer first when they reach past this month.
  const covered = expenses.some(row => row.spent_on < start);
  const rows = useMemo(() => {
    const known = ready ? monthlyExpenses : [...new Map([...expenses, ...monthlyExpenses].map(row => [row.id, row])).values()];
    return known.filter(row => row.spent_on >= start && row.spent_on < end).sort((a, b) => b.spent_on.localeCompare(a.spent_on) || String(b.created_at || '9').localeCompare(String(a.created_at || '9')));
  }, [ready, expenses, monthlyExpenses, start, end]);
  const total = sumExpenses(rows), categories = categoryTotals(rows), budget = Number(personal.monthly_budget) || 0;
  const waiting = !ready && !failed && !covered, known = ready || covered, difference = before === null ? 0 : Math.round((total - before) * 100) / 100;
  const choose = value => { setAll(false); setChoice(value === current ? null : value); };
  return <div className="record-page">
    <Stepper label={t('Month')} previous={t('Previous month')} next={t('Next month')} nextDisabled={month >= current} onPrevious={() => choose(shiftMonth(month, -1))} onNext={() => choose(shiftMonth(month, 1))}>
      <strong>{formatMonth(month)}</strong><input type="month" aria-label={t('Choose month')} max={current} value={month} onChange={event => { if (event.target.value) choose(event.target.value); }} />
    </Stepper>
    <div className="record-heading items-start"><div className="month-total" role="group" aria-label={t('Spent this month')}>
      <strong>{known ? formatMoney(total) : '…'}</strong>
      {known && before > 0 && (total || !comparison.partial) ? <p>{t(difference === 0 ? 'The same as last month at this point.' : comparison.partial
        ? difference > 0 ? '{amount} more than on {day}' : '{amount} less than on {day}'
        : difference > 0 ? '{amount} more than the month before' : '{amount} less than the month before', { amount: formatMoney(Math.abs(difference)), day: formatDay(addDays(comparison.end, -1), { today, relative: false, weekday: false, month: 'long' }) })}</p> : null}
    </div>
      <button type="button" className="primary-button" aria-label={t('New expense')} onClick={() => openSheet('expense', month === current ? {} : { draft: { spent_on: addDays(end, -1) } })}><Plus size={18} />{t('Expense')}</button></div>
    {budget && month === current && known ? <button type="button" className="month-budget" onClick={() => openSheet('budget')}>
      <span><span>{total > budget ? t('{amount} over your budget', { amount: formatMoney(total - budget) }) : t('{amount} left', { amount: formatMoney(budget - total) })}</span><span>{t('Budget {amount}', { amount: formatMoney(budget, { cents: false }) })}</span></span>
      <span className="month-bar" data-over={total > budget}><i style={{ width: `${Math.min(100, total / budget * 100)}%` }} /></span>
    </button> : null}
    <section aria-label={t('Expenses this month')} className="record-section grid gap-3">
      {failed ? <Failed message={t(monthlyExpensesError || 'Failed to load expenses.')} retry={t('Retry month')} onRetry={load} /> : null}
      {waiting ? <SkeletonRows rows={5} label={t('Loading expenses')} /> : rows.length ? <><div className="record-list">{(all ? rows : rows.slice(0, SHOWN)).map(row => <RecordRow key={row.id} title={row.vendor} note={syncNote(row)}
        detail={`${categoryLabel(row.category)}, ${formatDay(row.spent_on, { today, inline: true })}`} side={formatMoney(row.amount)} onOpen={() => openSheet('expense', { row })} />)}</div>
        {!all && rows.length > SHOWN ? <button type="button" className="text-button" onClick={() => setAll(true)}>{t('Show all {count}', { count: rows.length })}</button> : null}</>
        : failed ? null : <p className="record-quiet">{t('No expenses this month.')}</p>}
    </section>
    {categories.length > 1 && !waiting ? <section aria-label={t('By category')} className="record-section grid gap-3"><div className="record-heading"><h3>{t('By category')}</h3></div>
      <dl className="record-list category-list">{categories.map(({ category, amount }) => <div key={category}><dt>{categoryLabel(category)}</dt><dd>{formatMoney(amount)}</dd><span className="month-bar" aria-hidden="true"><i style={{ width: `${total ? amount / total * 100 : 0}%` }} /></span></div>)}</dl></section> : null}
    {!budget && month === current && personalStatus === 'ready' ? <button type="button" className="text-button" onClick={() => openSheet('budget')}>{t('Set a monthly budget')}</button> : null}
  </div>;
}
