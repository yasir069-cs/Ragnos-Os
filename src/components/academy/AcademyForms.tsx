import { Children, cloneElement, isValidElement, useId, useState, type FormEvent, type ReactNode } from 'react';
import {
  academyCategories, academyCategoryLabels, isAcademyAgeEligible, quoteAcademyPurchase,
  type AcademyCategory, type AcademyCoach, type AcademyCommand, type AcademyDeskState,
  type AcademyKid, type AcademyPlan, type AcademySlot,
} from '../../lib/academyDesk';
import {
  calculateReceiptTotals, formatKwd, getDefaultPaymentBreakdown, getKuwaitDateFromTimestamp,
  shiftIsoDate, validateManualDiscount, validatePaymentBreakdown,
} from '../../lib/gymCalculations';
import { useRagnosStore } from '../../stores/useRagnosStore';
import type { KnetCardBrand } from '../../types/ragnos';
import { KnetCardBrandSelector, PaymentMethodSelector, usePermittedPaymentMethods } from '../shared/PaymentMethodSelector';
import { BilingualNameFields } from '../shared/BilingualNameFields';
import { CivilIdInput, KuwaitPhoneInput } from '../shared/KuwaitInputs';
import { ModalDialog } from '../shared/UiPrimitives';

export type AcademyEditor =
  | { kind: 'kid'; record?: AcademyKid }
  | { kind: 'plan'; record?: AcademyPlan }
  | { kind: 'coach'; record?: AcademyCoach }
  | { kind: 'slot'; record?: AcademySlot };

export type AcademyLabel = (english: string, arabic: string) => string;
export type AcademySubmit = (command: AcademyCommand) => Promise<boolean>;

export const academyWeekdays = [
  ['Sunday', 'الأحد'], ['Monday', 'الإثنين'], ['Tuesday', 'الثلاثاء'], ['Wednesday', 'الأربعاء'],
  ['Thursday', 'الخميس'], ['Friday', 'الجمعة'], ['Saturday', 'السبت'],
] as const;

function Field({ title, children, wide = false }: { title: string; children: ReactNode; wide?: boolean }) {
  const id = useId();
  return <div className={`space-y-1 text-sm ${wide ? 'sm:col-span-2' : ''}`}>
    <label htmlFor={id} className="block text-xs font-medium">{title}</label>
    {Children.map(children, (child) =>
      isValidElement<{ id?: string }>(child) && (child.type === 'input' || child.type === 'select' || child.type === 'textarea')
        ? cloneElement(child, { id })
        : child)}
  </div>;
}

function Actions({ busy, label, close, title }: { busy: boolean; label: AcademyLabel; close: () => void; title?: string }) {
  return <div className="flex justify-end gap-2 border-t border-desk-line pt-3">
    <button type="button" className="desk-control" onClick={close} disabled={busy}>{label('Cancel', 'إلغاء')}</button>
    <button type="submit" className="desk-primary" disabled={busy}>{title ?? label('Save', 'حفظ')}</button>
  </div>;
}

