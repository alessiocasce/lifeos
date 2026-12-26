import { ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';
import { cloneElement, useId } from 'react';
import { t } from '../i18n';
import '../styles/records.css';

// One row shape for events, memos, expenses and projects: tap it to open the record.
// `check` is a separate control in front of it; `lead` (a time, an icon) is part of the row.
export function RecordRow({ title, detail, tone, side, check, lead, note, done = false, onOpen, label, children }) {
  return <article className="record-row" data-done={done}>
    {check}
    <button type="button" className="record-open" aria-label={label} onClick={onOpen}>
      {lead}<span className="record-main"><strong>{title}</strong>{detail ? <span className="record-detail" data-tone={tone}>{detail}</span> : null}{note ? <span className="record-note">{note}</span> : null}{children}</span>
      {side ? <span className="record-side">{side}</span> : null}
    </button>
  </article>;
}

// Said only when something needs attention: a normal row carries no badge.
export const syncNote = row => row.sync_error ? t('Not saved: {reason}', { reason: t(row.sync_error) }) : row.pending ? t('Waiting for a connection') : '';

export function CheckCircle({ checked, busy, label, onClick }) {
  return <button type="button" className="record-check" aria-pressed={checked} aria-label={label} title={label} disabled={busy} onClick={onClick}>
    <span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.5 12.5l3.7 3.6 7.3-8" /></svg></span>
  </button>;
}

export function SkeletonRows({ rows = 3, label = t('Loading…') }) {
  return <div role="status" className="record-list record-skeleton"><span className="sr-only">{label}</span>{Array.from({ length: rows }, (_, index) => <div key={index} className="record-row" aria-hidden="true"><i /><i /></div>)}</div>;
}

export const Failed = ({ message, retry, onRetry }) => <div className="record-failed"><p role="alert">{message}</p>{onRetry ? <button type="button" className="text-button" onClick={onRetry}>{retry || t('Try again')}</button> : null}</div>;

// Previous, the current period, next.
export function Stepper({ label, previous, next, onPrevious, onNext, nextDisabled, children }) {
  return <nav className="record-stepper" aria-label={label}>
    <button type="button" className="round-button" aria-label={previous} title={previous} onClick={onPrevious}><ChevronLeft size={20} /></button>
    <div className="record-stepper-value">{children}</div>
    <button type="button" className="round-button" aria-label={next} title={next} disabled={nextDisabled} onClick={onNext}><ChevronRight size={20} /></button>
  </nav>;
}

// The control is named by the label alone: not by its options, its text or the hint.
export function Field({ label, hint, className = '', children }) {
  const id = useId();
  return <label className={`form-field ${className}`}><span id={id}>{label}</span>{cloneElement(children, { 'aria-labelledby': id, ...(hint ? { 'aria-describedby': `${id}h` } : {}) })}{hint ? <small id={`${id}h`}>{hint}</small> : null}</label>;
}

export function Segments({ label, value, options, onChange, disabled }) {
  return <div role="radiogroup" aria-label={label} className="record-segments">{options.map(([id, text]) => <button key={id} type="button" role="radio" aria-checked={value === id} disabled={disabled} onClick={() => { if (value !== id) onChange(id); }}>{text}</button>)}</div>;
}

export function SaveButton({ busy, busyLabel, children, ...props }) {
  return <button type="submit" className="primary-button" disabled={busy} {...props}>{busy ? <Loader2 size={17} className="animate-spin" /> : null}{busy ? busyLabel : children}</button>;
}
