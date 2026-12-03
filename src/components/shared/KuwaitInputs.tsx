import React from 'react';
import {
  extractKuwaitLocalDigits,
  normalizeCivilIdInput,
} from '../../lib/gymCalculations';
import { normalizeDisplayDigits } from '../../lib/branding';

export function KuwaitPhoneInput({
  id,
  name,
  value,
  onChange,
  placeholder = '99123456',
  required = false,
  className = '',
  'aria-label': ariaLabel,
}: {
  id?: string;
  name?: string;
  value: string;
  onChange: (normalizedValue: string) => void;
  placeholder?: string;
  required?: boolean;
  className?: string;
  'aria-label'?: string;
}) {
  const localDigits = extractKuwaitLocalDigits(value);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const nextDigits = extractKuwaitLocalDigits(normalizeDisplayDigits(e.target.value));
    onChange(nextDigits ? `+965 ${nextDigits}` : '');
  };

  return (
    <div
      dir="ltr"
      className={`flex min-h-10 min-w-0 items-stretch overflow-hidden rounded-lg border border-desk-line bg-desk-nav focus-within:border-desk-accent focus-within:ring-2 focus-within:ring-desk-accent/35 ${className}`}
    >
      <span className="flex shrink-0 select-none items-center border-e border-desk-line bg-desk-raised px-3 font-mono text-xs text-desk-secondary">
        +965
      </span>
      <input
        id={id}
        name={name}
        type="tel"
        inputMode="numeric"
        maxLength={8}
        pattern="[0-9]{8}"
        required={required}
        aria-label={ariaLabel}
        placeholder={placeholder}
        value={localDigits}
        onChange={handleChange}
        className="min-w-0 flex-1 bg-transparent px-3 py-2 font-mono text-sm text-desk-ink outline-none placeholder:text-desk-muted"
      />
      <span
        className={`flex shrink-0 items-center pe-3 font-mono text-xs tabular-nums ${
          localDigits.length === 8
            ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
            : 'text-desk-muted'
        }`}
      >
        {localDigits.length}/8
      </span>
    </div>
  );
}

export function CivilIdInput({
  id,
  name,
  value,
  onChange,
  placeholder = '294051200812',
  required = false,
  isInvalid = false,
  className = '',
  'aria-label': ariaLabel,
}: {
  id?: string;
  name?: string;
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
      className={`flex min-h-10 min-w-0 items-stretch overflow-hidden rounded-lg border ${
        isInvalid
          ? 'border-red-500 dark:border-red-500'
          : 'border-desk-line'
      } bg-desk-nav focus-within:ring-2 focus-within:ring-desk-accent/35 ${className}`}
    >
      <input
        id={id}
        name={name}
        type="text"
        inputMode="numeric"
        maxLength={12}
        pattern="[0-9]{12}"
        aria-invalid={isInvalid || undefined}
        required={required}
        aria-label={ariaLabel}
        placeholder={placeholder}
        value={digits}
        onChange={(e) => onChange(normalizeCivilIdInput(normalizeDisplayDigits(e.target.value)))}
        className="min-w-0 flex-1 bg-transparent px-3 py-2 font-mono text-sm text-desk-ink outline-none placeholder:text-desk-muted"
      />
      <span
        className={`flex shrink-0 items-center pe-3 font-mono text-xs tabular-nums ${
          digits.length === 12
            ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
            : 'text-desk-muted'
        }`}
      >
        {digits.length}/12
      </span>
    </div>
  );
}
