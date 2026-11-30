import React from 'react';
import { Sparkles } from 'lucide-react';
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
    <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px]">
      <button
        type="button"
        onClick={() => onApply(suggestion)}
        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-[#00AEEF]/40 bg-[#00AEEF]/10 text-[#0077B6] dark:text-[#00D9F5] hover:bg-[#00AEEF]/20 transition-colors"
      >
        <Sparkles className="h-3 w-3 shrink-0" />
        <span dir="rtl" className="font-arabic font-medium">
          {suggestion}
        </span>
        <span className="text-[10px] opacity-80">
          · {language === 'ar' ? 'استخدام المقترح' : 'Use Arabic'}
        </span>
      </button>
    </div>
  );
}
