// Purpose: Small reusable building blocks (buttons, cards, form fields, status pills, empty and
// error states) so every page shares one look that matches the wireframes.

import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Info,
  Loader2,
  SearchX,
  X,
} from 'lucide-react';
import { useId } from 'react';
import { STATUS_LABELS, fmtDate } from '../lib/format.js';
import { useSlidingPill } from '../lib/useSlidingPill.jsx';

/**
 * Join class names, skipping falsy values.
 *
 * @param {...(string | false | null | undefined)} names - Class names.
 * @returns {string} Class string.
 */
export function cx(...names) {
  return names.filter(Boolean).join(' ');
}

export function Button({
  variant = 'primary',
  size,
  icon: Icon,
  loading = false,
  block = false,
  className,
  children,
  disabled,
  type = 'button',
  ...rest
}) {
  return (
    <button
      type={type}
      className={cx(
        'btn',
        `btn-${variant}`,
        size && `btn-${size}`,
        block && 'btn-block',
        className,
      )}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading ? (
        <Loader2 className="spin" size={16} aria-hidden />
      ) : Icon ? (
        <Icon size={16} aria-hidden />
      ) : null}
      {children && <span>{children}</span>}
    </button>
  );
}

export function IconButton({ icon: Icon, label, className, size = 18, ...rest }) {
  return (
    <button
      type="button"
      className={cx('icon-btn', className)}
      aria-label={label}
      title={label}
      {...rest}
    >
      <Icon size={size} aria-hidden />
    </button>
  );
}

export function Card({
  title,
  subtitle,
  actions,
  className,
  children,
  bodyClassName,
  as: Tag = 'section',
}) {
  return (
    <Tag className={cx('card', className)}>
      {(title || actions) && (
        <header className="card-header">
          <div>
            {title && <h2 className="card-title">{title}</h2>}
            {subtitle && <p className="card-subtitle">{subtitle}</p>}
          </div>
          {actions && <div className="card-actions">{actions}</div>}
        </header>
      )}
      <div className={cx('card-body', bodyClassName)}>{children}</div>
    </Tag>
  );
}

export function StatCard({ label, value, hint, tone, icon: Icon, loading }) {
  return (
    <div className={cx('stat-card', tone && `stat-${tone}`)}>
      <div className="stat-label">
        {Icon && <Icon size={15} aria-hidden />}
        {label}
      </div>
      {loading ? (
        <div className="skeleton skeleton-stat" />
      ) : (
        <div className="stat-value">{value}</div>
      )}
      {hint && <div className="stat-hint">{hint}</div>}
    </div>
  );
}

export function PageHeader({ title, subtitle, actions, crumbs }) {
  return (
    <header className="page-header">
      <div className="page-heading">
        <h1>
          {crumbs}
          {title}
        </h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      <div className="page-actions">
        {actions}
        <span className="date-chip">{fmtDate(new Date().toISOString())}</span>
      </div>
    </header>
  );
}

export function Field({ label, hint, error, children, htmlFor, className, required }) {
  return (
    <div className={cx('field', error && 'field-invalid', className)}>
      {label && (
        <label className="field-label" htmlFor={htmlFor}>
          {label}
          {required && (
            <span className="req" aria-hidden>
              {' '}
              *
            </span>
          )}
        </label>
      )}
      {children}
      {error ? (
        <p className="field-error" role="alert">
          {error}
        </p>
      ) : (
        hint && <p className="field-hint">{hint}</p>
      )}
    </div>
  );
}

/**
 * Text input with a label. Pass `prefix` (e.g. "GH₵") or `suffix` (e.g. "units") for adornments.
 */
