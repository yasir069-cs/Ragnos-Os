import React from 'react';
import { Languages } from 'lucide-react';
import { suggestArabicText } from '../../lib/arabicTransliterate';
import { useRagnosStore } from '../../stores/useRagnosStore';

export function ArabicSuggestHelper({
  englishValue,
  arabicValue,
  onApply,
}: {
  englishValue: string;
  arabicValue: string;
  onApply: (suggested: string) => void;
}) {
  const language = useRagnosStore((s) => s.language);
  const suggestion = suggestArabicText(englishValue);
  if (!suggestion || suggestion === arabicValue.trim()) return null;

  return (
    <div className="mt-2">
      <button
        type="button"
        onClick={() => onApply(suggestion)}
        className="desk-control max-w-full flex-wrap justify-start py-1 text-xs"
      >
        <Languages size={16} strokeWidth={1.5} className="shrink-0" aria-hidden="true" />
        <bdi dir="rtl" lang="ar" className="min-w-0 break-words font-medium">
          {suggestion}
        </bdi>
        <span className="text-desk-muted">
          {language === 'ar' ? 'استخدام المقترح' : 'Use Arabic'}
        </span>
      </button>
    </div>
  );
}
