import { useId, useState, type FormEvent, type ReactElement, type ReactNode, cloneElement } from 'react';
import { Printer } from 'lucide-react';
import { toast } from 'sonner';
import { normalizeDisplayDigits } from '../../lib/branding';
import {
  formatKnetCardLabel, formatKwd, formatPaymentBreakdownText, getDefaultPaymentBreakdown, getKuwaitTodayIso,
  getKuwaitDateFromTimestamp, getKuwaitTimeFromTimestamp, summarizeKnetCards, validatePaymentBreakdown,
} from '../../lib/gymCalculations';
import {
  deskCategoryLabels, deskPackageStatus, nextVisitorStart, operationsManager, type DeskCategory, type DeskCustomer,
  type DeskCustomerFields, type DeskPlan, type DeskTrainer, type OperationsCommand, type OperationsDesk,
  type OperationsDeskId,
} from '../../lib/operationsDesk';
import { useRagnosStore } from '../../stores/useRagnosStore';
import type { KnetCardBrand, Receipt } from '../../types/ragnos';
import { ReceiptPreviewModal } from '../billing/ReceiptPreviewModal';
import { KnetCardBrandSelector, PaymentMethodSelector, usePermittedPaymentMethods } from '../shared/PaymentMethodSelector';
import { PrintPreviewShell, useDynamicPageStyle } from '../shared/PrintSheetPrimitives';
import { ConfirmModal, ModalDialog, StatusText } from '../shared/UiPrimitives';
import { BilingualNameFields } from '../shared/BilingualNameFields';
import { KuwaitPhoneInput } from '../shared/KuwaitInputs';
import { useVisitorConversion } from '../../stores/visitorConversion';
import type { OperationsController } from './useOperationsDesk';

type Label = (en: string, ar: string) => string;
type Editor = { kind: 'customer'; record?: DeskCustomer } | { kind: 'plan'; record?: DeskPlan } | { kind: 'trainer'; record?: DeskTrainer };
type LegacyCustomer = { id: string; fields: DeskCustomerFields; date: string; detail: string; receipt?: Receipt };

function Field({ title, children }: { title: string; children: ReactElement<{ id?: string }> }) {
  const id = useId();
  return <div className="space-y-1">
    <label htmlFor={id} className="block text-xs font-medium">{title}</label>
    {cloneElement(children, { id })}
  </div>;
}

function Table({ header, rows, empty }: {
  header: string[]; rows: { id: string; cells: ReactNode[] }[]; empty: string;
}) {
  return <div className="overflow-x-auto rounded-xl border border-desk-line bg-desk-panel">
    <table className="desk-table min-w-full text-sm">
      <thead className="desk-table-head"><tr>{header.map((col) => <th key={col} scope="col" className="whitespace-nowrap p-3 text-start">{col}</th>)}</tr></thead>
      <tbody className="divide-y divide-desk-line">
        {!rows.length && <tr><td colSpan={header.length} className="p-4 text-sm text-desk-muted">{empty}</td></tr>}
        {rows.map(({ id, cells }) => <tr key={id}>{cells.map((cell, index) =>
          <td key={header[index]} className="p-3 align-middle">{cell}</td>)}</tr>)}
      </tbody>
    </table>
  </div>;
}

