import React, { useState } from 'react';
import { AlertCircle, CheckCircle2, Clock, ShieldAlert, X } from 'lucide-react';
import { useRagnosStore } from '../../stores/useRagnosStore';
import { useDialogFocus } from './useDialogFocus';

export function Avatar({
  src,
  name,
  size = 'md',
}: {
  src?: string;
  name: string;
  size?: 'sm' | 'md' | 'lg' | 'xl' | 'profile';
}) {
  const [failed, setFailed] = useState(false);
  const dims =
    size === 'profile' ? 'h-32 w-32 text-3xl sm:h-40 sm:w-40' : size === 'sm'
      ? 'h-8 w-8 text-xs'
      : size === 'xl'
        ? 'h-24 w-24 text-xl'
        : size === 'lg'
          ? 'h-14 w-14 text-base'
          : 'h-10 w-10 text-sm';

  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');

  if (!src || failed) {
    return (
      <div
        aria-hidden="true"
        className={`${dims} flex shrink-0 items-center justify-center rounded-lg border border-desk-line bg-desk-raised font-medium text-desk-secondary`}
      >
        {initials || 'RG'}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={name}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${dims} shrink-0 rounded-lg border border-desk-line object-cover`}
    />
  );
}

export function StatusText({
  status,
  label,
}: {
  status: 'success' | 'warning' | 'danger' | 'neutral' | 'gold';
  label: string;
}) {
  const styles = {
    success: 'text-emerald-700 dark:text-emerald-400',
    warning: 'text-amber-700 dark:text-amber-400',
    danger: 'text-red-600 dark:text-red-400',
    neutral: 'text-desk-muted',
    gold: 'text-[#805d0d] dark:text-[#D4AF37]',
  }[status];

  const Icon =
    status === 'success'
      ? CheckCircle2
      : status === 'warning'
        ? Clock
        : status === 'danger'
          ? AlertCircle
          : null;

  return (
    <span className={`inline-flex items-center gap-2 text-xs font-medium whitespace-nowrap ${styles}`}>
      {Icon && <Icon size={16} strokeWidth={1.5} className="shrink-0" />}
      <span>{label}</span>
    </span>
  );
}

export function TableSkeleton({ rows = 5, cols = 5 }: { rows?: number; cols?: number }) {
  return (
    <div className="divide-y divide-desk-line" aria-busy="true">
      {Array.from({ length: rows }).map((_, rIdx) => (
        <div key={rIdx} className="flex items-center gap-4 px-5 py-4">
          {Array.from({ length: cols }).map((__, cIdx) => (
            <div
              key={cIdx}
              className="h-4 flex-1 rounded bg-desk-raised"
            />
          ))}
        </div>
      ))}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
      <h3 className="text-base font-medium text-desk-ink">{title}</h3>
      <p className="mt-2 max-w-sm text-sm leading-relaxed text-desk-muted">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function RestrictedState({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div className="rounded-2xl border border-amber-200 dark:border-amber-900/50 bg-desk-panel p-10 text-center max-w-xl mx-auto my-8">
      <div className="mx-auto h-12 w-12 rounded-2xl bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-400 flex items-center justify-center mb-4 border border-amber-200 dark:border-amber-800/60">
        <ShieldAlert className="h-6 w-6" />
      </div>
      <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">{title}</h2>
      <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">{description}</p>
    </div>
  );
}

export function ModalDialog({
  open,
  onClose,
  title,
  subtitle,
  maxWidth = 'max-w-xl',
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  maxWidth?: string;
  children: React.ReactNode;
}) {
  const dialogRef = useDialogFocus(open, onClose);
  const isAr = useRagnosStore((state) => state.language === 'ar');

  if (!open) return null;

  return (
    <div className="print-overlay fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/65 p-3 sm:p-4">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        data-desk-dialog
        className={`desk-panel print-dialog my-auto flex max-h-[92dvh] w-full flex-col rounded-2xl text-desk-ink outline-none sm:max-h-[90dvh] ${maxWidth}`}
      >
        <div className="no-print flex shrink-0 items-start justify-between gap-3 border-b border-desk-line px-4 py-4 sm:px-6">
          <div className="min-w-0">
            <h2 className="text-lg font-medium leading-tight">{title}</h2>
            {subtitle && (
              <p className="mt-1 text-sm leading-relaxed text-desk-muted">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isAr ? 'إغلاق النافذة' : 'Close modal'}
            className="desk-control w-9 shrink-0 px-0"
          >
            <X size={16} strokeWidth={1.5} aria-hidden="true" />
          </button>
        </div>
        <div className="print-scroll-wrap min-h-0 min-w-0 overflow-auto p-4 sm:p-6">{children}</div>
      </div>
    </div>
  );
}

export function ConfirmModal({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel,
  cancelLabel,
  tone = 'danger',
  confirmTestId,
  children,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel: string;
  tone?: 'danger' | 'warning' | 'primary';
  confirmTestId?: string;
  children?: React.ReactNode;
}) {
  const btnCls =
    tone === 'danger'
      ? 'bg-red-600 hover:bg-red-700 text-white'
      : tone === 'warning'
        ? 'bg-amber-500 hover:bg-amber-600 text-[#090D14]'
        : 'bg-desk-fill hover:bg-desk-fill/90 text-desk-on-fill';

  return (
    <ModalDialog open={open} onClose={onClose} title={title} maxWidth="max-w-md">
      <div className="space-y-4">
        <p className="text-sm leading-relaxed text-desk-secondary">{description}</p>
        {children}
        <div className="flex flex-wrap justify-end gap-2 border-t border-desk-line pt-3">
          <button
            type="button"
            onClick={onClose}
            className="desk-control text-sm"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            data-testid={confirmTestId}
            onClick={() => {
              onConfirm();
              onClose();
            }}
            className={`min-h-9 rounded-lg px-4 text-sm font-medium transition-colors ${btnCls}`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </ModalDialog>
  );
}
