import { useSyncExternalStore } from 'react';
import { currentToast, dismissToast, subscribeToast } from '../utils/toast';
import { t } from '../i18n';
import '../styles/sheet.css';

export function Toast() {
  const toast = useSyncExternalStore(subscribeToast, currentToast, () => null);
  return <div role={toast?.tone === 'error' ? 'alert' : 'status'}>
    {toast ? <div key={toast.id} className="lifeos-toast" data-tone={toast.tone}><p>{toast.message}</p>
      {toast.action ? <button type="button" onClick={() => { dismissToast(toast.id); toast.action(); }}>{toast.label || t('Undo')}</button> : null}</div> : null}
  </div>;
}