export function AcademyEditorDialog({ editor, data, label, busy, submit, close }: {
  editor: AcademyEditor; data: AcademyDeskState; label: AcademyLabel;
  busy: boolean; submit: AcademySubmit; close: () => void;
}) {
  const today = getKuwaitDateFromTimestamp(new Date().toISOString());
  const [category, setCategory] = useState<AcademyCategory>(
    editor.kind === 'plan' ? editor.record?.category ?? 'fitness_sessions' : 'fitness_sessions'
  );
  const [phone, setPhone] = useState(editor.kind === 'kid' ? editor.record?.guardianPhone ?? '' : editor.kind === 'coach' ? editor.record?.phone ?? '' : '');
  const [civilId, setCivilId] = useState(editor.kind === 'kid' ? editor.record?.civilId ?? '' : '');
  const [coachId, setCoachId] = useState(editor.kind === 'slot' ? editor.record?.coachId ?? data.coaches[0]?.id ?? '' : '');
  const timetableCoach = data.coaches.find((coach) => coach.id === coachId);
  const titles = {
    kid: editor.record ? label('Edit child profile', 'تعديل ملف الطفل') : label('Child admission', 'تسجيل طفل'),
    plan: editor.record ? label('Edit Academy plan', 'تعديل خطة الأكاديمية') : label('Add Academy plan', 'إضافة خطة للأكاديمية'),
    coach: editor.record ? label('Edit coach or trainer', 'تعديل المدرب') : label('Add coach or trainer', 'إضافة مدرب'),
    slot: editor.record ? label('Edit timetable slot', 'تعديل الموعد') : label('Add timetable slot', 'إضافة موعد'),
  };

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const value = (name: string) => String(values.get(name) ?? '');
    const id = editor.record?.id;
    let command: AcademyCommand;
    switch (editor.kind) {
      case 'kid':
        command = { type: 'kid', id, kid: {
          name: value('name'), nameAr: value('nameAr'), civilId: value('civilId'), dob: value('dob'), address: value('address'), guardianName: value('guardianName'),
          guardianPhone: value('guardianPhone'), gender: editor.record?.gender ?? 'men',
        } };
        break;
      case 'plan':
        command = { type: 'plan', id, plan: {
          nameEn: value('nameEn'), nameAr: value('nameAr'), category, feeKwd: Number(value('fee')),
          classes: Number(value('classes')), durationMinutes: Number(value('duration')),
          minAge: Number(value('minAge')), maxAge: Number(value('maxAge')), active: values.has('active'),
          daysPerWeek: category === 'swim_group' ? Number(value('daysPerWeek')) : undefined,
        } };
        break;
      case 'coach':
        command = { type: 'coach', id, coach: {
          nameEn: value('nameEn'), nameAr: value('nameAr'), phone: value('phone'),
          role: value('role') as AcademyCoach['role'], categories: values.getAll('category') as AcademyCategory[],
          active: values.has('active'),
        } };
        break;
      case 'slot':
        command = { type: 'slot', id, slot: {
          coachId, category: value('category') as AcademyCategory, weekday: Number(value('weekday')),
          start: value('start'), end: value('end'), capacity: value('capacity') ? Number(value('capacity')) : undefined,
        } };
        break;
    }
    if (await submit(command)) close();
  }

  const kid = editor.kind === 'kid' ? editor.record : undefined;
  const plan = editor.kind === 'plan' ? editor.record : undefined;
  const coach = editor.kind === 'coach' ? editor.record : undefined;
  const slot = editor.kind === 'slot' ? editor.record : undefined;

  return <ModalDialog open onClose={close} title={titles[editor.kind]} maxWidth="max-w-2xl">
    <form className="space-y-4" onSubmit={handleSubmit}>
      <fieldset disabled={busy} className="grid min-w-0 gap-3 sm:grid-cols-2">
        {editor.kind === 'kid' && <>
          <BilingualNameFields englishLabel={label('Child name', 'اسم الطفل بالإنجليزية')}
            arabicLabel={label('Child name in Arabic', 'اسم الطفل بالعربية')} englishName="name" arabicName="nameAr"
            defaultEnglish={kid?.name} defaultArabic={kid?.nameAr} arabicRequired />
          <Field title={label('Date of birth', 'تاريخ الميلاد')}><input name="dob" type="date" required max={today} className="desk-field w-full" defaultValue={kid?.dob} /></Field>
          <div className="space-y-1">
            <label htmlFor="academy-child-civil" className="block text-xs font-medium">{label('Civil ID', 'الرقم المدني')} <span className="text-red-500">*</span></label>
            <CivilIdInput id="academy-child-civil" name="civilId" value={civilId} onChange={setCivilId} required />
          </div>
          <Field title={label('Guardian name', 'اسم ولي الأمر')}><input name="guardianName" required maxLength={160} className="desk-field w-full" defaultValue={kid?.guardianName} /></Field>
          <div className="space-y-1">
            <label htmlFor="academy-guardian-phone" className="block text-xs font-medium">{label('Guardian phone', 'هاتف ولي الأمر')} <span className="text-red-500">*</span></label>
            <KuwaitPhoneInput id="academy-guardian-phone" name="guardianPhone" value={phone} onChange={setPhone} required />
          </div>
          <Field title={label('Address', 'العنوان')} wide><textarea name="address" required maxLength={240} className="desk-field w-full" defaultValue={kid?.address} /></Field>
        </>}
        {(editor.kind === 'plan' || editor.kind === 'coach') && <>
          <BilingualNameFields englishLabel={label('Name in English', 'الاسم بالإنجليزية')}
            arabicLabel={label('Name in Arabic', 'الاسم بالعربية')} defaultEnglish={plan?.nameEn ?? coach?.nameEn}
            defaultArabic={plan?.nameAr ?? coach?.nameAr} arabicRequired />
        </>}
        {editor.kind === 'plan' && <>
          <Field title={label('Plan category', 'نوع الخطة')}>
            <select name="category" value={category} onChange={(event) => setCategory(event.target.value as AcademyCategory)} className="desk-field w-full">
              {academyCategories.map((entry) => <option key={entry} value={entry}>{label(...academyCategoryLabels[entry])}</option>)}
            </select>
          </Field>
          <Field title={label('Price (KWD)', 'السعر (د.ك)')}><input name="fee" type="number" required min="0.001" max="10000" step="0.001" className="desk-field w-full" defaultValue={plan?.feeKwd} /></Field>
          <Field title={label('Sessions or classes', 'عدد الجلسات أو الحصص')}><input name="classes" type="number" required min="1" max="60" className="desk-field w-full" defaultValue={plan?.classes ?? 1} /></Field>
          <Field title={label('Session minutes', 'مدة الجلسة بالدقائق')}><input name="duration" type="number" required min="15" max="180" className="desk-field w-full" defaultValue={plan?.durationMinutes ?? 45} /></Field>
          {category === 'swim_group' && <Field title={label('Classes per week', 'الحصص في الأسبوع')}><input name="daysPerWeek" type="number" required min="1" max="7" className="desk-field w-full" defaultValue={plan?.daysPerWeek ?? 2} /></Field>}
          <Field title={label('Minimum age', 'الحد الأدنى للعمر')}><input name="minAge" type="number" required min="0" max="17" className="desk-field w-full" defaultValue={plan?.minAge ?? 0} /></Field>
          <Field title={label('Maximum age', 'الحد الأقصى للعمر')}><input name="maxAge" type="number" required min="0" max="17" className="desk-field w-full" defaultValue={plan?.maxAge ?? 17} /></Field>
        </>}
        {editor.kind === 'coach' && <>
          <div className="space-y-1">
            <label htmlFor="academy-coach-phone" className="block text-xs font-medium">{label('Phone', 'الهاتف')}</label>
            <KuwaitPhoneInput id="academy-coach-phone" name="phone" value={phone} onChange={setPhone} />
          </div>
          <Field title={label('Role', 'الدور')}>
            <select name="role" className="desk-field w-full" defaultValue={coach?.role ?? 'coach'}>
              <option value="coach">{label('Coach', 'كابتن')}</option><option value="trainer">{label('Trainer', 'مدرب')}</option>
            </select>
          </Field>
          <fieldset className="sm:col-span-2 space-y-2 text-sm">
            <legend className="font-medium">{label('Activities', 'الأنشطة')}</legend>
            {academyCategories.map((entry) => <label key={entry} className="me-3 inline-flex gap-2">
              <input name="category" type="checkbox" value={entry} defaultChecked={coach?.categories.includes(entry)} />
              {label(...academyCategoryLabels[entry])}
            </label>)}
          </fieldset>
        </>}
        {(editor.kind === 'coach' || editor.kind === 'plan') && <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="active" defaultChecked={plan?.active ?? coach?.active ?? true} />
          {label('Active', 'نشط')}
        </label>}
        {editor.kind === 'slot' && <>
          <Field title={label('Coach or trainer', 'المدرب')}>
            <select name="coachId" required value={coachId} onChange={(event) => setCoachId(event.target.value)} className="desk-field w-full">
              <option value="">{label('Choose a coach', 'اختر المدرب')}</option>
              {data.coaches.map((entry) => <option key={entry.id} value={entry.id}>{label(entry.nameEn, entry.nameAr)}</option>)}
            </select>
          </Field>
          <Field title={label('Activity', 'النشاط')}>
            <select name="category" required key={coachId} defaultValue={slot?.category} className="desk-field w-full">
              {timetableCoach?.categories.map((entry) => <option key={entry} value={entry}>{label(...academyCategoryLabels[entry])}</option>)}
            </select>
          </Field>
          <Field title={label('Day', 'اليوم')}>
            <select name="weekday" className="desk-field w-full" defaultValue={slot?.weekday ?? 1}>
              {academyWeekdays.map(([en, ar], index) => <option key={en} value={index}>{label(en, ar)}</option>)}
            </select>
          </Field>
          <Field title={label('Group capacity (optional)', 'سعة المجموعة (اختياري)')}><input name="capacity" type="number" min="1" max="100" className="desk-field w-full" defaultValue={slot?.capacity} /></Field>
          <Field title={label('Starts at', 'وقت البدء')}><input name="start" type="time" required className="desk-field w-full" defaultValue={slot?.start ?? '18:00'} /></Field>
          <Field title={label('Ends at', 'وقت الانتهاء')}><input name="end" type="time" required className="desk-field w-full" defaultValue={slot?.end ?? '18:45'} /></Field>
        </>}
      </fieldset>
      <Actions busy={busy} label={label} close={close} title={editor.kind === 'kid' && !editor.record ? label('Save and choose plan', 'حفظ واختيار الخطة') : undefined} />
    </form>
  </ModalDialog>;
}

