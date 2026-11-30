import React from 'react';
import {
  extractKuwaitLocalDigits,
  normalizeCivilIdInput,
} from '../../lib/gymCalculations';

export function KuwaitPhoneInput({
  id,
  value,
  onChange,
  placeholder = '99123456',
  required = false,
  className = '',
  'aria-label': ariaLabel,
}: {
  id?: string;
  value: string;
  onChange: (normalizedValue: string) => void;
  placeholder?: string;
  required?: boolean;
  className?: string;
  'aria-label'?: string;
}) {
  const localDigits = extractKuwaitLocalDigits(value);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const nextDigits = extractKuwaitLocalDigits(e.target.value);
    onChange(nextDigits ? `+965 ${nextDigits}` : '');
  };

  return (
    <div
      dir="ltr"
      className={`flex items-center rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] overflow-hidden focus-within:ring-2 focus-within:ring-[#00D9F5] ${className}`}
    >
      <span className="px-2.5 py-2 text-xs font-mono font-semibold bg-slate-100 dark:bg-[#141A24] text-slate-700 dark:text-[#00D9F5] border-r border-slate-200 dark:border-slate-700 select-none shrink-0">
        +965
      </span>
      <input
        id={id}
        type="tel"
        inputMode="numeric"
        maxLength={8}
        required={required}
        aria-label={ariaLabel}
        placeholder={placeholder}
        value={localDigits}
        onChange={handleChange}
        className="w-full min-w-0 bg-transparent px-2.5 py-2 text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none"
      />
      <span
        className={`pe-2.5 text-[10px] font-mono tabular-nums shrink-0 ${
          localDigits.length === 8
            ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
            : 'text-slate-400'
        }`}
      >
        {localDigits.length}/8
      </span>
    </div>
  );
}

export function CivilIdInput({
  id,
  value,
  onChange,
  placeholder = '294051200812',
  required = false,
  isInvalid = false,
  className = '',
  'aria-label': ariaLabel,
}: {
  id?: string;
  value: string;
  onChange: (digits: string) => void;
  placeholder?: string;
  required?: boolean;
  isInvalid?: boolean;
  className?: string;
  'aria-label'?: string;
}) {
  const digits = normalizeCivilIdInput(value);

  return (
    <div
      dir="ltr"
      className={`flex items-center rounded-xl border ${
        isInvalid
          ? 'border-red-500 dark:border-red-500'
          : 'border-slate-300 dark:border-slate-700'
      } bg-white dark:bg-[#090D14] overflow-hidden focus-within:ring-2 focus-within:ring-[#00D9F5] ${className}`}
    >
      <input
        id={id}
        type="text"
        inputMode="numeric"
        maxLength={12}
        required={required}
        aria-label={ariaLabel}
        placeholder={placeholder}
        value={digits}
        onChange={(e) => onChange(normalizeCivilIdInput(e.target.value))}
        className="w-full min-w-0 bg-transparent px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none"
      />
      <span
        className={`pe-2.5 text-[10px] font-mono tabular-nums shrink-0 ${
          digits.length === 12
            ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
            : 'text-slate-400'
        }`}
      >
        {digits.length}/12
      </span>
    </div>
  );
}
