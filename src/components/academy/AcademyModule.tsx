import { useEffect, useState, type ReactNode } from 'react';
import { CalendarDays, Plus, Printer, RefreshCw, Search } from 'lucide-react';
import { toast } from 'sonner';
import {
  academyAppointmentElapsed, academyCategoryLabels, academyManager, academyPurchaseRemaining, academyPurchaseStatus,
  type AcademyCommand, type AcademyKid, type AcademyPlan,
} from '../../lib/academyDesk';
import { normalizeDisplayDigits } from '../../lib/branding';
import {
  calculateAgeFromDob, formatCsvCell, formatKnetCardLabel, formatKwd, formatPaymentBreakdownText, getKuwaitDateFromTimestamp,
  roundKwd, summarizeKnetCards,
} from '../../lib/gymCalculations';
import { useRagnosStore } from '../../stores/useRagnosStore';
import type { Receipt } from '../../types/ragnos';
import { ReceiptPreviewModal } from '../billing/ReceiptPreviewModal';
import { PrintPreviewShell, useDynamicPageStyle } from '../shared/PrintSheetPrimitives';
import { Avatar, ConfirmModal, ModalDialog, StatusText } from '../shared/UiPrimitives';
import { AcademyCheckout, AcademyEditorDialog, academyWeekdays, type AcademyEditor, type AcademyLabel } from './AcademyForms';
import { useAcademyDesk } from './useAcademyDesk';

type AcademyTab = 'kids' | 'plans' | 'coaches' | 'receipts';
type ProfileTab = 'profile' | 'plans' | 'payments';

function RecordList({ headings, rows, empty }: {
  headings: string[]; rows: { key: string; cells: ReactNode[] }[]; empty: string;
}) {
  return <div className="overflow-x-auto rounded-xl border border-desk-line bg-desk-panel">
    <table className="desk-table min-w-full text-sm">
      <thead className="desk-table-head"><tr>
        {headings.map((heading) => <th key={heading} scope="col" className="whitespace-nowrap px-4 py-3 text-start">{heading}</th>)}
      </tr></thead>
      <tbody className="divide-y divide-desk-line">
        {!rows.length && <tr><td colSpan={headings.length} className="p-4 text-desk-muted">{empty}</td></tr>}
        {rows.map(({ key, cells }) => <tr key={key} className="hover:bg-desk-raised">
          {cells.map((cell, index) => <td key={headings[index]} className="px-4 py-3 align-middle">{cell}</td>)}
        </tr>)}
      </tbody>
    </table>
  </div>;
}

function DetailList({ entries }: { entries: [string, ReactNode][] }) {
  return <dl className="divide-y divide-desk-line rounded-xl border border-desk-line">
    {entries.map(([label, value]) => <div key={label} className="grid gap-1 px-4 py-3 sm:grid-cols-[1fr_2fr]">
      <dt className="text-sm text-desk-muted">{label}</dt><dd className="break-words text-sm font-medium">{value}</dd>
    </div>)}
  </dl>;
}