export function AcademyCheckout({ data, kid, initialPlan, now, label, busy, submit, close }: {
  data: AcademyDeskState; kid: AcademyKid; initialPlan?: AcademyPlan; now: string; label: AcademyLabel;
  busy: boolean; submit: AcademySubmit; close: () => void;
}) {
  const language = useRagnosStore((state) => state.language);
  const settings = useRagnosStore((state) => state.settings);
  const { defaultMethod, hasPermittedMethod } = usePermittedPaymentMethods();
  const today = getKuwaitDateFromTimestamp(now);
  const initialKind = initialPlan?.category === 'fitness_monthly' ? 'monthly'
    : initialPlan?.category === 'swim_group' || initialPlan?.category === 'swim_private' ? 'swimming' : 'sessions';
  const [kind, setKind] = useState<'sessions' | 'monthly' | 'swimming'>(initialKind);
  const [swimming, setSwimming] = useState<'swim_group' | 'swim_private'>(initialPlan?.category === 'swim_private' ? 'swim_private' : 'swim_group');
  const category = kind === 'sessions' ? 'fitness_sessions' : kind === 'monthly' ? 'fitness_monthly' : swimming;
  function nextStart(category: AcademyCategory) {
    const lastEnd = data.purchases.reduce((end, entry) =>
      !entry.cancelledAt && entry.kidId === kid.id && entry.plan.category === category && entry.endDate > end
        ? entry.endDate : end, '');
    return lastEnd >= today ? shiftIsoDate(lastEnd, 1) : today;
  }
  const [start, setStart] = useState(() => nextStart(category));
  const [planId, setPlanId] = useState(initialPlan?.active ? initialPlan.id : '');
  const [coachId, setCoachId] = useState('');
  const [slotIds, setSlotIds] = useState<string[]>([]);
  const [selectedMethod, setSelectedMethod] = useState(defaultMethod);
  const [isSplit, setIsSplit] = useState(false);
  const [split, setSplit] = useState(getDefaultPaymentBreakdown(defaultMethod?.channelBucket ?? 'knet', 0));
  const [brand, setBrand] = useState<KnetCardBrand>();
  const [discount, setDiscount] = useState('0');
  const [remarks, setRemarks] = useState('');
  const [format, setFormat] = useState(settings.defaultReceiptFormat);
  const [requestId] = useState(() => crypto.randomUUID());
  const plans = data.plans.filter((entry) => entry.active && entry.category === category &&
    isAcademyAgeEligible(kid, entry, today));
  const plan = plans.find((entry) => entry.id === planId);
  const coaches = data.coaches.filter((entry) => entry.active && entry.categories.includes(category));
  const slots = data.slots.filter((entry) => entry.coachId === coachId && entry.category === category)
    .sort((a, b) => a.weekday - b.weekday || a.start.localeCompare(b.start));

  const request = { kidId: kid.id, planId, startDate: start, coachId: coachId || undefined, slotIds };
  let booking: ReturnType<typeof quoteAcademyPurchase> | undefined;
  let bookingError = '';
  if (plan && start && (category === 'fitness_monthly' || (coachId && slotIds.length))) {
    try {
      booking = quoteAcademyPurchase(data, request, now);
    } catch (error) {
      bookingError = error instanceof Error ? error.message : '';
    }
  }
  const discountCheck = validateManualDiscount({
    grossKwd: plan?.feeKwd ?? 0, discountKwd: Number(discount), maxDiscountPercent: settings.maxDiscountPercent,
  });
  const total = calculateReceiptTotals({
    items: [{ id: 'academy-quote', descriptionEn: '', descriptionAr: '', category: 'academy',
      quantity: 1, unitPriceKwd: plan?.feeKwd ?? 0 }],
    discountKwd: discountCheck.ok ? discountCheck.cleanDiscountKwd : 0, taxRatePercent: settings.taxRatePercent,
    lockerDepositKwd: 0, maxDiscountPercent: settings.maxDiscountPercent,
  }).grandTotalKwd;
  const method = selectedMethod ?? defaultMethod;
  const breakdown = isSplit ? split : getDefaultPaymentBreakdown(method?.channelBucket ?? 'knet', total);
  const ready = Boolean(booking && hasPermittedMethod && discountCheck.ok && validatePaymentBreakdown(total, breakdown).valid &&
    (breakdown.knetKwd === 0 || brand));

  function resetPlan() {
    setPlanId('');
    setCoachId('');
    setSlotIds([]);
    setBrand(undefined);
    setIsSplit(false);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready || !booking || busy) return;
    if (await submit({ type: 'purchase', purchase: {
      ...request, quote: booking.quote, requestId, format, remarks, discount: discountCheck.cleanDiscountKwd,
      methodId: isSplit ? undefined : method?.id, knetCardBrand: breakdown.knetKwd > 0 ? brand : undefined, breakdown,
    } })) close();
  }

  const action = booking?.kind === 'renewal' ? label('Renewal', 'تجديد')
    : booking?.kind === 'upgrade' ? label('Upgrade', 'ترقية') : label('New plan', 'خطة جديدة');

  return <ModalDialog open title={label('Academy checkout', 'دفع الأكاديمية')} onClose={close} maxWidth="max-w-3xl">
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <strong><bdi>{kid.name}</bdi> · <bdi>{kid.id}</bdi></strong>
        {booking && <span className="text-desk-muted">{action}</span>}
      </div>
      <fieldset className="grid min-w-0 gap-3 sm:grid-cols-2" disabled={busy}>
        <Field title={label('Training type', 'نوع التدريب')}>
          <select className="desk-field w-full" value={kind} onChange={(event) => {
            const next = event.target.value as typeof kind;
            setKind(next);
            setStart(next === 'monthly' ? nextStart('fitness_monthly') : next === 'sessions' ? nextStart('fitness_sessions') : nextStart(swimming));
            resetPlan();
          }}>
            <option value="sessions">{label('Sessions', 'جلسات')}</option>
            <option value="monthly">{label('Monthly', 'شهري')}</option>
            <option value="swimming">{label('Swimming', 'سباحة')}</option>
          </select>
        </Field>
        {kind === 'swimming' && <Field title={label('Swimming type', 'نوع السباحة')}>
          <select className="desk-field w-full" value={swimming} onChange={(event) => { const next = event.target.value as typeof swimming; setSwimming(next); setStart(nextStart(next)); resetPlan(); }}>
            <option value="swim_group">{label('Group classes', 'حصص جماعية')}</option>
            <option value="swim_private">{label('Private sessions', 'جلسات خاصة')}</option>
          </select>
        </Field>}
        <Field title={label('Academy plan', 'خطة الأكاديمية')}>
          <select required className="desk-field w-full" value={planId} onChange={(event) => {
            setPlanId(event.target.value); setSlotIds([]); setCoachId(''); setIsSplit(false); setBrand(undefined);
          }}>
            <option value="">{label('Choose a plan', 'اختر خطة')}</option>
            {plans.map((entry) => <option key={entry.id} value={entry.id}>{label(entry.nameEn, entry.nameAr)} · {formatKwd(entry.feeKwd, language)}</option>)}
          </select>
          {!plans.length && <span className="text-xs text-desk-muted">{label('No active plans for this age.', 'لا توجد خطط نشطة لهذا العمر.')}</span>}
        </Field>
        {plan && <>
          <Field title={label('Start date', 'تاريخ البدء')}><input type="date" required min={nextStart(category)} value={start} onChange={(event) => setStart(event.target.value)} className="desk-field w-full" /></Field>
          {category !== 'fitness_monthly' && <Field title={label('Coach or trainer', 'المدرب')}>
            <select required className="desk-field w-full" value={coachId} onChange={(event) => { setCoachId(event.target.value); setSlotIds([]); }}>
              <option value="">{label('Choose a coach', 'اختر المدرب')}</option>
              {coaches.map((entry) => <option key={entry.id} value={entry.id}>{label(entry.nameEn, entry.nameAr)}</option>)}
            </select>
          </Field>}
          {coachId && <fieldset className="sm:col-span-2 space-y-2">
            <legend className="text-sm font-medium">{label('Choose weekly timetable slots', 'اختر مواعيد الجدول الأسبوعي')}</legend>
            {plan.daysPerWeek && <p className="text-xs text-desk-muted">
              {label(`Choose ${plan.daysPerWeek} different days per week.`, `اختر ${plan.daysPerWeek} أيام مختلفة في الأسبوع.`)}
            </p>}
            {slots.length ? <div className="grid gap-2 sm:grid-cols-2">
              {slots.map((slot) => <label key={slot.id} className="desk-choice flex justify-start gap-2 text-sm">
                <input type="checkbox" checked={slotIds.includes(slot.id)} onChange={(event) => {
                  setSlotIds(event.target.checked
                    ? [...slotIds.filter((id) => slots.find((entry) => entry.id === id)?.weekday !== slot.weekday), slot.id]
                    : slotIds.filter((id) => id !== slot.id));
                }} />
                {label(academyWeekdays[slot.weekday][0], academyWeekdays[slot.weekday][1])} <bdi dir="ltr">{slot.start}–{slot.end}</bdi>
              </label>)}
            </div> : <p className="text-sm text-desk-muted">{label('This coach has no bookable slots for this activity. Add availability in Timetable.', 'لا توجد مواعيد لهذا النشاط. أضفها في الجدول.')}</p>}
          </fieldset>}
        </>}
      </fieldset>
      {bookingError && <p className="text-sm text-red-600" role="alert">{bookingError}</p>}
      {booking && <div className="space-y-2 rounded-xl border border-desk-line bg-desk-nav p-3 text-sm" data-testid="academy-booking-preview">
        <strong>{action} · <bdi dir="ltr">{booking.startDate} → {booking.endDate}</bdi></strong>
        {booking.appointments.length ? <>
          <p className="text-xs text-desk-muted">{label('Missed sessions count as used. Bookings are non-transferable and non-refundable.', 'تُحتسب الحصص الفائتة. الحجوزات غير قابلة للتحويل أو الاسترداد.')}</p>
          <ol className="max-h-32 space-y-1 overflow-auto">
            {booking.appointments.map((entry) => <li key={entry.day}><bdi dir="ltr">{entry.day} · {entry.start}–{entry.end}</bdi></li>)}
          </ol>
        </> : <p className="text-xs text-desk-muted">{label('Flexible access to scheduled fitness classes during the month.', 'حضور مرن لحصص اللياقة خلال فترة الشهر.')}</p>}
      </div>}
      {plan && <fieldset disabled={busy} className="min-w-0 space-y-3 rounded-xl border border-desk-line bg-desk-nav p-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field title={label('Discount (KWD)', 'الخصم (د.ك)')}><input type="number" min="0" step="0.001" className="desk-field w-full" value={discount} onChange={(event) => setDiscount(event.target.value)} /></Field>
          <Field title={label('Receipt format', 'صيغة الإيصال')}><select className="desk-field w-full" value={format} onChange={(event) => setFormat(event.target.value as typeof format)}>
            <option value="A4">A4</option><option value="80mm">80 mm</option>
          </select></Field>
        </div>
        {!discountCheck.ok && <p className="text-sm text-red-600">{label('Check the club’s discount limit.', 'تحقق من الحد الأقصى للخصم.')}</p>}
        <PaymentMethodSelector amountKwd={total} selectedMethodId={method?.id ?? ''} onSelectMethod={(value) => {
          setSelectedMethod(value); setIsSplit(false); if (value.channelBucket !== 'knet') setBrand(undefined);
        }} allowSplit isSplit={isSplit} onToggleSplit={setIsSplit} splitBreakdown={breakdown} onChangeSplitBreakdown={setSplit} />
        {breakdown.knetKwd > 0 && <KnetCardBrandSelector name="academy-knet-card" value={brand} onChange={setBrand} />}
        {isSplit && !validatePaymentBreakdown(total, breakdown).valid && <p className="text-sm text-red-600">{label('Split amounts must add up to the total.', 'يجب أن يساوي مجموع الدفعات المبلغ الإجمالي.')}</p>}
        <Field title={label('Receipt notes', 'ملاحظات الإيصال')}><input type="text" className="desk-field w-full" maxLength={500} value={remarks} onChange={(event) => setRemarks(event.target.value)} /></Field>
        <p className="flex justify-between text-sm font-medium">
          {label('Total payable', 'الإجمالي المستحق')} <bdi>{formatKwd(total, language)}</bdi>
        </p>
      </fieldset>}
      <div className="flex justify-end gap-2 border-t border-desk-line pt-3">
        <button type="button" className="desk-control" disabled={busy} onClick={close}>{label('Cancel', 'إلغاء')}</button>
        <button type="submit" className="desk-primary" disabled={!ready || busy}>{label('Issue Academy receipt', 'إصدار إيصال الأكاديمية')}</button>
      </div>
    </form>
  </ModalDialog>;
}
