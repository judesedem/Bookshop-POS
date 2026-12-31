// Purpose: Toast notifications (success, error, info) shown in a corner and read out by screen readers.

import { AlertCircle, CheckCircle2, Info, TriangleAlert, X } from 'lucide-react';
import { useApp } from '../context/AppContext.jsx';
import { cx } from './ui.jsx';

const ICONS = { success: CheckCircle2, error: AlertCircle, info: Info, warning: TriangleAlert };

export function Toasts() {
  const { toasts, dismissToast } = useApp();
  return (
    <div className="toasts" role="region" aria-live="polite" aria-label="Notifications">
      {toasts.map((toast) => {
        const Icon = ICONS[toast.type] ?? Info;
        return (
          <div
            key={toast.id}
            className={cx('toast', `toast-${toast.type}`)}
            role={toast.type === 'error' ? 'alert' : 'status'}
          >
            <Icon size={18} className="toast-icon" aria-hidden />
            <div className="toast-body">
              <div className="toast-title">{toast.title}</div>
              {toast.message && <div className="toast-message">{toast.message}</div>}
            </div>
            <button
              type="button"
              className="toast-close"
              onClick={() => dismissToast(toast.id)}
              aria-label="Dismiss"
            >
              <X size={16} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
