import { useId, useState } from 'react';
import { suggestArabicText } from '../../lib/arabicTransliterate';
import { ArabicSuggestHelper } from './ArabicSuggestHelper';

export function nextArabicSuggestion(previousEnglish: string, nextEnglish: string, arabic: string) {
  return !arabic.trim() || arabic.trim() === suggestArabicText(previousEnglish) ? suggestArabicText(nextEnglish) : arabic;
}

export function BilingualNameFields({ englishLabel, arabicLabel, englishName = 'nameEn', arabicName = 'nameAr',
  defaultEnglish = '', defaultArabic = '', arabicRequired = false }: {
  englishLabel: string; arabicLabel: string; englishName?: string; arabicName?: string;
  defaultEnglish?: string; defaultArabic?: string; arabicRequired?: boolean;
}) {
  const id = useId();
  const [english, setEnglish] = useState(defaultEnglish);
  const [arabic, setArabic] = useState(defaultArabic || suggestArabicText(defaultEnglish));
  return <>
    <div className="space-y-1">
      <label htmlFor={`${id}-en`} className="block text-xs font-medium">{englishLabel} <span className="text-red-500">*</span></label>
      <input id={`${id}-en`} name={englishName} required maxLength={160} className="desk-field w-full" value={english}
        onChange={(event) => {
          setArabic(nextArabicSuggestion(english, event.target.value, arabic));
          setEnglish(event.target.value);
        }} />
    </div>
    <div className="space-y-1">
      <label htmlFor={`${id}-ar`} className="block text-xs font-medium">{arabicLabel}</label>
      <input id={`${id}-ar`} name={arabicName} dir="rtl" required={arabicRequired} maxLength={160}
        className="desk-field w-full" value={arabic} onChange={(event) => setArabic(event.target.value)} />
      <ArabicSuggestHelper englishValue={english} arabicValue={arabic} onApply={setArabic} />
    </div>
  </>;
}