export function TextField({
  label,
  hint,
  error,
  prefix,
  suffix,
  className,
  required,
  id,
  ...rest
}) {
  const autoId = useId();
  const inputId = id ?? autoId;
  return (
    <Field
      label={label}
      hint={hint}
      error={error}
      htmlFor={inputId}
      className={className}
      required={required}
    >
      <div className={cx('input-wrap', prefix && 'has-prefix', suffix && 'has-suffix')}>
        {prefix && <span className="input-adorn input-prefix">{prefix}</span>}
        <input id={inputId} className="input" aria-invalid={error ? true : undefined} {...rest} />
        {suffix && <span className="input-adorn input-suffix">{suffix}</span>}
      </div>
    </Field>
  );
}

export function SelectField({
  label,
  hint,
  error,
  options,
  placeholder,
  className,
  required,
  id,
  ...rest
}) {
  const autoId = useId();
  const inputId = id ?? autoId;
  return (
    <Field
      label={label}
      hint={hint}
      error={error}
      htmlFor={inputId}
      className={className}
      required={required}
    >
      <select
        id={inputId}
        className="input select"
        aria-invalid={error ? true : undefined}
        {...rest}
      >
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value} disabled={o.disabled}>
            {o.label}
          </option>
        ))}
      </select>
    </Field>
  );
}

export function TextAreaField({ label, hint, error, className, id, ...rest }) {
  const autoId = useId();
  const inputId = id ?? autoId;
  return (
    <Field label={label} hint={hint} error={error} htmlFor={inputId} className={className}>
      <textarea id={inputId} className="input textarea" rows={3} {...rest} />
    </Field>
  );
}

export function SearchInput({
  value,
  onChange,
  placeholder,
  className,
  inputRef,
  onKeyDown,
  autoFocus,
  label = 'Search',
}) {
  return (
    <div className={cx('search', className)}>
      <svg
        className="search-icon"
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        aria-hidden
      >
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-3.5-3.5" />
      </svg>
      <input
        ref={inputRef}
        type="search"
        className="input search-input"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={label}
        onKeyDown={onKeyDown}
        autoFocus={autoFocus}
      />
      {value && (
        <button
          type="button"
          className="search-clear"
          onClick={() => onChange('')}
          aria-label="Clear search"
        >
          <X size={16} />
        </button>
      )}
    </div>
  );
}

/** Pill-style segmented buttons, used for category chips and toggles. */
export function Segmented({ options, value, onChange, className, size, ariaLabel }) {
  const pill = useSlidingPill();
  return (
    <div
      ref={pill.ref}
      className={cx(
        'segmented',
        size && `segmented-${size}`,
        pill.hasPill && 'has-pill',
        className,
      )}
      role="radiogroup"
      aria-label={ariaLabel}
    >
      {pill.indicator}
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          className={cx('segment', value === o.value && 'is-active')}
          onClick={() => onChange(o.value)}
        >
          {o.icon && <o.icon size={15} aria-hidden />}
          {o.label}
          {o.count !== undefined && <span className="segment-count">{o.count}</span>}
        </button>
      ))}
    </div>
  );
}

const STATUS_TONES = {
  completed: 'success',
  in_stock: 'success',
  settled: 'success',
  partially_returned: 'warning',
  low_stock: 'warning',
  open: 'info',
  credit: 'info',
  returned: 'neutral',
  voided: 'neutral',
  out_of_stock: 'danger',
};

export function StatusPill({ status, label }) {
  return (
    <span className={cx('pill', `pill-${STATUS_TONES[status] ?? 'neutral'}`)}>
      {label ?? STATUS_LABELS[status] ?? status}
    </span>
  );
}

export function Badge({ tone = 'neutral', children }) {
  return <span className={cx('pill', `pill-${tone}`)}>{children}</span>;
}

const ALERT_ICONS = {
  success: CheckCircle2,
  warning: AlertTriangle,
  danger: AlertCircle,
  info: Info,
};

