import { useId, useState } from 'react';
import { Search } from 'lucide-react';
import { searchMembersByQuery } from '../../lib/gymCalculations';
import type { Language, Member } from '../../types/ragnos';

export function MemberSearchSelect({ members, selectedId, onSelect, language, id, label }: {
  members: Member[]; selectedId: string; onSelect: (id: string) => void; language: Language; id?: string; label: string;
}) {
  const listId = useId();
  const inputId = id ?? `${listId}-search`;
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  const ar = language === 'ar';
  const name = (member: Member) => ar ? member.fullNameAr : member.fullNameEn;
  const selected = members.find((member) => member.id === selectedId);
  const results = query.trim() && !dismissed ? searchMembersByQuery(members, query).slice(0, 12) : [];
  const expanded = Boolean(query.trim() && !dismissed);

  function select(member: Member) {
    setQuery('');
    setIndex(0);
    onSelect(member.id);
  }

  if (selected) return <div className="flex items-center justify-between gap-2 rounded-lg border border-desk-line bg-desk-nav px-3 py-2">
    <span className="min-w-0 text-sm"><bdi>{name(selected)}</bdi> · <bdi>#{selected.memberCode}</bdi></span>
    <button type="button" className="desk-control shrink-0 text-xs" onClick={() => { setQuery(''); onSelect(''); }}>
      {ar ? 'تغيير العضو' : 'Change member'}
    </button>
  </div>;

  return <div className="relative">
    <Search size={16} className="pointer-events-none absolute start-3 top-3 text-desk-muted" aria-hidden="true" />
    <input id={inputId} role="combobox" aria-label={label} aria-expanded={expanded} aria-controls={listId}
      aria-autocomplete="list" aria-activedescendant={results[index] ? `${listId}-${index}` : undefined}
      autoComplete="off" type="search" className="desk-field w-full ps-9" value={query}
      placeholder={ar ? 'الاسم أو الرقم أو الهاتف' : 'Name, member ID, or phone'}
      onChange={(event) => { setQuery(event.target.value); setIndex(0); setDismissed(false); }}
      onKeyDown={(event) => {
        if (event.key === 'ArrowDown' && results.length) { event.preventDefault(); setIndex((item) => (item + 1) % results.length); }
        if (event.key === 'ArrowUp' && results.length) { event.preventDefault(); setIndex((item) => (item + results.length - 1) % results.length); }
        if (event.key === 'Enter') { event.preventDefault(); if (results[index]) select(results[index]); }
        if (event.key === 'Escape' && expanded) { event.stopPropagation(); setDismissed(true); }
      }} />
    <div id={listId} role="listbox" aria-label={label} hidden={!expanded}
      className="mt-1 max-h-56 overflow-auto rounded-lg border border-desk-line bg-desk-panel">
      {results.length ? results.map((member, position) => (
        <button type="button" role="option" aria-selected={position === index} key={member.id} id={`${listId}-${position}`}
          className={`flex w-full flex-wrap justify-between gap-2 px-3 py-2 text-start text-sm hover:bg-desk-raised ${position === index ? 'bg-desk-nav' : ''}`}
          onClick={() => select(member)}>
          <span><bdi>{name(member)}</bdi> · <bdi>#{member.memberCode}</bdi></span>
          <bdi dir="ltr" className="text-xs text-desk-muted">{member.phone}</bdi>
        </button>
      )) : <p className="px-3 py-2 text-xs text-desk-muted">{ar ? 'لا يوجد أعضاء مطابقون' : 'No matching members'}</p>}
    </div>
  </div>;
}
