import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useSheetDrag } from '../hooks/useSheetDrag';
import { t } from '../i18n';
import { ConfirmationDialog } from './ConfirmationDialog';
import '../styles/sheet.css';

const EXIT_MS = 200;
let scrollLocks = 0, pageOverflow = '';
function lockScroll() {
  if (!scrollLocks++) { pageOverflow = document.body.style.overflow; document.body.style.overflow = 'hidden'; }
  return () => { if (!--scrollLocks) document.body.style.overflow = pageOverflow; };
}

// A bottom sheet on phones, a centred window on larger screens. `dirty` protects typed work
// from an accidental swipe or a tap outside; the close button and Escape always close.
// `children` may be a function that receives `close(afterClose)`.
export function Sheet({ title, onClose, children, busy = false, dirty = false, closeLabel = t('Close'), className = '', initialFocus }) {
  const dialog = useRef(null), closing = useRef(false), timer = useRef(null), titleId = useId();
  const [leaving, setLeaving] = useState(false), [asking, setAsking] = useState(false);
  const action = useRef(onClose), blocked = useRef(busy);
  action.current = onClose; blocked.current = busy;
  useEffect(() => {
    const element = dialog.current, opener = document.activeElement, unlock = lockScroll();
    element.showModal();
    (initialFocus?.current || element.querySelector('[data-autofocus]') || element.querySelector('.sheet-close'))?.focus({ preventScroll: true });
    return () => {
      clearTimeout(timer.current);
      element.close();
      unlock();
      if (opener?.isConnected && !opener.matches('body')) opener.focus({ preventScroll: true });
    };
  }, []);
  const finish = after => { action.current?.(); if (typeof after === 'function') after(); };
  const close = after => {
    if (blocked.current || closing.current) return;
    closing.current = true; setLeaving(true);
    timer.current = setTimeout(() => finish(after), matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : EXIT_MS);
  };
  // For a caller whose save just succeeded: `busy` is still true at that moment.
  const done = after => { blocked.current = false; close(after); };
  const guarded = () => { if (dirty) setAsking(true); else close(); };
  useSheetDrag(dialog, { canDismiss: () => !blocked.current && !dirty, onRefuse: () => { if (!blocked.current) setAsking(true); }, onDismiss: () => { if (!closing.current) { closing.current = true; finish(); } } });
  return createPortal(<dialog ref={dialog} className={`lifeos-sheet ${className}`} data-closing={leaving} aria-labelledby={titleId}
    onCancel={event => { event.preventDefault(); if (event.target === dialog.current) close(); }}
    onPointerDown={event => { dialog.current.dataset.pressed = String(event.target === dialog.current && outside(event)); }}
    onClick={event => { if (event.target === dialog.current && dialog.current.dataset.pressed === 'true' && outside(event)) guarded(); }}>
    <div data-sheet-drag className="sheet-top"><i className="sheet-handle" /><header><h2 id={titleId}>{title}</h2>
      <button type="button" className="sheet-close" aria-label={closeLabel} title={closeLabel} disabled={busy} onClick={() => close()}><X size={18} /></button></header></div>
    <div className="sheet-body" inert={leaving ? '' : undefined}>{typeof children === 'function' ? children({ close, done }) : children}</div>
    {asking ? <ConfirmationDialog title={t('Discard changes?')} message={t('What you typed here has not been saved.')} confirmLabel={t('Discard changes')} cancelLabel={t('Keep editing')}
      onCancel={() => setAsking(false)} onConfirm={() => { setAsking(false); close(); }} /> : null}
  </dialog>, document.body);
}

function outside(event) {
  const box = event.currentTarget.getBoundingClientRect();
  return event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom;
}