function EditorDialog({ editor, scope, label, busy, close, save }: {
  editor: Editor; scope: DeskPlan['scope']; label: Label; busy: boolean; close: () => void;
  save: (command: OperationsCommand) => Promise<boolean>;
}) {
  const customer = editor.kind === 'customer' ? editor.record : undefined;
  const plan = editor.kind === 'plan' ? editor.record : undefined;
  const trainer = editor.kind === 'trainer' ? editor.record : undefined;
  const visitor = scope === 'visitor';
  const [category, setCategory] = useState<DeskCategory>(plan?.category ?? (visitor ? 'time_based' : 'gym_adult'));
  const [phone, setPhone] = useState(customer?.phone ?? trainer?.phone ?? '');
  const title = editor.kind === 'customer'
    ? editor.record ? label('Edit profile', 'تعديل الملف') : visitor ? label('Register visitor', 'تسجيل زائر') : label('Register PT non-member', 'تسجيل متدرب غير مشترك')
    : editor.kind === 'plan' ? plan ? label('Edit plan', 'تعديل الخطة') : label('Add plan', 'إضافة خطة')
      : trainer ? label('Edit trainer', 'تعديل المدرب') : label('Add trainer', 'إضافة مدرب');

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const get = (name: string) => String(values.get(name) ?? '');
    const id = editor.record?.id;
    const common = { nameEn: get('nameEn'), nameAr: get('nameAr') };
    let command: OperationsCommand;
    if (editor.kind === 'customer') command = {
      type: 'customer', id, fields: {
        ...common, phone: get('phone'), address: visitor ? get('address') : customer?.address ?? '',
        gender: customer?.gender ?? 'men', dob: get('dob') || undefined,
      },
    };
    else if (editor.kind === 'plan') command = {
      type: 'plan', id, fields: {
        ...common, scope, category, feeKwd: Number(get('price')), duration: Number(get('duration')),
        units: Number(category === 'time_based' ? get('duration') : get('units')), active: values.has('active'),
      },
    };
    else command = { type: 'trainer', id, fields: {
      ...common, phone: get('phone'), active: values.has('active'), categories: values.getAll('activity') as DeskTrainer['categories'],
    } };
    if (await save(command)) close();
  }

  return <ModalDialog open onClose={close} title={title}>
    <form onSubmit={handleSubmit} className="space-y-4">
      <fieldset disabled={busy} className="grid min-w-0 gap-3 sm:grid-cols-2">
        <BilingualNameFields englishLabel={label('Name in English', 'الاسم بالإنجليزية')}
          arabicLabel={label('Name in Arabic', 'الاسم بالعربية')}
          defaultEnglish={customer?.nameEn ?? plan?.nameEn ?? trainer?.nameEn}
          defaultArabic={customer?.nameAr ?? plan?.nameAr ?? trainer?.nameAr} arabicRequired={editor.kind !== 'customer'} />
        {editor.kind !== 'plan' && <div className="space-y-1">
          <label htmlFor="operations-phone" className="block text-xs font-medium">{label('Phone', 'الهاتف')} {editor.kind === 'customer' && <span className="text-red-500">*</span>}</label>
          <KuwaitPhoneInput id="operations-phone" name="phone" required={editor.kind === 'customer'} value={phone} onChange={setPhone} />
        </div>}
        {editor.kind === 'customer' && <>
          <Field title={label('Date of birth', 'تاريخ الميلاد')}><input type="date" name="dob" max={getKuwaitTodayIso()} defaultValue={customer?.dob} className="desk-field w-full" /></Field>
          {visitor && <Field title={label('Address', 'العنوان')}><input name="address" maxLength={240} defaultValue={customer?.address} className="desk-field w-full" /></Field>}
        </>}
        {editor.kind === 'plan' && <>
          <Field title={label('Plan type', 'نوع الخطة')}><select name="category" value={category} disabled={Boolean(plan)}
            onChange={(event) => setCategory(event.target.value as DeskCategory)} className="desk-field w-full">
            {(visitor ? ['time_based', 'visit_count'] as const : ['gym_adult', 'swimming_private', 'swimming_group'] as const)
              .map((type) => <option key={type} value={type}>{label(...deskCategoryLabels[type])}</option>)}
          </select></Field>
          <Field title={label('Price (KWD)', 'السعر (د.ك)')}><input type="number" name="price" required min="0.001" step="0.001" max="10000" defaultValue={plan?.feeKwd} className="desk-field w-full" /></Field>
          <Field title={visitor ? label('Validity days', 'مدة الصلاحية بالأيام') : label('Minutes per session', 'مدة الحصة بالدقائق')}>
            <input type="number" name="duration" required min="1" max="365" defaultValue={plan?.duration ?? (visitor ? 1 : 45)} className="desk-field w-full" />
          </Field>
          {category !== 'time_based' && <Field title={visitor ? label('Number of visits', 'عدد الزيارات') : label('Number of sessions', 'عدد الحصص')}>
            <input type="number" name="units" required min="1" max="365" defaultValue={plan?.units ?? 1} className="desk-field w-full" />
          </Field>}
        </>}
        {editor.kind === 'trainer' && <fieldset className="space-y-2 sm:col-span-2">
          <legend className="text-xs font-medium">{label('Activities', 'الأنشطة')}</legend>
          {(['gym_adult', 'swimming_private', 'swimming_group'] as const).map((entry) => <label key={entry} className="me-4 inline-flex gap-2 text-sm">
            <input type="checkbox" name="activity" value={entry} defaultChecked={trainer?.categories.includes(entry)} />
            {label(...deskCategoryLabels[entry])}
          </label>)}
        </fieldset>}
        {editor.kind !== 'customer' && <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="active" defaultChecked={plan?.active ?? trainer?.active ?? true} />{label('Active', 'نشط')}
        </label>}
      </fieldset>
      <div className="flex justify-end gap-2 border-t border-desk-line pt-3">
        <button type="button" className="desk-control" disabled={busy} onClick={close}>{label('Cancel', 'إلغاء')}</button>
        <button type="submit" className="desk-primary" disabled={busy}>{label('Save', 'حفظ')}</button>
      </div>
    </form>
  </ModalDialog>;
}

