import React, { useEffect, useMemo } from 'react';
import { AlertTriangle, CheckCircle2, CreditCard, Banknote, Building2, Wallet } from 'lucide-react';
import { useRagnosStore } from '../../stores/useRagnosStore';
import { getPermittedPaymentMethodsForUser } from '../../lib/modules4to10';
import { getDefaultPaymentBreakdown, roundKwd } from '../../lib/gymCalculations';
import type { KnetCardBrand, PaymentBreakdown, PaymentMethod, PaymentMethodConfig } from '../../types/ragnos';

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
      return <Banknote size={16} strokeWidth={1.5} className="shrink-0" aria-hidden="true" />;
    case 'bank_transfer':
      return <Building2 size={16} strokeWidth={1.5} className="shrink-0" aria-hidden="true" />;
    case 'card':
      return <CreditCard size={16} strokeWidth={1.5} className="shrink-0" aria-hidden="true" />;
    case 'knet':
    default:
      return <Wallet size={16} strokeWidth={1.5} className="shrink-0" aria-hidden="true" />;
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
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium text-desk-secondary">
          {label || (isAr ? 'وسيلة الدفع' : 'Payment method')}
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
            aria-pressed={isSplit}
            className="desk-choice"
          >
            {isAr ? 'تقسيم الدفع' : 'Split payment'}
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
                className="desk-choice min-h-10 min-w-0 justify-between border-desk-line bg-desk-nav text-start"
              >
                <span className="flex min-w-0 items-center gap-2">
                  {getChannelIcon(m.channelBucket)}
                  <bdi className="break-words">{isAr ? m.nameAr : m.nameEn}</bdi>
                </span>
                {active && <CheckCircle2 size={16} strokeWidth={1.5} className="shrink-0" aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      ) : (
        splitBreakdown &&
        onChangeSplitBreakdown && (
          <div className="desk-panel space-y-3 p-3">
            <div className="grid grid-cols-2 gap-3">
              {permittedChannels.includes('knet') && (
                <label className="block text-xs">
                  <span className="text-desk-muted font-medium">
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
                    className="desk-field mt-1 w-full font-mono"
                  />
                </label>
              )}
              {permittedChannels.includes('cash') && (
                <label className="block text-xs">
                  <span className="text-desk-muted font-medium">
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
                    className="desk-field mt-1 w-full font-mono"
                  />
                </label>
              )}
              {permittedChannels.includes('card') && (
                <label className="block text-xs">
                  <span className="text-desk-muted font-medium">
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
                    className="desk-field mt-1 w-full font-mono"
                  />
                </label>
              )}
              {permittedChannels.includes('bank_transfer') && (
                <label className="block text-xs">
                  <span className="text-desk-muted font-medium">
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
                    className="desk-field mt-1 w-full font-mono"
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

export function KnetCardBrandSelector({
  name, value, onChange,
}: {
  name: string;
  value?: KnetCardBrand;
  onChange: (brand: KnetCardBrand) => void;
}) {
  const language = useRagnosStore((state) => state.language);
  return (
    <fieldset className="space-y-2 border-t border-desk-line pt-3">
      <legend className="text-sm font-medium">{language === 'ar' ? 'نوع بطاقة كي نت' : 'KNET card brand'}</legend>
      <div className="grid grid-cols-2 gap-2">
        {(['mastercard', 'visa'] as const).map((brand) => (
          <label key={brand} className="desk-choice flex justify-start gap-2">
            <input type="radio" name={name} value={brand} checked={value === brand}
              onChange={() => onChange(brand)} required />
            {brand === 'mastercard' ? 'Mastercard' : 'Visa'}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
