import React, { useEffect, useMemo } from 'react';
import { AlertTriangle, CheckCircle2, CreditCard, Banknote, Building2, Wallet } from 'lucide-react';
import { useRagnosStore } from '../../stores/useRagnosStore';
import { getPermittedPaymentMethodsForUser } from '../../lib/modules4to10';
import { getDefaultPaymentBreakdown, roundKwd } from '../../lib/gymCalculations';
import type { PaymentBreakdown, PaymentMethod, PaymentMethodConfig } from '../../types/ragnos';

export function usePermittedPaymentMethods() {
  const paymentMethods = useRagnosStore((s) => s.paymentMethods);
  const auth = useRagnosStore((s) => s.auth);
  const systemUsers = useRagnosStore((s) => s.systemUsers);

  const resolvedUserId = useMemo(() => {
    if (auth.userId) return auth.userId;
    const match = systemUsers.find(
      (u) => u.username.toLowerCase() === (auth.username || '').toLowerCase()
    );
    return match?.id;
  }, [auth.userId, auth.username, systemUsers]);

  const permitted = useMemo(
    () =>
      getPermittedPaymentMethodsForUser(paymentMethods, {
        id: resolvedUserId,
        role: auth.role,
      }),
    [paymentMethods, resolvedUserId, auth.role]
  );

  return {
    permitted,
    defaultMethod: permitted[0] ?? null,
    hasPermittedMethod: permitted.length > 0,
  };
}

interface PaymentMethodSelectorProps {
  amountKwd: number;
  selectedMethodId: string;
  onSelectMethod: (method: PaymentMethodConfig) => void;
  allowSplit?: boolean;
  isSplit?: boolean;
  onToggleSplit?: (split: boolean) => void;
  splitBreakdown?: PaymentBreakdown;
  onChangeSplitBreakdown?: (next: PaymentBreakdown) => void;
  label?: string;
  compact?: boolean;
}

function getChannelIcon(channel: PaymentMethod) {
  switch (channel) {
    case 'cash':
      return <Banknote className="w-4 h-4 shrink-0" />;
    case 'bank_transfer':
      return <Building2 className="w-4 h-4 shrink-0" />;
    case 'card':
      return <CreditCard className="w-4 h-4 shrink-0" />;
    case 'knet':
    default:
      return <Wallet className="w-4 h-4 shrink-0" />;
  }
}