function Checkout({ customer, deskKey, state, label, busy, close, save, initialPlan }: {
  customer: DeskCustomer; deskKey: OperationsDeskId; state: OperationsDesk; label: Label; busy: boolean;
  close: () => void; save: (command: OperationsCommand) => Promise<boolean>; initialPlan?: DeskPlan;
}) {
  const language = useRagnosStore((state) => state.language);
  const settings = useRagnosStore((state) => state.settings);
  const { defaultMethod, hasPermittedMethod } = usePermittedPaymentMethods();
  const visitor = deskKey === 'visitors';
  const today = getKuwaitTodayIso();
  const minimum = visitor ? nextVisitorStart(state, customer.id, today) : today;
  const [category, setCategory] = useState<DeskCategory>(initialPlan?.category ?? (visitor ? 'time_based' : 'gym_adult'));
  const [planId, setPlanId] = useState(initialPlan?.active ? initialPlan.id : '');
  const [trainerId, setTrainerId] = useState('');
  const [startDate, setStartDate] = useState(minimum);
  const [method, setMethod] = useState(defaultMethod);
  const [split, setSplit] = useState(false);
  const [amounts, setAmounts] = useState(getDefaultPaymentBreakdown(defaultMethod?.channelBucket ?? 'knet', 0));
  const [brand, setBrand] = useState<KnetCardBrand>();
  const [requestId] = useState(() => crypto.randomUUID());
  const choices = state.plans.filter((plan) => plan.active && plan.scope === (visitor ? 'visitor' : 'non_member') && plan.category === category);
  const plan = choices.find((entry) => entry.id === planId);
  const coaches = state.trainers.filter((entry) => entry.active && entry.categories.some((activity) => activity === category));
  const breakdown = split ? amounts : getDefaultPaymentBreakdown(method?.channelBucket ?? 'knet', plan?.feeKwd ?? 0);
  const valid = plan && validatePaymentBreakdown(plan.feeKwd, breakdown).valid;
  const ready = valid && hasPermittedMethod && (visitor || Boolean(trainerId && customer.dob)) && (!breakdown.knetKwd || Boolean(brand));

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!plan || !ready || busy) return;
    if (await save({ type: 'charge', fields: {
      requestId, customerId: customer.id, planId, trainerId: trainerId || undefined, startDate,
      expectedFee: plan.feeKwd, expectedUnits: plan.units, expectedDuration: plan.duration,
      methodId: split ? undefined : method?.id, knetCardBrand: breakdown.knetKwd ? brand : undefined,
      breakdown, format: settings.defaultReceiptFormat,
    } })) close();
  }

  return <ModalDialog open onClose={close} title={visitor ? label('Buy or renew visitor pass', 'شراء أو تجديد تذكرة') : label('Sell PT package', 'بيع باقة تدريب')} maxWidth="max-w-2xl">
    <form className="space-y-4" onSubmit={submit}>
      <p className="text-sm font-medium"><bdi>{label(customer.nameEn, customer.nameAr || customer.nameEn)}</bdi> · <bdi>{customer.id}</bdi></p>
      <fieldset disabled={busy} className="grid min-w-0 gap-3 sm:grid-cols-2">
        <Field title={label('Plan type', 'نوع الخطة')}>
          <select value={category} className="desk-field w-full" onChange={(event) => {
            setCategory(event.target.value as DeskCategory); setPlanId(''); setTrainerId(''); setSplit(false); setBrand(undefined);
          }}>{(visitor ? ['time_based', 'visit_count'] as const : ['gym_adult', 'swimming_private', 'swimming_group'] as const).map((entry) =>
            <option key={entry} value={entry}>{label(...deskCategoryLabels[entry])}</option>)}</select>
        </Field>
        <Field title={label('Plan', 'الخطة')}><select required value={planId} className="desk-field w-full" onChange={(event) => {
          setPlanId(event.target.value); setSplit(false); setBrand(undefined);
        }}>
          <option value="">{label('Choose a plan', 'اختر خطة')}</option>
          {choices.map((entry) => <option key={entry.id} value={entry.id}>{label(entry.nameEn, entry.nameAr)} · {formatKwd(entry.feeKwd, language)}</option>)}
        </select></Field>
        {!visitor && <Field title={label('Trainer', 'المدرب')}><select required value={trainerId} onChange={(event) => setTrainerId(event.target.value)} className="desk-field w-full">
          <option value="">{label('Choose a trainer', 'اختر مدرباً')}</option>
          {coaches.map((entry) => <option key={entry.id} value={entry.id}>{label(entry.nameEn, entry.nameAr)}</option>)}
        </select></Field>}
        <Field title={label('Start date', 'تاريخ البدء')}><input type="date" required min={minimum} value={startDate} className="desk-field w-full" onChange={(event) => setStartDate(event.target.value)} /></Field>
      </fieldset>
      {!choices.length && <p className="text-xs text-desk-muted">{label('No active plans in this category.', 'لا توجد خطط نشطة في هذه الفئة.')}</p>}
      {!visitor && !customer.dob && <p className="text-xs text-desk-muted">
        {label('Add the client’s date of birth in their profile before selling a PT package.', 'أضف تاريخ الميلاد في الملف قبل بيع الباقة.')}
      </p>}
      {!visitor && !coaches.length && <p className="text-xs text-desk-muted">{label('Add an active trainer in this activity.', 'أضف مدرباً نشطاً لهذا النشاط.')}</p>}
      {plan && <fieldset disabled={busy} className="min-w-0 space-y-3 rounded-xl border border-desk-line bg-desk-nav p-3">
        <PaymentMethodSelector amountKwd={plan.feeKwd} selectedMethodId={method?.id ?? ''} onSelectMethod={(next) => {
          setMethod(next); setSplit(false); if (next.channelBucket !== 'knet') setBrand(undefined);
        }} allowSplit isSplit={split} onToggleSplit={setSplit} splitBreakdown={breakdown} onChangeSplitBreakdown={setAmounts} />
        {breakdown.knetKwd > 0 && <KnetCardBrandSelector name="operations-knet-card" value={brand} onChange={setBrand} />}
        {!valid && <p className="text-xs text-red-600">{label('Payment amounts must match the plan price.', 'يجب أن يتطابق الدفع مع سعر الخطة.')}</p>}
        <p className="flex justify-between text-sm font-medium">{label('Total payable', 'المبلغ المستحق')} <bdi>{formatKwd(plan.feeKwd, language)}</bdi></p>
      </fieldset>}
      <div className="flex justify-end gap-2 border-t border-desk-line pt-3">
        <button type="button" className="desk-control" disabled={busy} onClick={close}>{label('Cancel', 'إلغاء')}</button>
        <button type="submit" className="desk-primary" disabled={busy || !ready}>{label('Issue receipt', 'إصدار إيصال')}</button>
      </div>
    </form>
  </ModalDialog>;
}