export function Alert({ tone = 'info', title, children, className, action }) {
  const Icon = ALERT_ICONS[tone];
  return (
    <div
      className={cx('alert', `alert-${tone}`, className)}
      role={tone === 'danger' ? 'alert' : 'status'}
    >
      <Icon size={18} className="alert-icon" aria-hidden />
      <div className="alert-body">
        {title && <div className="alert-title">{title}</div>}
        {children && <div className="alert-text">{children}</div>}
      </div>
      {action}
    </div>
  );
}

export function EmptyState({ icon: Icon = SearchX, title, message, action, compact }) {
  return (
    <div className={cx('empty', compact && 'empty-compact')}>
      <div className="empty-icon">
        <Icon size={compact ? 22 : 28} aria-hidden />
      </div>
      <div className="empty-title">{title}</div>
      {message && <p className="empty-message">{message}</p>}
      {action}
    </div>
  );
}

export function ErrorState({ error, onRetry }) {
  return (
    <EmptyState
      icon={AlertCircle}
      title="Could not load this data"
      message={error?.message ?? 'Something went wrong.'}
      action={
        onRetry && (
          <Button variant="secondary" onClick={onRetry}>
            Try again
          </Button>
        )
      }
    />
  );
}

export function Spinner({ label = 'Loading…' }) {
  return (
    <div className="loading" role="status">
      <Loader2 className="spin" size={20} aria-hidden />
      <span>{label}</span>
    </div>
  );
}

export function SkeletonRows({ rows = 5 }) {
  return (
    <div className="skeleton-rows" aria-hidden>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="skeleton skeleton-row" />
      ))}
    </div>
  );
}

export function Pagination({ page, pageCount, onPage, total, pageSize }) {
  if (pageCount <= 1) {
    return total !== undefined ? (
      <p className="table-foot">
        Showing {total} of {total}
      </p>
    ) : null;
  }
  const start = (page - 1) * pageSize + 1;
  const end = Math.min(total, page * pageSize);
  return (
    <div className="pagination">
      <span className="table-foot">
        Showing {start}–{end} of {total}
      </span>
      <div className="pagination-buttons">
        <IconButton
          icon={ChevronLeft}
          label="Previous page"
          disabled={page <= 1}
          onClick={() => onPage(page - 1)}
        />
        <span className="pagination-page">
          {page} / {pageCount}
        </span>
        <IconButton
          icon={ChevronRight}
          label="Next page"
          disabled={page >= pageCount}
          onClick={() => onPage(page + 1)}
        />
      </div>
    </div>
  );
}

export function Toggle({ checked, onChange, label, description }) {
  const id = useId();
  return (
    <label className="toggle" htmlFor={id}>
      <input
        id={id}
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="toggle-track" aria-hidden>
        <span className="toggle-thumb" />
      </span>
      <span className="toggle-text">
        <span className="toggle-label">{label}</span>
        {description && <span className="toggle-desc">{description}</span>}
      </span>
    </label>
  );
}

/** Quantity stepper used in the cart and return dialogs. */
export function Stepper({ value, onChange, min = 0, max = Infinity, label }) {
  return (
    <div className="stepper" role="group" aria-label={label}>
      <button
        type="button"
        onClick={() => onChange(Math.max(min, value - 1))}
        disabled={value <= min}
        aria-label="Decrease"
      >
        −
      </button>
      <input
        type="text"
        inputMode="numeric"
        value={value}
        aria-label={`${label} quantity`}
        onChange={(e) => {
          const n = Number(e.target.value.replace(/\D/g, ''));
          if (Number.isFinite(n)) onChange(Math.min(max, Math.max(min, n)));
        }}
      />
      <button
        type="button"
        onClick={() => onChange(Math.min(max, value + 1))}
        disabled={value >= max}
        aria-label="Increase"
      >
        +
      </button>
    </div>
  );
}

export function KeyValue({ label, value, strong, tone }) {
  return (
    <div className={cx('kv', strong && 'kv-strong', tone && `kv-${tone}`)}>
      <span>{label}</span>
      <span>{value}</span>
    </div>
  );
}