export function AcademyModule() {
  const {
    auth, language, settings, academyPrograms, members, receipts: legacyReceipts,
  } = useRagnosStore();
  const desk = useAcademyDesk();
  const data = desk.data;
  const label: AcademyLabel = (en, ar) => language === 'ar' ? ar : en;
  const canOperate = auth.role !== 'trainer';
  const canManage = academyManager(auth.role);

  const [now, setNow] = useState(() => new Date().toISOString());
  useEffect(() => {
    const update = () => setNow(new Date().toISOString());
    const timer = window.setInterval(update, 30_000);
    document.addEventListener('visibilitychange', update);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', update); };
  }, []);

  const [tab, setTab] = useState<AcademyTab>(canOperate ? 'kids' : 'plans');
  const [search, setSearch] = useState('');
  const [receiptFrom, setReceiptFrom] = useState('');
  const [receiptTo, setReceiptTo] = useState('');
  const [receiptStatus, setReceiptStatus] = useState<'' | Receipt['status']>('');
  const [profileId, setProfileId] = useState('');
  const [profileTab, setProfileTab] = useState<ProfileTab>('profile');
  const [editor, setEditor] = useState<AcademyEditor>();
  const [checkout, setCheckout] = useState<{ kidId: string; plan?: AcademyPlan }>();
  const [showTimetable, setShowTimetable] = useState(false);
  const [showLegacy, setShowLegacy] = useState(false);
  const [timetableCoach, setTimetableCoach] = useState('');
  const [previewReceipt, setPreviewReceipt] = useState<Receipt | null>(null);
  const [printKid, setPrintKid] = useState<AcademyKid>();
  const [confirm, setConfirm] = useState<{ command: AcademyCommand; title: string; description: string }>();

  useDynamicPageStyle(Boolean(printKid), 'a4-portrait');

  async function submit(command: AcademyCommand) {
    try {
      const result = await desk.save(command);
      if (command.type === 'kid' && !command.id && result.kidId) {
        setCheckout({ kidId: result.kidId });
        toast.success(label(`Academy ID ${result.kidId} assigned`, `تم إنشاء رقم الأكاديمية ${result.kidId}`));
      } else if (command.type === 'purchase') {
        const receipt = result.state.receipts.find((entry) => entry.id === result.receiptId);
        if (receipt) {
          setPreviewReceipt(receipt);
          toast.success(label(`Academy receipt ${receipt.receiptNumber} issued`, `تم إصدار إيصال الأكاديمية ${receipt.receiptNumber}`));
        }
      } else {
        toast.success(label('Academy record updated', 'تم تحديث سجل الأكاديمية'));
      }
      return true;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : label('Academy update failed', 'تعذر تحديث الأكاديمية'));
      return false;
    }
  }

  const today = getKuwaitDateFromTimestamp(now);
  const profile = data?.kids.find((entry) => entry.id === profileId);
  const checkoutKid = data?.kids.find((entry) => entry.id === checkout?.kidId);
  const query = normalizeDisplayDigits(search.trim()).toLowerCase();
  const matchesKid = (kid: AcademyKid) => {
    if (!query) return true;
    const digits = query.replace(/\D/g, '');
    return [kid.name, kid.nameAr ?? '', kid.id, kid.guardianName, kid.guardianPhone].some((value) => value.toLowerCase().includes(query)) ||
      (digits.length >= 4 && kid.guardianPhone.replace(/\D/g, '').includes(digits));
  };
  const statusLabels = {
    upcoming: label('Upcoming', 'قادم'), active: label('Active', 'نشط'),
    expired: label('Expired', 'منتهٍ'), cancelled: label('Voided', 'ملغى'),
  };
  const purposeLabels = {
    new: label('New plan', 'خطة جديدة'), renewal: label('Renewal', 'تجديد'), upgrade: label('Upgrade', 'ترقية'),
  };
  const tabs: { id: AcademyTab; label: string }[] = [
    ...(canOperate ? [{ id: 'kids' as const, label: label('Kids', 'الأطفال') }] : []),
    { id: 'plans', label: label('Plans', 'الخطط') },
    { id: 'coaches', label: label('Coaches & trainers', 'المدربون') },
    ...(canOperate ? [{ id: 'receipts' as const, label: label('Receipts', 'الإيصالات') }] : []),
  ];

  const showProfile = (id: string) => { setProfileId(id); setProfileTab('profile'); };
  const showReceipt = (receipt: Receipt) => setPreviewReceipt(receipt);
  const money = (value: number) => formatKwd(value, language);
  const empty = label('No matching records.', 'لا توجد سجلات مطابقة.');
  const actionHeading = label('Actions', 'الإجراءات');
  const planHeading = label('Plan', 'الخطة');
  const statusHeading = label('Status', 'الحالة');
  const datedReceipts = data?.receipts.filter((receipt) => {
    const date = getKuwaitDateFromTimestamp(receipt.createdAt);
    return (!receiptFrom || date >= receiptFrom) && (!receiptTo || date <= receiptTo);
  }) ?? [];
  const listedReceipts = datedReceipts.filter((receipt) => (!receiptStatus || receipt.status === receiptStatus) &&
    [receipt.receiptNumber, receipt.memberNameEn, receipt.memberCode, formatPaymentBreakdownText(receipt, language)]
      .some((entry) => entry.toLowerCase().includes(query)));
  const paid = datedReceipts.filter((receipt) => receipt.status === 'PAID');
  const knet = summarizeKnetCards(paid);

  function exportReceipts() {
    const rows = [
      [label('Receipt', 'الإيصال'), label('Academy ID', 'رقم الأكاديمية'), label('Child', 'الطفل'),
        label('Payment date', 'تاريخ الدفع'), label('Payment', 'الدفع'), label('Amount (KWD)', 'المبلغ (د.ك)'), statusHeading],
      ...listedReceipts.map((receipt) => [
        receipt.receiptNumber, receipt.memberCode, receipt.memberNameEn, getKuwaitDateFromTimestamp(receipt.createdAt),
        formatPaymentBreakdownText(receipt, language), receipt.paidAmountKwd.toFixed(3), receipt.status,
      ]),
    ];
    const url = URL.createObjectURL(new Blob(['\uFEFF', rows.map((row) => row.map(formatCsvCell).join(',')).join('\n')], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `academy-receipts-${today}.csv`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function childDetails(kid: AcademyKid): [string, ReactNode][] {
    const age = calculateAgeFromDob(kid.dob, today);
    return [
      [label('Academy ID', 'رقم الأكاديمية'), <bdi>{kid.id}</bdi>],
      [label('Child name', 'اسم الطفل'), <bdi>{kid.name}</bdi>],
      [label('Arabic name', 'الاسم بالعربية'), <bdi>{kid.nameAr || '—'}</bdi>],
      [label('Civil ID', 'الرقم المدني'), <bdi dir="ltr">{kid.civilId || '—'}</bdi>],
      [label('Date of birth', 'تاريخ الميلاد'), <><bdi dir="ltr">{kid.dob}</bdi>{age !== null ? ` · ${label(`${age} years`, `${age} سنة`)}` : ''}</>],
      [label('Address', 'العنوان'), kid.address],
      [label('Guardian name', 'اسم ولي الأمر'), <bdi>{kid.guardianName}</bdi>],
      [label('Guardian phone', 'هاتف ولي الأمر'), <bdi dir="ltr">{kid.guardianPhone}</bdi>],
      [label('Admitted on', 'تاريخ التسجيل'), <bdi dir="ltr">{getKuwaitDateFromTimestamp(kid.createdAt)}</bdi>],
    ];
  }

  function receiptTable(receipts: Receipt[], includeChild = true) {
    return <RecordList headings={[
      label('Receipt', 'الإيصال'), ...(includeChild ? [label('Child', 'الطفل')] : []),
      label('Payment date', 'تاريخ الدفع'), label('Payment', 'الدفع'), label('Amount', 'المبلغ'), statusHeading, actionHeading,
    ]} empty={empty} rows={receipts.map((receipt) => ({
      key: receipt.id,
      cells: [
        <bdi className="font-mono font-medium">{receipt.receiptNumber}</bdi>,
        ...(includeChild ? [<button type="button" className="text-start font-medium text-desk-accent underline"
          onClick={() => showProfile(receipt.memberId)}><bdi>{receipt.memberNameEn}</bdi> · <bdi>{receipt.memberCode}</bdi></button>] : []),
        <bdi dir="ltr">{getKuwaitDateFromTimestamp(receipt.createdAt)}</bdi>,
        formatPaymentBreakdownText(receipt, language), money(receipt.paidAmountKwd),
        <StatusText status={receipt.status === 'PAID' ? 'success' : 'danger'} label={receipt.status === 'PAID' ? label('Paid', 'مدفوع') : statusLabels.cancelled} />,
        <div className="flex flex-wrap gap-2">
          <button type="button" className="desk-control" onClick={() => showReceipt(receipt)}>{label('View / print', 'عرض / طباعة')}</button>
          {canManage && receipt.status === 'PAID' && <button type="button" className="desk-control text-red-600" onClick={() => setConfirm({
            title: label('Void Academy receipt?', 'إلغاء إيصال الأكاديمية؟'),
            description: label('Voiding is available before this package starts. The receipt remains in history.', 'يمكن الإلغاء قبل بدء الخطة. يبقى الإيصال في السجل.'),
            command: { type: 'void', id: receipt.id },
          })}>{label('Void', 'إلغاء')}</button>}
        </div>,
      ],
    }))} />;
  }

  return <div className="space-y-5">
    <div className="desk-module-header">
      <div>
        <h1 className="desk-heading">{label('Academy', 'الأكاديمية')}</h1>
        <p className="desk-caption">{label('Kids fitness and swimming · Under 18', 'لياقة وسباحة الأطفال · دون 18 سنة')}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="desk-control" onClick={() => setShowTimetable(true)} disabled={!data}>
          <CalendarDays size={16} aria-hidden="true" /> {label('Timetable', 'الجدول')}
        </button>
        {canOperate && <button type="button" className="desk-primary" disabled={!data} onClick={() => setEditor({ kind: 'kid' })}>
          <Plus size={16} aria-hidden="true" /> {label('Admit child', 'تسجيل طفل')}
        </button>}
      </div>
    </div>
    {desk.loading ? <p className="desk-panel p-4 text-sm text-desk-muted">{label('Loading Academy records…', 'جارٍ تحميل سجلات الأكاديمية…')}</p>
      : !data ? <div className="desk-panel space-y-3 p-4" role="alert">
        <p>{desk.loadError}</p><button type="button" className="desk-control" onClick={desk.refresh}>{label('Retry', 'إعادة المحاولة')}</button>
      </div> : <>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <nav className="flex flex-wrap gap-2" aria-label={label('Academy sections', 'أقسام الأكاديمية')}>
            {tabs.map((entry) => <button key={entry.id} type="button" aria-pressed={tab === entry.id}
              className={tab === entry.id ? 'desk-primary' : 'desk-control'} onClick={() => { setTab(entry.id); setSearch(''); }}>{entry.label}</button>)}
          </nav>
          <button type="button" className="desk-control" onClick={desk.refresh} disabled={desk.busy}>
            <RefreshCw size={15} aria-hidden="true" /> {label('Refresh', 'تحديث')}
          </button>
        </div>

        {tab === 'kids' && canOperate && <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="relative block w-full sm:max-w-sm">
              <Search className="absolute start-3 top-3 text-desk-muted" size={16} aria-hidden="true" />
              <input type="search" aria-label={label('Search children', 'البحث عن طفل')} className="desk-field w-full ps-9"
                placeholder={label('Name, Academy ID, or guardian phone', 'الاسم أو الرقم أو هاتف ولي الأمر')}
                value={search} onChange={(event) => setSearch(event.target.value)} />
            </label>
            {academyPrograms.length > 0 && <button type="button" className="desk-control" onClick={() => setShowLegacy(true)}>{label('Previous enrolments', 'التسجيلات السابقة')}</button>}
          </div>
          <RecordList headings={[label('Academy ID', 'رقم الأكاديمية'), label('Child', 'الطفل'), label('Guardian', 'ولي الأمر'),
            label('Guardian phone', 'هاتف ولي الأمر'), label('Current packages', 'الخطط الحالية'), actionHeading]} empty={empty}
            rows={data.kids.filter(matchesKid).map((kid) => {
              const current = data.purchases.filter((entry) => entry.kidId === kid.id &&
                ['active', 'upcoming'].includes(academyPurchaseStatus(entry, now)));
              return { key: kid.id, cells: [
                <bdi className="font-mono text-desk-accent">{kid.id}</bdi>, <bdi className="font-medium">{kid.name}</bdi>,
                <bdi>{kid.guardianName}</bdi>, <bdi dir="ltr">{kid.guardianPhone}</bdi>,
                current.length ? current.map((entry) => label(entry.plan.nameEn, entry.plan.nameAr)).join(' · ') : label('No current plan', 'لا توجد خطة حالية'),
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="desk-control" aria-label={`${label('Profile', 'الملف')} ${kid.name}`} onClick={() => showProfile(kid.id)}>{label('Profile', 'الملف')}</button>
                  <button type="button" className="desk-control" onClick={() => setCheckout({ kidId: kid.id })}>{label('Choose plan', 'اختيار خطة')}</button>
                </div>,
              ] };
            })} />
        </section>}

        {tab === 'plans' && <section className="space-y-3">
          {canManage && <button type="button" className="desk-primary" onClick={() => setEditor({ kind: 'plan' })}><Plus size={15} />{label('Add plan', 'إضافة خطة')}</button>}
          <RecordList headings={[label('Plan ID', 'رقم الخطة'), planHeading, label('Type', 'النوع'), label('Age', 'العمر'),
            label('Sessions / classes', 'الجلسات / الحصص'), label('Price', 'السعر'), statusHeading, ...(canManage ? [actionHeading] : [])]}
            empty={empty} rows={data.plans.map((plan) => ({
              key: plan.id,
              cells: [
                <bdi className="font-mono">{plan.id}</bdi>, label(plan.nameEn, plan.nameAr), label(...academyCategoryLabels[plan.category]),
                plan.minAge === 0 ? label(`Up to ${plan.maxAge}`, `حتى ${plan.maxAge}`) : <bdi>{plan.minAge}–{plan.maxAge}</bdi>,
                plan.category === 'fitness_monthly' ? label(`${plan.classes} classes · monthly`, `${plan.classes} حصة · شهري`)
                  : label(`${plan.classes} · ${plan.durationMinutes} min`, `${plan.classes} · ${plan.durationMinutes} دقيقة`),
                money(plan.feeKwd), <StatusText status={plan.active ? 'success' : 'neutral'} label={plan.active ? statusLabels.active : label('Inactive', 'غير نشط')} />,
                ...(canManage ? [<div className="flex flex-wrap gap-2">
                  <button type="button" className="desk-control" onClick={() => setEditor({ kind: 'plan', record: plan })}>{label('Edit', 'تعديل')}</button>
                  <button type="button" className="desk-control" disabled={desk.busy}
                    onClick={() => void submit({ type: 'plan', id: plan.id, plan: { ...plan, active: !plan.active } })}>
                    {plan.active ? label('Deactivate', 'إيقاف') : label('Activate', 'تفعيل')}
                  </button>
                  <button type="button" className="desk-control text-red-600" onClick={() => setConfirm({
                    command: { type: 'remove', entity: 'plan', id: plan.id }, title: label('Delete this Academy plan?', 'حذف هذه الخطة؟'),
                    description: label('Only unused plans can be deleted. Plans with purchase history can be deactivated.', 'يمكن حذف الخطط غير المستخدمة. يمكن إيقاف الخطط التي لها سجل مشتريات.'),
                  })}>{label('Delete', 'حذف')}</button>
                </div>] : []),
              ],
            }))} />
        </section>}

        {tab === 'coaches' && <section className="space-y-3">
          {canManage && <button type="button" className="desk-primary" onClick={() => setEditor({ kind: 'coach' })}><Plus size={15} />{label('Add coach or trainer', 'إضافة مدرب')}</button>}
          <RecordList headings={[label('Coach ID', 'رقم المدرب'), label('Name', 'الاسم'), label('Role', 'الدور'),
            label('Activities', 'الأنشطة'), ...(canManage ? [label('Phone', 'الهاتف')] : []), statusHeading, ...(canManage ? [actionHeading] : [])]}
            empty={empty} rows={data.coaches.map((coach) => ({
              key: coach.id,
              cells: [
                <bdi className="font-mono">{coach.id}</bdi>, label(coach.nameEn, coach.nameAr), coach.role === 'coach' ? label('Coach', 'كابتن') : label('Trainer', 'مدرب'),
                coach.categories.map((entry) => label(...academyCategoryLabels[entry])).join(' · '),
                ...(canManage ? [<bdi dir="ltr">{coach.phone || '—'}</bdi>] : []),
                <StatusText status={coach.active ? 'success' : 'neutral'} label={coach.active ? statusLabels.active : label('Inactive', 'غير نشط')} />,
                ...(canManage ? [<div className="flex flex-wrap gap-2">
                  <button type="button" className="desk-control" onClick={() => setEditor({ kind: 'coach', record: coach })}>{label('Edit', 'تعديل')}</button>
                  <button type="button" className="desk-control" disabled={desk.busy}
                    onClick={() => void submit({ type: 'coach', id: coach.id, coach: { ...coach, active: !coach.active } })}>
                    {coach.active ? label('Deactivate', 'إيقاف') : label('Activate', 'تفعيل')}
                  </button>
                  <button type="button" className="desk-control text-red-600" onClick={() => setConfirm({
                    command: { type: 'remove', entity: 'coach', id: coach.id }, title: label('Delete this Academy coach?', 'حذف هذا المدرب؟'),
                    description: label('Coaches with booking history can be deactivated. Deleting an unused coach removes their timetable slots.', 'يمكن إيقاف المدربين الذين لهم حجوزات. حذف المدرب غير المستخدم يزيل مواعيده.'),
                  })}>{label('Delete', 'حذف')}</button>
                </div>] : []),
              ],
            }))} />
        </section>}

        {tab === 'receipts' && canOperate && <section className="space-y-3">
          <dl className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
            {[
              [label('Academy collections', 'تحصيل الأكاديمية'), roundKwd(paid.reduce((sum, receipt) => sum + receipt.paidAmountKwd, 0))],
              [formatKnetCardLabel('mastercard', language), knet.mastercard],
              [formatKnetCardLabel('visa', language), knet.visa],
              [label('KNET (Unclassified)', 'كي نت بدون نوع بطاقة'), knet.unclassified],
            ].map(([name, value]) => (
              <div key={name} className="desk-panel p-4"><dt className="text-xs text-desk-muted">{name}</dt>
                <dd className="mt-1 font-mono text-lg font-medium tabular-nums">{money(Number(value))}</dd>
              </div>
            ))}
          </dl>
          <div className="flex flex-wrap items-end gap-2">
            <input aria-label={label('Search Academy receipts', 'البحث في إيصالات الأكاديمية')} type="search" className="desk-field w-full sm:max-w-sm"
              placeholder={label('Receipt, child, or Academy ID', 'الإيصال أو اسم الطفل أو الرقم')} value={search} onChange={(event) => setSearch(event.target.value)} />
            <label className="space-y-1 text-xs"><span className="block">{label('From', 'من')}</span>
              <input type="date" className="desk-field" value={receiptFrom} max={receiptTo || undefined} onChange={(event) => setReceiptFrom(event.target.value)} />
            </label>
            <label className="space-y-1 text-xs"><span className="block">{label('To', 'إلى')}</span>
              <input type="date" className="desk-field" value={receiptTo} min={receiptFrom || undefined} onChange={(event) => setReceiptTo(event.target.value)} />
            </label>
            <select aria-label={statusHeading} className="desk-field" value={receiptStatus} onChange={(event) => setReceiptStatus(event.target.value as typeof receiptStatus)}>
              <option value="">{label('All receipts', 'كل الإيصالات')}</option>
              <option value="PAID">{label('Paid', 'مدفوع')}</option>
              <option value="CANCELLED">{statusLabels.cancelled}</option>
            </select>
            <button type="button" className="desk-control" onClick={exportReceipts} disabled={!listedReceipts.length}>{label('Export CSV', 'تنزيل CSV')}</button>
          </div>
          {receiptTable(listedReceipts)}

        </section>}

        {profile && <ModalDialog open onClose={() => setProfileId('')} title={label('Academy child profile', 'ملف طفل الأكاديمية')} maxWidth="max-w-5xl">
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3"><Avatar size="xl" name={profile.name} />
                <div><h2 className="text-xl font-semibold"><bdi>{profile.name}</bdi></h2>
                  <bdi className="font-mono text-sm text-desk-accent">{profile.id}</bdi></div></div>
              <button type="button" className="desk-primary" onClick={() => setCheckout({ kidId: profile.id })}>{label('Choose plan', 'اختيار خطة')}</button>
            </div>
            <nav className="flex flex-wrap gap-2" aria-label={label('Child profile sections', 'أقسام ملف الطفل')}>
              {([
                ['profile', label('Profile', 'الملف')], ['plans', label('Plan history', 'سجل الخطط')],
                ['payments', label('Payments', 'المدفوعات')],
              ] as const).map(([id, name]) => <button key={id} type="button" aria-pressed={profileTab === id}
                className={profileTab === id ? 'desk-primary' : 'desk-control'} onClick={() => setProfileTab(id)}>{name}</button>)}
            </nav>
            {profileTab === 'profile' && <>
              <DetailList entries={childDetails(profile)} />
              <div className="flex flex-wrap gap-2">
                <button type="button" className="desk-control" onClick={() => setEditor({ kind: 'kid', record: profile })}>{label('Edit profile', 'تعديل الملف')}</button>
                <button type="button" className="desk-control" onClick={() => setPrintKid(profile)}><Printer size={15} />{label('Print profile', 'طباعة الملف')}</button>
              </div>
            </>}
            {profileTab === 'plans' && <div className="space-y-2">
              {data.purchases.filter((entry) => entry.kidId === profile.id).map((entry) => {
                const status = academyPurchaseStatus(entry, now);
                const actualPlan = data.plans.find((plan) => plan.id === entry.plan.id && plan.active);
                const receipt = data.receipts.find((receipt) => receipt.linkedEntityId === entry.id);
                return <article key={entry.id} className="space-y-2 rounded-xl border border-desk-line p-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div><h3 className="font-medium">{label(entry.plan.nameEn, entry.plan.nameAr)}</h3>
                      <p className="mt-1 text-xs text-desk-muted">{purposeLabels[entry.kind]} · <bdi dir="ltr">{entry.startDate} → {entry.endDate}</bdi>
                        {entry.coach && ` · ${label(entry.coach.nameEn, entry.coach.nameAr)}`}</p></div>
                    <StatusText status={status === 'active' ? 'success' : status === 'cancelled' ? 'danger' : 'neutral'} label={statusLabels[status]} />
                  </div>
                  {entry.appointments.length > 0 && <details className="text-sm">
                    <summary className="cursor-pointer">{label('Booked sessions', 'الجلسات المحجوزة')} · {label(`${academyPurchaseRemaining(entry, now)} remaining`, `${academyPurchaseRemaining(entry, now)} متبقية`)}</summary>
                    <ul className="mt-2 grid gap-1 sm:grid-cols-2">
                      {entry.appointments.map((appointment) => <li key={appointment.day} className="text-xs">
                        <bdi dir="ltr">{appointment.day} · {appointment.start}–{appointment.end}</bdi> · {entry.cancelledAt ? statusLabels.cancelled
                          : academyAppointmentElapsed(appointment, now) ? label('Used', 'مستخدمة') : label('Booked', 'محجوزة')}
                      </li>)}
                    </ul>
                  </details>}
                  <div className="flex flex-wrap gap-2">
                    {actualPlan && !entry.cancelledAt && <button type="button" className="desk-control"
                      onClick={() => setCheckout({ kidId: profile.id, plan: actualPlan })}>{label('Renew / upgrade', 'تجديد / ترقية')}</button>}
                    {receipt && <button type="button" className="desk-control" onClick={() => showReceipt(receipt)}>{label('Receipt', 'الإيصال')} <bdi>{receipt.receiptNumber}</bdi></button>}
                  </div>
                </article>;
              })}
              {!data.purchases.some((entry) => entry.kidId === profile.id) && <p className="text-sm text-desk-muted">{label('No plans purchased yet.', 'لا توجد خطط مشتراة.')}</p>}
            </div>}
            {profileTab === 'payments' && receiptTable(data.receipts.filter((receipt) => receipt.memberId === profile.id), false)}
          </div>
        </ModalDialog>}

        <ModalDialog open={showTimetable} onClose={() => setShowTimetable(false)} title={label('Academy timetable', 'جدول الأكاديمية')} maxWidth="max-w-5xl">
          <div className="space-y-3">
            <div className="flex flex-wrap justify-between gap-2">
              <select aria-label={label('Filter timetable by coach', 'تصفية الجدول حسب المدرب')} value={timetableCoach}
                onChange={(event) => setTimetableCoach(event.target.value)} className="desk-field">
                <option value="">{label('All coaches and trainers', 'جميع المدربين')}</option>
                {data.coaches.map((coach) => <option key={coach.id} value={coach.id}>{label(coach.nameEn, coach.nameAr)}</option>)}
              </select>
              {canManage && <button type="button" className="desk-primary" onClick={() => setEditor({ kind: 'slot' })}>{label('Add timetable slot', 'إضافة موعد')}</button>}
            </div>
            <RecordList headings={[label('Day', 'اليوم'), label('Coach or trainer', 'المدرب'), label('Activity', 'النشاط'), label('Time', 'الوقت'), ...(canManage ? [actionHeading] : [])]} empty={empty}
              rows={[...data.slots].filter((slot) => !timetableCoach || slot.coachId === timetableCoach)
                .sort((a, b) => a.weekday - b.weekday || a.start.localeCompare(b.start)).map((slot) => {
                  const coach = data.coaches.find((entry) => entry.id === slot.coachId);
                  return { key: slot.id, cells: [
                    label(academyWeekdays[slot.weekday][0], academyWeekdays[slot.weekday][1]), coach ? label(coach.nameEn, coach.nameAr) : '—',
                    label(...academyCategoryLabels[slot.category]), <bdi dir="ltr">{slot.start}–{slot.end}</bdi>,
                    ...(canManage ? [<div className="flex flex-wrap gap-2">
                      <button type="button" className="desk-control" onClick={() => setEditor({ kind: 'slot', record: slot })}>{label('Edit', 'تعديل')}</button>
                      <button type="button" className="desk-control text-red-600" onClick={() => setConfirm({
                        command: { type: 'remove', entity: 'slot', id: slot.id }, title: label('Remove this weekly slot?', 'حذف الموعد الأسبوعي؟'),
                        description: label('Existing paid bookings keep their original dates and times.', 'تحتفظ الحجوزات المدفوعة بمواعيدها.'),
                      })}>{label('Remove', 'حذف')}</button>
                    </div>] : []),
                  ] };
                })} />
          </div>
        </ModalDialog>

        <ModalDialog open={showLegacy} onClose={() => setShowLegacy(false)} title={label('Previous Academy enrolments', 'تسجيلات الأكاديمية السابقة')} maxWidth="max-w-4xl">
          <RecordList headings={[label('Previous program', 'البرنامج السابق'), label('Enrolled members', 'الأعضاء المسجلون'), label('Previous receipts', 'الإيصالات السابقة')]}
            empty={empty} rows={academyPrograms.map((program) => ({
              key: program.id,
              cells: [
                label(program.nameEn, program.nameAr),
                program.enrolledMemberIds.map((id) => members.find((member) => member.id === id))
                  .map((member) => member ? label(member.fullNameEn, member.fullNameAr) : '').filter(Boolean).join(' · ') || '—',
                <div className="flex flex-wrap gap-2">{legacyReceipts.filter((receipt) =>
                  receipt.id === program.receiptId || receipt.linkedEntityId === program.id).map((receipt) => (
                    <button type="button" key={receipt.id} className="desk-control" onClick={() => showReceipt(receipt)}><bdi>{receipt.receiptNumber}</bdi></button>
                  ))}</div>,
              ],
            }))} />
        </ModalDialog>

        {editor && <AcademyEditorDialog key={`${editor.kind}-${editor.record?.id ?? 'new'}`} editor={editor}
          data={data} label={label} busy={desk.busy} submit={submit} close={() => setEditor(undefined)} />}
        {checkout && checkoutKid && <AcademyCheckout key={checkoutKid.id} data={data} kid={checkoutKid}
          initialPlan={checkout.plan} now={now} label={label} busy={desk.busy} submit={submit} close={() => setCheckout(undefined)} />}
      </>}

    <ConfirmModal open={Boolean(confirm)} onClose={() => setConfirm(undefined)} title={confirm?.title ?? ''}
      description={confirm?.description ?? ''} confirmLabel={label('Confirm', 'تأكيد')} cancelLabel={label('Cancel', 'إلغاء')}
      tone="danger" onConfirm={() => { if (confirm) void submit(confirm.command); }} />

    {printKid && <PrintPreviewShell title={label('Academy child profile', 'ملف طفل الأكاديمية')} onClose={() => setPrintKid(undefined)}
      printLabel={label('Print', 'طباعة')} downloadLabel={label('Download PDF', 'تنزيل PDF')} language={language}
      pdfFilename={`Academy-${printKid.id}`} maxWidth="max-w-3xl">
      <div className="print-area space-y-4 bg-white p-6 text-slate-900">
        <div className="border-b border-slate-300 pb-3">
          <p className="text-sm">{label(settings.gymNameEn, settings.gymNameAr)} · {label('Academy', 'الأكاديمية')}</p>
          <h2 className="mt-1 text-2xl font-semibold"><bdi>{printKid.name}</bdi></h2>
        </div>
        <DetailList entries={childDetails(printKid)} />
      </div>
    </PrintPreviewShell>}
    <ReceiptPreviewModal receipt={previewReceipt} language={language} onClose={() => setPreviewReceipt(null)} />
  </div>;
}