export function OperationsDeskPanel({ deskKey, controller, memberPlans = false }: {
  deskKey: OperationsDeskId; controller: OperationsController; memberPlans?: boolean;
}) {
  const { language, auth, dailyVisitors, personalTraining, receipts: oldReceipts, setActiveSection } = useRagnosStore();
  const { state, loading, error, busy, refresh } = controller;
  const label: Label = (en, ar) => language === 'ar' ? ar : en;
  const visitor = deskKey === 'visitors';
  const scope: DeskPlan['scope'] = memberPlans ? 'member' : visitor ? 'visitor' : 'non_member';
  const manager = operationsManager(auth.role);
  const staff = auth.role !== 'trainer';
  const canViewCustomers = staff || !visitor;
  const [tab, setTab] = useState<'customers' | 'plans' | 'trainers' | 'receipts' | 'archive'>(canViewCustomers ? 'customers' : 'plans');
  const [search, setSearch] = useState('');
  const [editor, setEditor] = useState<Editor>();
  const [profileId, setProfileId] = useState('');
  const [profileTab, setProfileTab] = useState<'profile' | 'history' | 'payments'>('profile');
  const [checkout, setCheckout] = useState<{ customerId: string; plan?: DeskPlan }>();
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [printProfile, setPrintProfile] = useState<DeskCustomer>();
  const [confirm, setConfirm] = useState<{ command: OperationsCommand; title: string; description: string }>();
  useDynamicPageStyle(Boolean(printProfile), 'a4-portrait');
  const today = getKuwaitTodayIso();
  const query = normalizeDisplayDigits(search.trim()).toLowerCase();
  const matching = (...values: string[]) => values.some((entry) => normalizeDisplayDigits(entry).toLowerCase().includes(query));
  const money = (value: number) => formatKwd(value, language);
  const profile = state?.customers.find((entry) => entry.id === profileId);
  const customer = state?.customers.find((entry) => entry.id === checkout?.customerId);
  const beginConversion = (entry: DeskCustomer) => {
    useVisitorConversion.getState().setPending({
      id: entry.id, nameEn: entry.nameEn, nameAr: entry.nameAr, phone: entry.phone, dob: entry.dob, address: entry.address,
      link: async (member) => {
        await controller.save({ type: 'convert', id: entry.id, memberId: member.id, memberCode: member.memberCode });
      },
    });
    setActiveSection('members');
  };
  const openProfile = (id: string) => { setProfileId(id); setProfileTab('profile'); };
  const profileTitle = visitor ? label('Visitor profile', 'ملف الزائر') : label('Non-member PT profile', 'ملف متدرب غير مشترك');
  const noResults = label('No matching records.', 'لا توجد سجلات مطابقة.');
  const status = {
    active: label('Active', 'نشط'), upcoming: label('Upcoming', 'قادم'), expired: label('Expired', 'منتهٍ'),
    completed: label('Used', 'مستخدم'), cancelled: label('Voided', 'ملغى'),
  };

  const archives: LegacyCustomer[] = visitor ? dailyVisitors.map((entry) => ({
    id: entry.id, date: entry.visitDate, detail: label(entry.purposeEn, entry.purposeAr),
    fields: { nameEn: entry.fullNameEn, nameAr: entry.fullNameAr, phone: entry.phone, address: '', gender: entry.gender },
    receipt: oldReceipts.find((receipt) => receipt.id === entry.receiptId || receipt.visitorId === entry.id),
  })) : personalTraining.filter((entry) => entry.clientType === 'non_member').map((entry) => ({
    id: entry.id, date: entry.startDate, detail: label(entry.packageNameEn, entry.packageNameAr),
    fields: { nameEn: entry.walkInNameEn ?? '', nameAr: entry.walkInNameAr ?? '', phone: entry.walkInPhone ?? '',
      dob: entry.walkInDob, gender: 'men', address: '' },
    receipt: oldReceipts.find((receipt) => receipt.id === entry.receiptId),
  }));

  async function save(command: OperationsCommand, legacy?: DeskCustomerFields) {
    try {
      const result = await controller.save(command, legacy);
      if (result.receiptId) setReceipt(result.state.receipts.find((entry) => entry.id === result.receiptId) ?? null);
      if (result.customerId) {
        openProfile(result.customerId);
        if (command.type === 'customer' && !command.id) setCheckout({ customerId: result.customerId });
      }
      toast.success(label('Saved', 'تم الحفظ'));
      return true;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : label('Unable to save', 'تعذر الحفظ'));
      return false;
    }
  }

  function profileDetails(entry: DeskCustomer) {
    return <dl className="divide-y divide-desk-line rounded-xl border border-desk-line">
      {([
        [label('ID', 'الرقم'), entry.id], [label('Name', 'الاسم'), label(entry.nameEn, entry.nameAr || entry.nameEn)],
        [label('Phone', 'الهاتف'), entry.phone],
        ...(visitor ? [[label('Address', 'العنوان'), entry.address || '—'] as const] : []),
        [label('Date of birth', 'تاريخ الميلاد'), entry.dob || '—'],
        [label('Registered', 'تاريخ التسجيل'), getKuwaitDateFromTimestamp(entry.createdAt)],
      ] as const).map(([name, value]) => <div key={name} className="grid gap-1 px-4 py-3 sm:grid-cols-[1fr_2fr]">
        <dt className="text-sm text-desk-muted">{name}</dt><dd className="text-sm font-medium"><bdi>{value}</bdi></dd>
      </div>)}
    </dl>;
  }

  function receiptTable(entries: Receipt[]) {
    return <Table header={[label('Receipt', 'الإيصال'), label('Customer', 'العميل'), label('Date', 'التاريخ'), label('Payment', 'الدفع'), label('Status', 'الحالة'), label('Actions', 'الإجراءات')]} empty={noResults}
      rows={entries.map((entry) => ({ id: entry.id, cells: [
        <bdi className="font-mono">{entry.receiptNumber}</bdi>, <bdi>{entry.memberCode} · {label(entry.memberNameEn, entry.memberNameAr)}</bdi>,
        <bdi dir="ltr">{getKuwaitDateFromTimestamp(entry.createdAt)}</bdi>, formatPaymentBreakdownText(entry, language),
        <StatusText status={entry.status === 'PAID' ? 'success' : 'danger'} label={entry.status === 'PAID' ? label('Paid', 'مدفوع') : status.cancelled} />,
        <button type="button" className="desk-control" onClick={() => setReceipt(entry)}>{label('View / print', 'عرض / طباعة')}</button>,
      ] }))} />;
  }

  if (!state) return <div className="desk-panel space-y-3 p-4 text-sm">
    <p>{loading ? label('Loading records…', 'جارٍ تحميل السجلات…') : error}</p>
    {!loading && <button type="button" className="desk-control" onClick={refresh}>{label('Retry', 'إعادة المحاولة')}</button>}
  </div>;

  const display = memberPlans ? 'plans' : tab;
  const paid = state.receipts.filter((entry) => entry.status === 'PAID');
  const knet = summarizeKnetCards(paid);
  const title = visitor ? label('Daily visitors', 'الزوار اليوميون') : label('PT non-members', 'تدريب غير المشتركين');

  return <div className="space-y-4" data-testid={visitor ? 'daily-visitors-module' : 'pt-non-members'}>
    {!memberPlans && <>
      {visitor && <div className="desk-module-header">
        <h1 className="desk-heading">{title}</h1>
        {staff && <button type="button" className="desk-primary" onClick={() => setEditor({ kind: 'customer' })}>{label('Register visitor', 'تسجيل زائر')}</button>}
      </div>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <nav className="flex flex-wrap gap-2" aria-label={label('Desk sections', 'أقسام المكتب')}>
          {([
            ...(canViewCustomers ? [['customers', visitor ? label('Visitors', 'الزوار') : label('Clients', 'العملاء')]] : []),
            ['plans', label('Plans', 'الخطط')],
            ...(!visitor ? [['trainers', label('Trainers', 'المدربون')]] : []),
            ...(staff ? [['receipts', label('Receipts', 'الإيصالات')], ['archive', label('Previous records', 'السجلات السابقة')]] : []),
          ] as [typeof tab, string][]).map(([key, name]) => <button key={key} type="button" className={tab === key ? 'desk-primary' : 'desk-control'}
            aria-pressed={tab === key} onClick={() => { setTab(key); setSearch(''); }}>{name}</button>)}
        </nav>
        {!visitor && staff && <button type="button" className="desk-primary" onClick={() => setEditor({ kind: 'customer' })}>{label('Register PT non-member', 'تسجيل متدرب غير مشترك')}</button>}
      </div>
    </>}

    {(display === 'customers' || display === 'archive' || display === 'receipts') && <input className="desk-field w-full sm:max-w-sm" type="search"
      aria-label={label('Search', 'بحث')} placeholder={label('Name, phone, or ID', 'الاسم أو الهاتف أو الرقم')} value={search} onChange={(event) => setSearch(event.target.value)} />}

    {display === 'customers' && canViewCustomers && <Table header={[label('ID', 'الرقم'), label('Name', 'الاسم'), label('Phone', 'الهاتف'), label('Active plans', 'الخطط الحالية'), label('Actions', 'الإجراءات')]}
      empty={noResults} rows={state.customers.filter((entry) => matching(entry.nameEn, entry.nameAr, entry.phone, entry.id)).map((entry) => ({
        id: entry.id, cells: [<bdi className="font-mono text-desk-accent">{entry.id}</bdi>, <bdi>{label(entry.nameEn, entry.nameAr || entry.nameEn)}</bdi>,
          <bdi dir="ltr">{entry.phone}</bdi>, state.packages.filter((record) => record.customerId === entry.id && deskPackageStatus(record, today) === 'active').length,
          <div className="flex flex-wrap gap-2">
            <button type="button" className="desk-control" aria-label={`${label('Profile', 'الملف')} ${label(entry.nameEn, entry.nameAr || entry.nameEn)}`}
              onClick={() => openProfile(entry.id)}>{label('Profile', 'الملف')}</button>
            {staff && <button type="button" className="desk-control" onClick={() => setCheckout({ customerId: entry.id })}>{visitor ? label('Buy / renew pass', 'شراء / تجديد') : label('Choose plan', 'اختيار خطة')}</button>}
            {visitor && !entry.convertedMember && <button type="button" className="desk-control"
              onClick={() => beginConversion(entry)}>{label('Convert to member', 'تحويل إلى عضو')}</button>}
          </div>,
        ],
      }))} />}

    {display === 'plans' && <section className="space-y-3">
      {manager && <button type="button" className="desk-primary" onClick={() => setEditor({ kind: 'plan' })}>{label('Add plan', 'إضافة خطة')}</button>}
      <Table header={[label('Plan', 'الخطة'), label('Type', 'النوع'), label('Allowance', 'الاستحقاق'), label('Price', 'السعر'), label('Status', 'الحالة'), ...(manager ? [label('Actions', 'الإجراءات')] : [])]}
        empty={noResults} rows={state.plans.filter((entry) => entry.scope === scope).map((entry) => ({
          id: entry.id, cells: [
            label(entry.nameEn, entry.nameAr), label(...deskCategoryLabels[entry.category]),
            visitor ? entry.category === 'visit_count' ? label(`${entry.units} visits · ${entry.duration} days`, `${entry.units} زيارات · ${entry.duration} يوم`)
              : label(`${entry.duration} days`, `${entry.duration} يوم`)
              : label(`${entry.units} sessions · ${entry.duration} min`, `${entry.units} حصص · ${entry.duration} دقيقة`),
            money(entry.feeKwd), <StatusText status={entry.active ? 'success' : 'neutral'} label={entry.active ? status.active : label('Inactive', 'غير نشط')} />,
            ...(manager ? [<div className="flex flex-wrap gap-2">
              <button type="button" className="desk-control" onClick={() => setEditor({ kind: 'plan', record: entry })}>{label('Edit', 'تعديل')}</button>
              <button type="button" className="desk-control" disabled={busy} onClick={() => void save({ type: 'plan', id: entry.id, fields: { ...entry, active: !entry.active } })}>
                {entry.active ? label('Deactivate', 'إيقاف') : label('Activate', 'تفعيل')}
              </button>
              <button type="button" className="desk-control text-red-600" onClick={() => setConfirm({
                command: { type: 'delete', entity: 'plan', id: entry.id }, title: label('Delete this plan?', 'حذف هذه الخطة؟'),
                description: label('Plans with sales history can be deactivated.', 'يمكن إيقاف الخطط التي لها سجل مبيعات.'),
              })}>{label('Delete', 'حذف')}</button>
            </div>] : []),
          ],
        }))} />
    </section>}

    {display === 'trainers' && <section className="space-y-3">
      {manager && <button type="button" className="desk-primary" onClick={() => setEditor({ kind: 'trainer' })}>{label('Add trainer', 'إضافة مدرب')}</button>}
      <Table header={[label('Trainer ID', 'رقم المدرب'), label('Trainer', 'المدرب'), label('Activities', 'الأنشطة'), label('Status', 'الحالة'), ...(manager ? [label('Actions', 'الإجراءات')] : [])]} empty={noResults}
        rows={state.trainers.map((trainer) => ({ id: trainer.id, cells: [
          <bdi>{trainer.id}</bdi>, label(trainer.nameEn, trainer.nameAr), trainer.categories.map((entry) => label(...deskCategoryLabels[entry])).join(' · '),
          <StatusText status={trainer.active ? 'success' : 'neutral'} label={trainer.active ? status.active : label('Inactive', 'غير نشط')} />,
          ...(manager ? [<div className="flex flex-wrap gap-2">
            <button type="button" className="desk-control" onClick={() => setEditor({ kind: 'trainer', record: trainer })}>{label('Edit', 'تعديل')}</button>
            <button type="button" className="desk-control" disabled={busy} onClick={() => void save({ type: 'trainer', id: trainer.id, fields: { ...trainer, active: !trainer.active } })}>{trainer.active ? label('Deactivate', 'إيقاف') : label('Activate', 'تفعيل')}</button>
            <button type="button" className="desk-control text-red-600" onClick={() => setConfirm({
              command: { type: 'delete', entity: 'trainer', id: trainer.id }, title: label('Delete trainer?', 'حذف المدرب؟'),
              description: label('Trainers with client history can be deactivated.', 'يمكن إيقاف المدربين الذين لديهم سجل عملاء.'),
            })}>{label('Delete', 'حذف')}</button>
          </div>] : []),
        ] }))} />
    </section>}

    {display === 'archive' && staff && <Table header={[label('Previous customer', 'العميل السابق'), label('Phone', 'الهاتف'), label('Purchase date', 'تاريخ الشراء'), label('Plan', 'الخطة'), label('Actions', 'الإجراءات')]}
      empty={noResults} rows={archives.filter((entry) => matching(entry.fields.nameEn, entry.fields.nameAr, entry.fields.phone, entry.receipt?.memberCode ?? '')).map((entry) => ({
        id: entry.id, cells: [label(entry.fields.nameEn, entry.fields.nameAr), <bdi dir="ltr">{entry.fields.phone}</bdi>, <bdi dir="ltr">{entry.date}</bdi>, entry.detail,
          <div className="flex flex-wrap gap-2">
            <button type="button" className="desk-control" disabled={busy} onClick={() => void save({ type: 'recover', id: entry.id }, entry.fields)}>{label('Reuse profile', 'استخدام الملف')}</button>
            {entry.receipt && <button type="button" className="desk-control" onClick={() => setReceipt(entry.receipt!)}>{label('Previous receipt', 'الإيصال السابق')}</button>}
          </div>,
        ],
      }))} />}

    {display === 'receipts' && staff && <section className="space-y-3">
      <dl className="grid gap-3 sm:grid-cols-3">
        {([
          [label('Collections', 'التحصيل'), paid.reduce((sum, entry) => sum + entry.paidAmountKwd, 0)],
          [formatKnetCardLabel('mastercard', language), knet.mastercard],
          [formatKnetCardLabel('visa', language), knet.visa],
        ] as const).map(([name, amount]) => <div key={name} className="desk-panel p-3"><dt className="text-xs text-desk-muted">{name}</dt><dd className="font-mono text-lg">{money(amount)}</dd></div>)}
      </dl>
      {receiptTable(state.receipts.filter((entry) => matching(entry.receiptNumber, entry.memberNameEn, entry.memberNameAr, entry.memberCode)))}
    </section>}

    {profile && <ModalDialog open onClose={() => setProfileId('')} title={profileTitle} maxWidth="max-w-4xl">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold"><bdi>{label(profile.nameEn, profile.nameAr || profile.nameEn)}</bdi> · <bdi>{profile.id}</bdi></h2>
          {staff && <button type="button" className="desk-primary" onClick={() => setCheckout({ customerId: profile.id })}>{visitor ? label('Buy / renew pass', 'شراء / تجديد') : label('Choose plan', 'اختيار خطة')}</button>}
        </div>
        <nav aria-label={label('Profile sections', 'أقسام الملف')} className="flex flex-wrap gap-2">
          {([['profile', label('Profile', 'الملف')], ['history', label('Plan history', 'سجل الخطط')], ['payments', label('Payments', 'المدفوعات')]] as const)
            .filter(([key]) => staff || key !== 'payments').map(([name, text]) => <button type="button" className={profileTab === name ? 'desk-primary' : 'desk-control'} key={name}
              aria-pressed={profileTab === name} onClick={() => setProfileTab(name)}>{text}</button>)}
        </nav>
        {profileTab === 'profile' && <>
          {profileDetails(profile)}
          {visitor && (profile.convertedMember ? <p className="text-sm text-desk-muted">
            {label('Gym membership ID', 'رقم العضوية')} <bdi>{profile.convertedMember.code}</bdi>
          </p> : staff && <button type="button" className="desk-control" onClick={() => beginConversion(profile)}>
            {label('Convert to member', 'تحويل إلى عضو')}
          </button>)}
          <div className="flex flex-wrap gap-2">
            {staff && <button type="button" className="desk-control" onClick={() => setEditor({ kind: 'customer', record: profile })}>{label('Edit profile', 'تعديل الملف')}</button>}
            <button type="button" className="desk-control" onClick={() => setPrintProfile(profile)}><Printer size={15} />{label('Print profile', 'طباعة الملف')}</button>
          </div>
        </>}
        {profileTab === 'history' && <div className="space-y-3">
          {!state.packages.some((entry) => entry.customerId === profile.id) && <p className="text-sm text-desk-muted">{noResults}</p>}
          {state.packages.filter((entry) => entry.customerId === profile.id).map((entry) => {
            const current = deskPackageStatus(entry, today);
            const open = visitor && entry.visits.some((visit) => !visit.endedAt);
            return <article key={entry.id} className="space-y-3 rounded-xl border border-desk-line p-3">
              <div className="flex flex-wrap justify-between gap-2">
                <div><h3 className="font-medium">{label(entry.plan.nameEn, entry.plan.nameAr)}</h3>
                  <p className="text-xs text-desk-muted"><bdi dir="ltr">{entry.startDate}{entry.endDate ? ` → ${entry.endDate}` : ''}</bdi>
                    {entry.trainer ? ` · ${label(entry.trainer.nameEn, entry.trainer.nameAr)}` : ''}</p></div>
                <StatusText status={current === 'active' ? 'success' : 'neutral'} label={status[current]} />
              </div>
              <p className="text-sm">{entry.plan.category === 'time_based' ? label(`${entry.visits.length} visits logged`, `${entry.visits.length} زيارات`)
                : label(`${entry.visits.length} of ${entry.plan.units} used`, `تم استخدام ${entry.visits.length} من ${entry.plan.units}`)}</p>
              {entry.visits.length > 0 && <details className="text-sm"><summary className="cursor-pointer">{visitor ? label('Visit history', 'سجل الزيارات') : label('Session history', 'سجل الحصص')}</summary>
                <ul className="mt-2 space-y-1">{entry.visits.map((visit) => <li key={visit.id}>
                  <bdi dir="ltr">{getKuwaitDateFromTimestamp(visit.at)} · {getKuwaitTimeFromTimestamp(visit.at)}{visit.endedAt ? ` → ${getKuwaitTimeFromTimestamp(visit.endedAt)}` : ''}</bdi> · {visit.by}
                </li>)}</ul>
              </details>}
              <div className="flex flex-wrap gap-2">
                {open ? <button type="button" className="desk-control" disabled={busy} onClick={() => void save({ type: 'checkout', id: entry.id })}>{label('Check out', 'تسجيل خروج')}</button>
                  : current === 'active' && <button type="button" className="desk-control" disabled={busy} onClick={() => void save({ type: 'entry', id: entry.id, requestId: crypto.randomUUID() })}>
                    {visitor ? label('Check in', 'تسجيل دخول') : label('Log session', 'تسجيل حصة')}
                  </button>}
                {staff && <button type="button" className="desk-control" onClick={() => setCheckout({
                  customerId: profile.id, plan: state.plans.find((item) => item.id === entry.plan.id && item.active),
                })}>{label('Renew', 'تجديد')}</button>}
                {manager && !entry.visits.length && !entry.cancelledAt && <button type="button" className="desk-control text-red-600" onClick={() => setConfirm({
                  command: { type: 'void', id: entry.id }, title: label('Void unused package?', 'إلغاء الباقة غير المستخدمة؟'),
                  description: label('The receipt stays in the audit history and the package cannot be used.', 'يبقى الإيصال في السجل ولن تكون الباقة صالحة للاستخدام.'),
                })}>{label('Void', 'إلغاء')}</button>}
              </div>
            </article>;
          })}
        </div>}
        {profileTab === 'payments' && receiptTable(state.receipts.filter((entry) => entry.memberId === profile.id))}
      </div>
    </ModalDialog>}

    {editor && <EditorDialog key={`${editor.kind}-${editor.record?.id ?? 'new'}`} editor={editor} scope={scope} label={label} busy={busy} save={save} close={() => setEditor(undefined)} />}
    {checkout && customer && <Checkout key={customer.id} customer={customer} initialPlan={checkout.plan} deskKey={deskKey} state={state} label={label}
      busy={busy} save={save} close={() => setCheckout(undefined)} />}
    <ConfirmModal open={Boolean(confirm)} onClose={() => setConfirm(undefined)} title={confirm?.title ?? ''} description={confirm?.description ?? ''}
      confirmLabel={label('Confirm', 'تأكيد')} cancelLabel={label('Cancel', 'إلغاء')} tone="danger" onConfirm={() => { if (confirm) void save(confirm.command); }} />
    {printProfile && <PrintPreviewShell title={profileTitle} language={language} printLabel={label('Print', 'طباعة')}
      downloadLabel={label('Download PDF', 'تنزيل PDF')} onClose={() => setPrintProfile(undefined)}>
      <div className="print-area p-6">{profileDetails(printProfile)}</div>
    </PrintPreviewShell>}
    <ReceiptPreviewModal receipt={receipt} language={language} onClose={() => setReceipt(null)} />
  </div>;
}