export const PaymentMethodSelector: React.FC<PaymentMethodSelectorProps> = ({
  amountKwd,
  selectedMethodId,
  onSelectMethod,
  allowSplit = false,
  isSplit = false,
  onToggleSplit,
  splitBreakdown,
  onChangeSplitBreakdown,
  label,
  compact = false,
}) => {
  const language = useRagnosStore((s) => s.language);
  const isAr = language === 'ar';
  const { permitted, hasPermittedMethod } = usePermittedPaymentMethods();

  // Auto-select first permitted method if current selection is missing or no longer permitted
  useEffect(() => {
    if (permitted.length === 0) return;
    const stillValid = permitted.some((m) => m.id === selectedMethodId);
    if (!stillValid) {
      onSelectMethod(permitted[0]);
    }
  }, [permitted, selectedMethodId, onSelectMethod]);

  const permittedChannels = useMemo(
    () => Array.from(new Set(permitted.map((p) => p.channelBucket))),
    [permitted]
  );
  const canSplit = allowSplit && permitted.length >= 2 && Boolean(onToggleSplit);

  if (!hasPermittedMethod) {
    return (
      <div
        role="alert"
        className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3.5 text-sm text-rose-700 dark:text-rose-300 flex items-start gap-2.5"
      >
        <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 text-rose-500" />
        <div>
          <p className="font-semibold">
            {isAr
              ? 'لا توجد وسيلة دفع مفعّلة ومسموحة لحسابك'
              : 'No payment methods are enabled for your account'}
          </p>
          <p className="text-xs mt-0.5 opacity-90">
            {isAr
              ? 'يرجى التواصل مع المدير العام أو المالك لتفعيل وسيلة دفع واحدة على الأقل في الإعدادات ← وسائل الدفع.'
              : 'Payment collection is blocked until an Admin or Owner enables at least one payment method for your role or account in Settings → Payment Methods.'}
          </p>
        </div>
      </div>
    );
  }

  const splitSum = splitBreakdown
    ? roundKwd(
        (splitBreakdown.knetKwd || 0) +
          (splitBreakdown.cashKwd || 0) +
          (splitBreakdown.cardKwd || 0) +
          (splitBreakdown.bankTransferKwd || 0)
      )
    : 0;
  const splitRemaining = roundKwd(amountKwd - splitSum);

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
          {label || (isAr ? 'وسيلة الدفع' : 'Payment Method')}
        </span>
        {canSplit && (
          <button
            type="button"
            onClick={() => {
              const nextSplit = !isSplit;
              onToggleSplit?.(nextSplit);
              if (nextSplit && onChangeSplitBreakdown) {
                const primary = permitted[0]?.channelBucket ?? 'knet';
                onChangeSplitBreakdown(getDefaultPaymentBreakdown(primary, amountKwd));
              }
            }}
            className={`text-xs font-semibold px-2.5 py-1 rounded-lg border transition-colors ${
              isSplit
                ? 'bg-emerald-600 text-white border-emerald-600'
                : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            {isSplit
              ? isAr
                ? 'دفع مقسّم (مفعّل)'
                : 'Split Payment (Active)'
              : isAr
                ? 'تقسيم الدفع'
                : 'Split Payment'}
          </button>
        )}
      </div>

      {!isSplit ? (
        <div
          className={`grid gap-2 ${
            compact
              ? 'grid-cols-2 sm:grid-cols-4'
              : permitted.length <= 2
                ? 'grid-cols-2'
                : 'grid-cols-2 sm:grid-cols-4'
          }`}
        >
          {permitted.map((m) => {
            const active = m.id === selectedMethodId;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => onSelectMethod(m)}
                aria-pressed={active}
                className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border text-xs font-semibold transition-colors ${
                  active
                    ? 'border-emerald-500 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 ring-1 ring-emerald-500/40'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-600'
                }`}
              >
                <span className="flex items-center gap-2 min-w-0 truncate">
                  {getChannelIcon(m.channelBucket)}
                  <span className="truncate">{isAr ? m.nameAr : m.nameEn}</span>
                </span>
                {active && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />}
              </button>
            );
          })}
        </div>
      ) : (
        splitBreakdown &&
        onChangeSplitBreakdown && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-3 space-y-2.5 bg-slate-50/70 dark:bg-slate-900/50">
            <div className="grid grid-cols-2 gap-2.5">
              {permittedChannels.includes('knet') && (
                <label className="block text-xs">
                  <span className="text-slate-500 dark:text-slate-400 font-medium">
                    {isAr ? 'كي نت (د.ك)' : 'KNET (KWD)'}
                  </span>
                  <input
                    type="number"
                    min="0"
                    step="0.001"
                    value={splitBreakdown.knetKwd}
                    onChange={(e) =>
                      onChangeSplitBreakdown({
                        ...splitBreakdown,
                        knetKwd: roundKwd(Math.max(0, Number(e.target.value) || 0)),
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-sm font-mono"
                  />
                </label>
              )}
              {permittedChannels.includes('cash') && (
                <label className="block text-xs">
                  <span className="text-slate-500 dark:text-slate-400 font-medium">
                    {isAr ? 'نقدي (د.ك)' : 'Cash (KWD)'}
                  </span>
                  <input
                    type="number"
                    min="0"
                    step="0.001"
                    value={splitBreakdown.cashKwd}
                    onChange={(e) =>
                      onChangeSplitBreakdown({
                        ...splitBreakdown,
                        cashKwd: roundKwd(Math.max(0, Number(e.target.value) || 0)),
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-sm font-mono"
                  />
                </label>
              )}
              {permittedChannels.includes('card') && (
                <label className="block text-xs">
                  <span className="text-slate-500 dark:text-slate-400 font-medium">
                    {isAr ? 'بطاقة بنكية (د.ك)' : 'Card (KWD)'}
                  </span>
                  <input
                    type="number"
                    min="0"
                    step="0.001"
                    value={splitBreakdown.cardKwd}
                    onChange={(e) =>
                      onChangeSplitBreakdown({
                        ...splitBreakdown,
                        cardKwd: roundKwd(Math.max(0, Number(e.target.value) || 0)),
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-sm font-mono"
                  />
                </label>
              )}
              {permittedChannels.includes('bank_transfer') && (
                <label className="block text-xs">
                  <span className="text-slate-500 dark:text-slate-400 font-medium">
                    {isAr ? 'تحويل بنكي (د.ك)' : 'Bank Transfer (KWD)'}
                  </span>
                  <input
                    type="number"
                    min="0"
                    step="0.001"
                    value={splitBreakdown.bankTransferKwd}
                    onChange={(e) =>
                      onChangeSplitBreakdown({
                        ...splitBreakdown,
                        bankTransferKwd: roundKwd(Math.max(0, Number(e.target.value) || 0)),
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-sm font-mono"
                  />
                </label>
              )}
            </div>
            <div className="flex items-center justify-between text-xs pt-1 border-t border-slate-200 dark:border-slate-700">
              <span className="text-slate-500 dark:text-slate-400">
                {isAr ? 'المطلوب:' : 'Total Due:'}{' '}
                <strong className="font-mono text-slate-900 dark:text-white">
                  KD {amountKwd.toFixed(3)}
                </strong>
              </span>
              <span
                className={
                  Math.abs(splitRemaining) <= 0.001
                    ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                    : 'text-rose-600 dark:text-rose-400 font-semibold'
                }
              >
                {Math.abs(splitRemaining) <= 0.001
                  ? isAr
                    ? 'متطابق ✓'
                    : 'Balanced ✓'
                  : isAr
                    ? `المتبقي: KD ${splitRemaining.toFixed(3)}`
                    : `Remaining: KD ${splitRemaining.toFixed(3)}`}
              </span>
            </div>
          </div>
        )
      )}
    </div>
  );
};
