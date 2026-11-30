import React, { useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Coffee,
  Download,
  Edit3,
  IdCard,
  LogIn,
  LogOut,
  Mail,
  MapPin,
  Moon,
  Phone,
  Plus,
  Power,
  Printer,
  Search,
  ShieldAlert,
  Sun,
  Trash2,
  Utensils,
  XCircle,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { toast } from 'sonner';
import { TODAY_ISO } from '../../data/mockData';
import { getTranslations } from '../../i18n/translations';
import { formatLostCardNotice } from '../../lib/branding';
import { downloadElementAsPdf, printElementSafely } from '../../lib/pdfExport';
import {
  calculateAgeFromDob,
  formatKwd,
  isValidCivilId,
  isValidKuwaitPhone,
} from '../../lib/gymCalculations';
import {
  computeActiveStaffIdDates,
  sanitizeStaffIdQrPayload,
} from '../../lib/printFormatting';
import { useRagnosStore } from '../../stores/useRagnosStore';
import type {
  PlanGenderEligibility,
  ShiftType,
  StaffAttendanceRecord,
  StaffMember,
  StaffRole,
  StaffStatus,
} from '../../types/ragnos';
import { ArabicSuggestHelper } from '../shared/ArabicSuggestHelper';
import { BrandLogo } from '../shared/BrandLogo';
import { CivilIdInput, KuwaitPhoneInput } from '../shared/KuwaitInputs';
import { useDynamicPageStyle } from '../shared/PrintSheetPrimitives';
import { Avatar, ConfirmModal, EmptyState, ModalDialog, StatusText } from '../shared/UiPrimitives';

const DAY_SHIFT_DEFAULTS = {
  shiftEn: '08:00 – 16:00',
  prayerBreakTime: '11:45 – 12:05 (Dhuhr) & 14:45 – 15:05 (Asr)',
  mealBreakTime: '13:00 – 13:45 (Lunch)',
};

const NIGHT_SHIFT_DEFAULTS = {
  shiftEn: '15:00 – 23:00',
  prayerBreakTime: '17:05 – 17:25 (Maghrib) & 18:25 – 18:45 (Isha)',
  mealBreakTime: '20:00 – 20:45 (Dinner)',
};

export function TrainersModule() {
  const {
    language,
    auth,
    settings,
    staff,
    staffAttendance,
    rolePermissions,
    addStaff,
    updateStaff,
    cancelStaff,
    removeStaff,
    staffClockIn,
    staffClockOut,
    updateStaffAttendance,
    cancelStaffAttendance,
    deleteStaffAttendance,
    startStaffBreak,
    endStaffBreak,
  } = useRagnosStore();
  const t = getTranslations(language);

  const canManage =
    auth.role === 'master_key' || auth.role === 'admin' || auth.role === 'manager';
  const canViewSalary = canManage || Boolean(rolePermissions[auth.role]?.canViewRevenue);

  const [tab, setTab] = useState<'directory' | 'attendance'>('directory');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<StaffMember | null>(null);
  const [idCardStaff, setIdCardStaff] = useState<StaffMember | null>(null);
  const [idCardLayout, setIdCardLayout] = useState<'a4-id-sheet' | 'cr80-portrait'>('a4-id-sheet');
  const [idCardSides, setIdCardSides] = useState<'both' | 'front'>('both');
  const [idCardDocLang, setIdCardDocLang] = useState<'bilingual' | 'en' | 'ar'>('bilingual');
  const [removeTarget, setRemoveTarget] = useState<StaffMember | null>(null);

  useDynamicPageStyle(Boolean(idCardStaff), idCardLayout);

  const [editingStaffAtt, setEditingStaffAtt] = useState<StaffAttendanceRecord | null>(null);
  const [attLoginTime, setAttLoginTime] = useState('');
  const [attLogoutTime, setAttLogoutTime] = useState('');
  const [attPrayerStart, setAttPrayerStart] = useState('');
  const [attPrayerEnd, setAttPrayerEnd] = useState('');
  const [attMealStart, setAttMealStart] = useState('');
  const [attMealEnd, setAttMealEnd] = useState('');
  const [confirmCancelAtt, setConfirmCancelAtt] = useState<StaffAttendanceRecord | null>(null);
  const [confirmDeleteAtt, setConfirmDeleteAtt] = useState<StaffAttendanceRecord | null>(null);

  // Directory search, filters & pagination (scales for 1,000+ staff)
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | StaffRole>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | StaffStatus>('all');
  const [dirPage, setDirPage] = useState(1);
  const DIR_PAGE_SIZE = 12;

  // Quick Clock-In selection & attendance pagination
  const [clockInSearch, setClockInSearch] = useState('');
  const [clockInStaffId, setClockInStaffId] = useState<string>(staff[0]?.id ?? '');
  const [attPage, setAttPage] = useState(1);
  const ATT_PAGE_SIZE = 15;

  // Staff Add/Edit Form state
  const [fullNameEn, setFullNameEn] = useState('');
  const [fullNameAr, setFullNameAr] = useState('');
  const [role, setRole] = useState<StaffRole>('Trainer');
  const [specialtyEn, setSpecialtyEn] = useState('');
  const [specialtyAr, setSpecialtyAr] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [civilId, setCivilId] = useState('');
  const [dob, setDob] = useState('');
  const [hireDate, setHireDate] = useState(TODAY_ISO);
  const [idCardValidThru, setIdCardValidThru] = useState('');
  const [nationality, setNationality] = useState('Kuwaiti');
  const [address, setAddress] = useState(settings.addressEn || 'Kuwait');
  const [emergencyContact, setEmergencyContact] = useState('');
  const [salaryKwd, setSalaryKwd] = useState('550.000');
  const [shiftType, setShiftType] = useState<ShiftType>('day');
  const [shiftEn, setShiftEn] = useState(DAY_SHIFT_DEFAULTS.shiftEn);
  const [prayerBreakTime, setPrayerBreakTime] = useState(DAY_SHIFT_DEFAULTS.prayerBreakTime);
  const [mealBreakTime, setMealBreakTime] = useState(DAY_SHIFT_DEFAULTS.mealBreakTime);
  const [genderAssignment, setGenderAssignment] = useState<PlanGenderEligibility>('men');
  const [status, setStatus] = useState<StaffStatus>('active');
  const [photoUrl, setPhotoUrl] = useState('');

  const openAdd = () => {
    setEditing(null);
    setFullNameEn('');
    setFullNameAr('');
    setRole('Trainer');
    setSpecialtyEn('Strength & Conditioning');
    setSpecialtyAr('القوة واللياقة البدنية');
    setPhone('');
    setEmail('');
    setCivilId('');
    setDob('');
    setHireDate(TODAY_ISO);
    setIdCardValidThru('');
    setNationality('Kuwaiti');
    setAddress(settings.addressEn || 'Kuwait');
    setEmergencyContact('');
    setSalaryKwd('550.000');
    setShiftType('day');
    setShiftEn(DAY_SHIFT_DEFAULTS.shiftEn);
    setPrayerBreakTime(DAY_SHIFT_DEFAULTS.prayerBreakTime);
    setMealBreakTime(DAY_SHIFT_DEFAULTS.mealBreakTime);
    setGenderAssignment('men');
    setStatus('active');
    setPhotoUrl('');
    setModalOpen(true);
  };

  const openEdit = (s: StaffMember) => {
    setEditing(s);
    setFullNameEn(s.fullNameEn);
    setFullNameAr(s.fullNameAr);
    setRole(s.role);
    setSpecialtyEn(s.specialtyEn);
    setSpecialtyAr(s.specialtyAr);
    setPhone(s.phone);
    setEmail(s.email);
    setCivilId(s.civilId ?? '');
    setDob(s.dob ?? '');
    setHireDate(s.hireDate || TODAY_ISO);
    setIdCardValidThru(s.idCardValidThru ?? '');
    setNationality(s.nationality || 'Kuwaiti');
    setAddress(s.address || settings.addressEn || 'Kuwait');
    setEmergencyContact(s.emergencyContact || s.phone);
    setSalaryKwd(s.salaryKwd.toFixed(3));
    setShiftType(s.shiftType);
    setShiftEn(s.shiftEn);
    setPrayerBreakTime(s.prayerBreakTime);
    setMealBreakTime(s.mealBreakTime);
    setGenderAssignment(s.genderAssignment);
    setStatus(s.status);
    setPhotoUrl(s.photoUrl ?? '');
    setModalOpen(true);
  };

  const handleShiftTypeChange = (nextType: ShiftType) => {
    setShiftType(nextType);
    const targetDefaults = nextType === 'night' ? NIGHT_SHIFT_DEFAULTS : DAY_SHIFT_DEFAULTS;
    setShiftEn(targetDefaults.shiftEn);
    setPrayerBreakTime(targetDefaults.prayerBreakTime);
    setMealBreakTime(targetDefaults.mealBreakTime);
  };

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      toast.error(t.settings.invalidImageFile);
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      toast.error(t.settings.invalidImageFile);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setPhotoUrl(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const numericSalary = Number(salaryKwd);
    if (
      !fullNameEn.trim() ||
      !fullNameAr.trim() ||
      !isValidKuwaitPhone(phone) ||
      (emergencyContact.trim() !== '' && !isValidKuwaitPhone(emergencyContact)) ||
      !isValidCivilId(civilId) ||
      !Number.isFinite(numericSalary) ||
      numericSalary < 0
    ) {
      toast.error(
        language === 'ar'
          ? 'يرجى التحقق من الاسم والهاتف الكويتي (٨ أرقام) والرقم المدني (١٢ رقماً) والراتب'
          : 'Please enter valid staff names, 8-digit Kuwait phones (+965), optional 12-digit Civil ID, and salary.'
      );
      return;
    }

    const payload = {
      ...(editing ? { staffCode: editing.staffCode } : {}),
      fullNameEn: fullNameEn.trim(),
      fullNameAr: fullNameAr.trim(),
      role,
      specialtyEn: specialtyEn.trim(),
      specialtyAr: specialtyAr.trim() || specialtyEn.trim(),
      phone,
      email: email.trim(),
      civilId: civilId.trim() || undefined,
      dob: dob.trim() || undefined,
      hireDate: hireDate || TODAY_ISO,
      idCardValidThru: idCardValidThru.trim() || undefined,
      nationality: nationality.trim() || 'Kuwaiti',
      address: address.trim() || settings.addressEn || 'Kuwait',
      emergencyContact: emergencyContact.trim() || phone,
      salaryKwd: numericSalary,
      shiftType,
      shiftEn: shiftEn.trim(),
      shiftAr: shiftEn.trim(),
      prayerBreakTime: prayerBreakTime.trim(),
      mealBreakTime: mealBreakTime.trim(),
      genderAssignment,
      status,
      photoUrl: photoUrl || editing?.photoUrl,
    };

    if (editing) {
      updateStaff(editing.id, payload);
      toast.success(t.trainers.editStaff);
    } else {
      addStaff(payload);
      toast.success(t.trainers.addStaff);
    }
    setModalOpen(false);
  };

  const liveIdCardStaff = idCardStaff
    ? staff.find((s) => s.id === idCardStaff.id) ?? idCardStaff
    : null;

  const activeClockedInCount = useMemo(
    () =>
      staffAttendance.filter(
        (r) => r.date === TODAY_ISO && !r.logoutTime && r.status !== 'cancelled'
      ).length,
    [staffAttendance]
  );

  const filteredStaff = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const qDigits = q.replace(/\D/g, '');
    return staff.filter((st) => {
      if (roleFilter !== 'all' && st.role !== roleFilter) return false;
      if (statusFilter !== 'all' && st.status !== statusFilter) return false;
      if (!q) return true;
      const matchesCode = st.staffCode.toLowerCase().includes(q);
      const matchesName =
        st.fullNameEn.toLowerCase().includes(q) || st.fullNameAr.includes(searchQuery.trim());
      const matchesRole = st.role.toLowerCase().includes(q);
      const matchesSpecialty =
        st.specialtyEn.toLowerCase().includes(q) || st.specialtyAr.includes(searchQuery.trim());
      const matchesPhone =
        st.phone.toLowerCase().includes(q) ||
        (qDigits.length >= 2 && st.phone.replace(/\D/g, '').includes(qDigits));
      return matchesCode || matchesName || matchesRole || matchesSpecialty || matchesPhone;
    });
  }, [staff, searchQuery, roleFilter, statusFilter]);

  const totalDirPages = Math.max(1, Math.ceil(filteredStaff.length / DIR_PAGE_SIZE));
  const safeDirPage = Math.min(dirPage, totalDirPages);
  const paginatedStaff = useMemo(
    () => filteredStaff.slice((safeDirPage - 1) * DIR_PAGE_SIZE, safeDirPage * DIR_PAGE_SIZE),
    [filteredStaff, safeDirPage]
  );

  const clockInOptions = useMemo(() => {
    const q = clockInSearch.trim().toLowerCase();
    if (!q) return staff.slice(0, 100);
    return staff
      .filter(
        (st) =>
          st.staffCode.toLowerCase().includes(q) ||
          st.fullNameEn.toLowerCase().includes(q) ||
          st.fullNameAr.includes(clockInSearch.trim()) ||
          st.role.toLowerCase().includes(q)
      )
      .slice(0, 100);
  }, [staff, clockInSearch]);

  const filteredStaffAttendance = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return staffAttendance;
    return staffAttendance.filter(
      (rec) =>
        (rec.staffCode && rec.staffCode.toLowerCase().includes(q)) ||
        rec.staffNameEn.toLowerCase().includes(q) ||
        rec.staffNameAr.includes(searchQuery.trim()) ||
        rec.role.toLowerCase().includes(q)
    );
  }, [staffAttendance, searchQuery]);

  const totalAttPages = Math.max(1, Math.ceil(filteredStaffAttendance.length / ATT_PAGE_SIZE));
  const safeAttPage = Math.min(attPage, totalAttPages);
  const paginatedStaffAttendance = useMemo(
    () =>
      filteredStaffAttendance.slice(
        (safeAttPage - 1) * ATT_PAGE_SIZE,
        safeAttPage * ATT_PAGE_SIZE
      ),
    [filteredStaffAttendance, safeAttPage]
  );

  const openEditStaffAtt = (rec: StaffAttendanceRecord) => {
    setEditingStaffAtt(rec);
    setAttLoginTime(rec.loginTime);
    setAttLogoutTime(rec.logoutTime ?? '');
    setAttPrayerStart(rec.prayerBreakStart ?? '');
    setAttPrayerEnd(rec.prayerBreakEnd ?? '');
    setAttMealStart(rec.mealBreakStart ?? '');
    setAttMealEnd(rec.mealBreakEnd ?? '');
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight">{t.trainers.title}</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {staff.length} {t.nav.trainers} · {activeClockedInCount} {t.trainers.loggedIn}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-[#0E1116]">
            <button
              type="button"
              onClick={() => setTab('directory')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                tab === 'directory'
                  ? 'bg-white dark:bg-[#1A2230] text-slate-900 dark:text-[#00D9F5] shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {t.trainers.staffDirectory}
            </button>
            <button
              type="button"
              onClick={() => setTab('attendance')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                tab === 'attendance'
                  ? 'bg-white dark:bg-[#1A2230] text-slate-900 dark:text-[#00D9F5] shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {t.trainers.staffAttendance}
            </button>
          </div>

          {canManage && (
            <button
              type="button"
              onClick={openAdd}
              data-testid="add-staff-btn"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#00AEEF] hover:bg-[#00D9F5] text-[#090D14] text-xs font-semibold transition-colors whitespace-nowrap"
            >
              <Plus className="h-4 w-4" />
              <span>{t.trainers.addStaff}</span>
            </button>
          )}
        </div>
      </div>

      {/* Search & Filters Bar (scales to 1,000+ employees by name) */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11161F] p-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[240px]">
          <Search className="h-4 w-4 text-slate-400 absolute start-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setDirPage(1);
              setAttPage(1);
            }}
            placeholder={t.trainers.searchPlaceholder}
            data-testid="staff-search-input"
            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#090D14] ps-10 pe-4 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#00D9F5]"
          />
        </div>

        {tab === 'directory' && (
          <>
            <select
              aria-label={t.trainers.role}
              value={roleFilter}
              onChange={(e) => {
                setRoleFilter(e.target.value as 'all' | StaffRole);
                setDirPage(1);
              }}
              className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#090D14] px-3 py-2 text-xs"
            >
              <option value="all">{t.trainers.allRoles}</option>
              <option value="Senior Coach">Senior Coach</option>
              <option value="Trainer">Trainer</option>
              <option value="Reception">Reception</option>
              <option value="Manager">Manager</option>
            </select>

            <select
              aria-label={t.common.status}
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as 'all' | StaffStatus);
                setDirPage(1);
              }}
              className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#090D14] px-3 py-2 text-xs"
            >
              <option value="all">{t.trainers.allStatuses}</option>
              <option value="active">{t.common.active}</option>
              <option value="on_leave">{t.common.onLeave}</option>
              <option value="inactive">{t.common.inactive}</option>
            </select>
          </>
        )}

        <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 ms-auto">
          {tab === 'directory'
            ? `${filteredStaff.length} / ${staff.length}`
            : `${filteredStaffAttendance.length} / ${staffAttendance.length}`}
        </div>
      </div>

      {tab === 'directory' ? (
        filteredStaff.length === 0 ? (
          <EmptyState
            title={t.common.emptyTitle}
            description={t.common.emptyDesc}
            action={
              canManage && staff.length === 0 ? (
                <button
                  type="button"
                  onClick={openAdd}
                  className="px-4 py-2 rounded-xl bg-[#00AEEF] text-[#090D14] text-xs font-semibold"
                >
                  {t.trainers.addStaff}
                </button>
              ) : undefined
            }
          />
        ) : (
          <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-4">
            {paginatedStaff.map((st) => (
              <div
                key={st.id}
                data-testid={`staff-card-${st.staffCode}`}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11161F] p-5 flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <Avatar
                        src={st.photoUrl}
                        name={language === 'ar' ? st.fullNameAr : st.fullNameEn}
                        size="lg"
                      />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-[10.5px] font-bold px-1.5 py-0.5 rounded bg-[#00AEEF]/15 text-[#0077B6] dark:text-[#00D9F5]">
                            {st.staffCode}
                          </span>
                          <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
                            {st.shiftType === 'day' ? (
                              <Sun className="h-3 w-3 text-amber-500" />
                            ) : (
                              <Moon className="h-3 w-3 text-indigo-400" />
                            )}
                            <span>
                              {st.shiftType === 'day' ? t.trainers.dayShift : t.trainers.nightShift}
                            </span>
                          </span>
                        </div>
                        <h2 className="text-sm font-bold truncate mt-1">
                          {language === 'ar' ? st.fullNameAr : st.fullNameEn}
                        </h2>
                        <div className="text-xs text-[#00AEEF] font-medium">{st.role}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          {language === 'ar' ? st.specialtyAr : st.specialtyEn}
                        </div>
                      </div>
                    </div>
                    <StatusText
                      status={
                        st.status === 'active'
                          ? 'success'
                          : st.status === 'on_leave'
                            ? 'warning'
                            : 'neutral'
                      }
                      label={
                        st.status === 'active'
                          ? t.common.active
                          : st.status === 'on_leave'
                            ? t.common.onLeave
                            : t.common.inactive
                      }
                    />
                  </div>

                  <div className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2 text-xs text-slate-600 dark:text-slate-300">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 font-mono">
                        <Phone className="h-3.5 w-3.5 text-slate-400" />
                        <span dir="ltr">{st.phone}</span>
                      </span>
                      {canViewSalary && (
                        <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                          {formatKwd(st.salaryKwd, language)}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <Mail className="h-3.5 w-3.5 text-slate-400" />
                      <span className="truncate">{st.email || '—'}</span>
                    </div>
                    <div className="flex items-center justify-between pt-1">
                      <span className="inline-flex items-center gap-1.5 text-slate-500 dark:text-slate-400 font-mono">
                        <Clock className="h-3.5 w-3.5" />
                        <span>{language === 'ar' ? st.shiftAr : st.shiftEn}</span>
                      </span>
                      <span className="font-medium">{t.common[st.genderAssignment]}</span>
                    </div>

                    {/* Upfront Admin-Configured Break Schedule */}
                    <div className="mt-2 rounded-xl bg-slate-50 dark:bg-[#090D14] border border-slate-200 dark:border-slate-800/80 p-2.5 space-y-1 text-[11px]">
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-slate-500 inline-flex items-center gap-1 shrink-0">
                          <Coffee className="h-3 w-3 text-[#00AEEF]" />
                          <span>{t.trainers.prayerBreak}:</span>
                        </span>
                        <span className="font-mono text-end text-slate-700 dark:text-slate-200">
                          {st.prayerBreakTime}
                        </span>
                      </div>
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-slate-500 inline-flex items-center gap-1 shrink-0">
                          <Utensils className="h-3 w-3 text-[#FF6B2C]" />
                          <span>
                            {st.shiftType === 'day'
                              ? t.trainers.lunchBreak
                              : t.trainers.dinnerBreak}
                            :
                          </span>
                        </span>
                        <span className="font-mono text-end text-slate-700 dark:text-slate-200">
                          {st.mealBreakTime}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="mt-4 pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setIdCardStaff(st)}
                    data-testid={`view-staff-id-${st.staffCode}`}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:border-[#00D9F5] text-slate-700 dark:text-slate-200"
                  >
                    <IdCard className="h-3.5 w-3.5 text-[#00AEEF]" />
                    <span>{t.trainers.viewStaffId}</span>
                  </button>

                  {canManage && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEdit(st)}
                        data-testid={`edit-staff-${st.staffCode}`}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:border-[#00D9F5]"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        <span>{t.common.edit}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          cancelStaff(st.id);
                          toast.info(
                            st.status === 'inactive'
                              ? `${t.trainers.reactivateStaff}: ${language === 'ar' ? st.fullNameAr : st.fullNameEn}`
                              : `${t.trainers.cancelStaff}: ${language === 'ar' ? st.fullNameAr : st.fullNameEn}`
                          );
                        }}
                        data-testid={`toggle-staff-status-${st.staffCode}`}
                        className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-medium ${
                          st.status === 'inactive'
                            ? 'border-emerald-200 dark:border-emerald-900/60 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30'
                            : 'border-amber-200 dark:border-amber-900/60 text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/30'
                        }`}
                      >
                        <Power className="h-3.5 w-3.5" />
                        <span>
                          {st.status === 'inactive'
                            ? t.trainers.reactivateStaff
                            : t.trainers.cancelStaff}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setRemoveTarget(st)}
                        aria-label={`${t.trainers.removeStaff} ${st.fullNameEn}`}
                        data-testid={`remove-staff-${st.staffCode}`}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 text-xs font-medium hover:bg-red-50 dark:hover:bg-red-950/30"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>{t.trainers.removeStaff}</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
          {totalDirPages > 1 && (
            <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11161F] text-xs">
              <span className="font-mono text-slate-500">
                {safeDirPage} / {totalDirPages}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={safeDirPage <= 1}
                  onClick={() => setDirPage((p) => Math.max(1, p - 1))}
                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40"
                >
                  <ChevronLeft className="h-4 w-4 rtl:rotate-180" />
                </button>
                <button
                  type="button"
                  disabled={safeDirPage >= totalDirPages}
                  onClick={() => setDirPage((p) => Math.min(totalDirPages, p + 1))}
                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40"
                >
                  <ChevronRight className="h-4 w-4 rtl:rotate-180" />
                </button>
              </div>
            </div>
          )}
          </div>
        )
      ) : (
        /* Staff Attendance, Login/Logout & Shift Breaks Monitor */
        <div className="space-y-4">
          {/* Quick Staff Clock-In Bar (searchable by Name) */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11161F] p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
              <input
                type="search"
                value={clockInSearch}
                onChange={(e) => {
                  const val = e.target.value;
                  setClockInSearch(val);
                  const q = val.trim().toLowerCase();
                  const first = staff.find(
                    (st) =>
                      !q ||
                      st.staffCode.toLowerCase().includes(q) ||
                      st.fullNameEn.toLowerCase().includes(q) ||
                      st.fullNameAr.includes(val.trim())
                  );
                  if (first) setClockInStaffId(first.id);
                }}
                placeholder={t.trainers.searchPlaceholder}
                className="w-48 sm:w-56 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#090D14] px-3 py-2 text-xs"
              />
              <select
                id="clockin-staff"
                aria-label={t.trainers.staffDirectory}
                value={clockInStaffId}
                onChange={(e) => setClockInStaffId(e.target.value)}
                className="flex-1 min-w-[220px] max-w-md rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#090D14] px-3 py-2 text-xs"
              >
                {clockInOptions.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.staffCode} — {language === 'ar' ? st.fullNameAr : st.fullNameEn} ({st.role} ·{' '}
                    {st.shiftType === 'day' ? t.trainers.dayShift : t.trainers.nightShift})
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={() => {
                if (!clockInStaffId) return;
                const res = staffClockIn(clockInStaffId);
                if (res.ok) toast.success(res.message);
                else toast.error(res.message);
              }}
              data-testid="staff-clock-in-btn"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#00AEEF] hover:bg-[#00D9F5] text-[#090D14] text-xs font-semibold transition-colors whitespace-nowrap"
            >
              <LogIn className="h-3.5 w-3.5" />
              <span>{t.trainers.clockIn}</span>
            </button>
          </div>

          {/* Staff Attendance & Breaks Log Table */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11161F] overflow-hidden">
            {filteredStaffAttendance.length === 0 ? (
              <EmptyState title={t.common.emptyTitle} description={t.common.emptyDesc} />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-start border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-[#0E1116]">
                      <th className="py-3 px-4 text-start">{t.members.fullNameEn}</th>
                      <th className="py-3 px-4 text-start">{t.trainers.shiftType}</th>
                      <th className="py-3 px-4 text-start">{t.trainers.loginTime}</th>
                      <th className="py-3 px-4 text-start">{t.trainers.prayerBreak}</th>
                      <th className="py-3 px-4 text-start">
                        {t.trainers.lunchBreak} / {t.trainers.dinnerBreak}
                      </th>
                      <th className="py-3 px-4 text-start">{t.trainers.logoutTime}</th>
                      <th className="py-3 px-4 text-end">{t.common.actions}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800/80 text-xs">
                    {paginatedStaffAttendance.map((rec) => {
                      const isCancelled = rec.status === 'cancelled';
                      const prayerInProgress = Boolean(rec.prayerBreakStart && !rec.prayerBreakEnd);
                      const mealInProgress = Boolean(rec.mealBreakStart && !rec.mealBreakEnd);
                      const mealLabel =
                        rec.mealBreakType === 'dinner'
                          ? t.trainers.dinnerBreak
                          : t.trainers.lunchBreak;

                      return (
                        <tr
                          key={rec.id}
                          className={`hover:bg-slate-50 dark:hover:bg-[#161D29]/70 ${
                            isCancelled ? 'opacity-65' : ''
                          }`}
                        >
                          <td className="py-3 px-4">
                            <div className="font-medium">
                              {language === 'ar' ? rec.staffNameAr : rec.staffNameEn}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {rec.staffCode && (
                                <span className="font-mono font-semibold text-[#00AEEF] me-1.5">
                                  {rec.staffCode}
                                </span>
                              )}
                              {rec.role} · {rec.date}
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            <span className="inline-flex items-center gap-1 text-[11px]">
                              {rec.shiftType === 'day' ? (
                                <Sun className="h-3.5 w-3.5 text-amber-500" />
                              ) : (
                                <Moon className="h-3.5 w-3.5 text-indigo-400" />
                              )}
                              <span>
                                {rec.shiftType === 'day' ? t.trainers.dayShift : t.trainers.nightShift}
                              </span>
                            </span>
                          </td>
                          <td className="py-3 px-4 font-mono tabular-nums">{rec.loginTime}</td>
                          <td className="py-3 px-4">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono text-[11px] tabular-nums">
                                {rec.prayerBreakStart
                                  ? `${rec.prayerBreakStart} – ${rec.prayerBreakEnd ?? '...'}`
                                  : '—'}
                              </span>
                              {!isCancelled && !rec.logoutTime && !rec.prayerBreakEnd && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (prayerInProgress) {
                                      endStaffBreak(rec.id, 'prayer');
                                      toast.success(`${t.trainers.prayerBreak} ${t.trainers.endBreak}`);
                                    } else {
                                      startStaffBreak(rec.id, 'prayer');
                                      toast.info(`${t.trainers.prayerBreak} ${t.trainers.startBreak}`);
                                    }
                                  }}
                                  className={`px-2 py-0.5 rounded border text-[10px] font-medium ${
                                    prayerInProgress
                                      ? 'border-amber-500 text-amber-600 dark:text-amber-400'
                                      : 'border-slate-300 dark:border-slate-700 hover:border-[#00D9F5]'
                                  }`}
                                >
                                  {prayerInProgress ? t.trainers.endBreak : t.trainers.startBreak}
                                </button>
                              )}
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            <div className="text-[10px] text-slate-400 mb-0.5">{mealLabel}</div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono text-[11px] tabular-nums">
                                {rec.mealBreakStart
                                  ? `${rec.mealBreakStart} – ${rec.mealBreakEnd ?? '...'}`
                                  : '—'}
                              </span>
                              {!isCancelled && !rec.logoutTime && !rec.mealBreakEnd && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (mealInProgress) {
                                      endStaffBreak(rec.id, 'meal');
                                      toast.success(`${mealLabel} ${t.trainers.endBreak}`);
                                    } else {
                                      startStaffBreak(rec.id, 'meal');
                                      toast.info(`${mealLabel} ${t.trainers.startBreak}`);
                                    }
                                  }}
                                  className={`px-2 py-0.5 rounded border text-[10px] font-medium ${
                                    mealInProgress
                                      ? 'border-[#FF6B2C] text-[#FF6B2C]'
                                      : 'border-slate-300 dark:border-slate-700 hover:border-[#00D9F5]'
                                  }`}
                                >
                                  {mealInProgress ? t.trainers.endBreak : t.trainers.startBreak}
                                </button>
                              )}
                            </div>
                          </td>
                          <td className="py-3 px-4 font-mono tabular-nums">
                            {isCancelled ? (
                              <StatusText status="neutral" label={t.common.cancelled} />
                            ) : (
                              rec.logoutTime ?? (
                                <StatusText status="success" label={t.trainers.loggedIn} />
                              )
                            )}
                          </td>
                          <td className="py-3 px-4 text-end">
                            <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                              {!isCancelled && !rec.logoutTime ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    staffClockOut(rec.id);
                                    toast.info(
                                      `${language === 'ar' ? rec.staffNameAr : rec.staffNameEn} ${t.trainers.clockOut}`
                                    );
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-[#FF6B2C] hover:text-[#FF6B2C] text-[11px] font-medium"
                                >
                                  <LogOut className="h-3 w-3" />
                                  <span>{t.trainers.clockOut}</span>
                                </button>
                              ) : !isCancelled ? (
                                <span className="text-[11px] text-slate-400 px-1">
                                  {t.trainers.loggedOut}
                                </span>
                              ) : null}
                              <button
                                type="button"
                                onClick={() => openEditStaffAtt(rec)}
                                aria-label={`${t.trainers.editAttendance} ${rec.staffNameEn}`}
                                title={t.trainers.editAttendance}
                                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-[#00D9F5]"
                              >
                                <Edit3 className="h-3 w-3" />
                              </button>
                              {!isCancelled && (
                                <button
                                  type="button"
                                  onClick={() => setConfirmCancelAtt(rec)}
                                  aria-label={`${t.trainers.cancelAttendance} ${rec.staffNameEn}`}
                                  title={t.trainers.cancelAttendance}
                                  className="p-1.5 rounded-lg border border-amber-200 dark:border-amber-900/60 text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/30"
                                >
                                  <XCircle className="h-3 w-3" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteAtt(rec)}
                                aria-label={`${t.trainers.deleteAttendance} ${rec.staffNameEn}`}
                                title={t.trainers.deleteAttendance}
                                className="p-1.5 rounded-lg border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
          {totalAttPages > 1 && (
            <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11161F] text-xs">
              <span className="font-mono text-slate-500">
                {safeAttPage} / {totalAttPages}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={safeAttPage <= 1}
                  onClick={() => setAttPage((p) => Math.max(1, p - 1))}
                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40"
                >
                  <ChevronLeft className="h-4 w-4 rtl:rotate-180" />
                </button>
                <button
                  type="button"
                  disabled={safeAttPage >= totalAttPages}
                  onClick={() => setAttPage((p) => Math.min(totalAttPages, p + 1))}
                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40"
                >
                  <ChevronRight className="h-4 w-4 rtl:rotate-180" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Add / Edit Staff Modal (Complete Profile, Salary & Upfront Shift Break Configuration) */}
      <ModalDialog
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? t.trainers.editStaff : t.trainers.addStaff}
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label htmlFor="st-salary" className="block text-xs font-medium mb-1">
                {t.trainers.salaryKwd}
              </label>
              <input
                id="st-salary"
                type="number"
                step="0.001"
                min={0}
                value={salaryKwd}
                onChange={(e) => setSalaryKwd(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs font-mono"
              />
            </div>

            <div>
              <label htmlFor="st-name-en" className="block text-xs font-medium mb-1">
                {t.members.fullNameEn}
              </label>
              <input
                id="st-name-en"
                type="text"
                value={fullNameEn}
                onChange={(e) => setFullNameEn(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label htmlFor="st-name-ar" className="block text-xs font-medium mb-1">
                {t.members.fullNameAr}
              </label>
              <input
                id="st-name-ar"
                type="text"
                dir="rtl"
                value={fullNameAr}
                onChange={(e) => setFullNameAr(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
              />
              <ArabicSuggestHelper
                englishValue={fullNameEn}
                arabicValue={fullNameAr}
                onApply={setFullNameAr}
              />
            </div>

            <div>
              <label htmlFor="st-role" className="block text-xs font-medium mb-1">
                {t.trainers.role}
              </label>
              <select
                id="st-role"
                value={role}
                onChange={(e) => setRole(e.target.value as StaffRole)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
              >
                <option value="Senior Coach">Senior Coach</option>
                <option value="Trainer">Trainer</option>
                <option value="Reception">Reception</option>
                <option value="Manager">Manager</option>
              </select>
            </div>
            <div>
              <label htmlFor="st-status" className="block text-xs font-medium mb-1">
                {t.common.status}
              </label>
              <select
                id="st-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as StaffStatus)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
              >
                <option value="active">{t.common.active}</option>
                <option value="on_leave">{t.common.onLeave}</option>
                <option value="inactive">{t.common.inactive}</option>
              </select>
            </div>

            <div>
              <label htmlFor="st-phone" className="block text-xs font-medium mb-1">
                {t.members.phone}
              </label>
              <KuwaitPhoneInput id="st-phone" value={phone} onChange={setPhone} />
            </div>
            <div>
              <label htmlFor="st-emergency" className="block text-xs font-medium mb-1">
                {t.members.emergencyContact}
              </label>
              <KuwaitPhoneInput
                id="st-emergency"
                value={emergencyContact}
                onChange={setEmergencyContact}
                placeholder="99001122"
              />
            </div>

            <div>
              <label htmlFor="st-email" className="block text-xs font-medium mb-1">
                Email
              </label>
              <input
                id="st-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label htmlFor="st-civil-id" className="block text-xs font-medium mb-1">
                {t.members.civilId}
              </label>
              <CivilIdInput id="st-civil-id" value={civilId} onChange={setCivilId} />
            </div>

            <div>
              <label htmlFor="st-dob" className="block text-xs font-medium mb-1">
                {t.members.dob}
              </label>
              <input
                id="st-dob"
                type="date"
                value={dob}
                onChange={(e) => setDob(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs font-mono"
              />
            </div>
            <div>
              <label htmlFor="st-hire" className="block text-xs font-medium mb-1">
                {t.trainers.hireDate}
              </label>
              <input
                id="st-hire"
                type="date"
                value={hireDate}
                onChange={(e) => setHireDate(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs font-mono"
              />
            </div>
            <div>
              <label htmlFor="st-valid-thru" className="block text-xs font-medium mb-1">
                {t.trainers.idCardValidThru}
              </label>
              <input
                id="st-valid-thru"
                type="date"
                value={idCardValidThru}
                onChange={(e) => setIdCardValidThru(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs font-mono"
              />
              <div className="mt-1 text-[10px] text-slate-400 font-mono" dir="ltr">
                Auto: {computeActiveStaffIdDates({ hireDate, todayIso: TODAY_ISO }).validThru}
              </div>
            </div>

            <div>
              <label htmlFor="st-nat" className="block text-xs font-medium mb-1">
                {t.members.nationality}
              </label>
              <input
                id="st-nat"
                type="text"
                value={nationality}
                onChange={(e) => setNationality(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label htmlFor="st-address" className="block text-xs font-medium mb-1">
                {t.trainers.address}
              </label>
              <input
                id="st-address"
                type="text"
                placeholder={settings.addressEn || 'Kuwait'}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
              />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="st-gender" className="block text-xs font-medium mb-1">
                {t.trainers.genderAssignment}
              </label>
              <select
                id="st-gender"
                value={genderAssignment}
                onChange={(e) => setGenderAssignment(e.target.value as PlanGenderEligibility)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
              >
                <option value="men">{t.common.men}</option>
              </select>
            </div>
          </div>

          {/* Admin-Configured Day vs Night Shift & Prayer / Meal Break Schedule */}
          <div className="rounded-xl border border-[#00D9F5]/30 bg-[#00D9F5]/[0.04] p-4 space-y-3">
            <div className="text-xs font-bold text-[#00AEEF]">
              {t.trainers.shiftType} & {t.trainers.breakSchedule}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="st-shift-type" className="block text-xs font-medium mb-1">
                  {t.trainers.shiftType}
                </label>
                <select
                  id="st-shift-type"
                  value={shiftType}
                  onChange={(e) => handleShiftTypeChange(e.target.value as ShiftType)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
                >
                  <option value="day">{t.trainers.dayShift}</option>
                  <option value="night">{t.trainers.nightShift}</option>
                </select>
              </div>
              <div>
                <label htmlFor="st-shift" className="block text-xs font-medium mb-1">
                  {t.trainers.shift}
                </label>
                <input
                  id="st-shift"
                  type="text"
                  value={shiftEn}
                  onChange={(e) => setShiftEn(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs font-mono"
                />
              </div>
              <div>
                <label htmlFor="st-prayer" className="block text-xs font-medium mb-1">
                  {t.trainers.prayerBreak}
                </label>
                <input
                  id="st-prayer"
                  type="text"
                  value={prayerBreakTime}
                  onChange={(e) => setPrayerBreakTime(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs font-mono"
                />
              </div>
              <div>
                <label htmlFor="st-meal" className="block text-xs font-medium mb-1">
                  {shiftType === 'day' ? t.trainers.lunchBreak : t.trainers.dinnerBreak}
                </label>
                <input
                  id="st-meal"
                  type="text"
                  value={mealBreakTime}
                  onChange={(e) => setMealBreakTime(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs font-mono"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="st-spec-en" className="block text-xs font-medium mb-1">
                {t.trainers.specialty} (EN)
              </label>
              <input
                id="st-spec-en"
                type="text"
                value={specialtyEn}
                onChange={(e) => setSpecialtyEn(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label htmlFor="st-spec-ar" className="block text-xs font-medium mb-1">
                {t.trainers.specialty} (AR)
              </label>
              <input
                id="st-spec-ar"
                type="text"
                dir="rtl"
                value={specialtyAr}
                onChange={(e) => setSpecialtyAr(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
              />
              <ArabicSuggestHelper
                englishValue={specialtyEn}
                arabicValue={specialtyAr}
                onApply={setSpecialtyAr}
              />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="st-photo" className="block text-xs font-medium mb-1">
                {t.members.photoUrl}
              </label>
              <input
                id="st-photo"
                type="file"
                accept="image/*"
                onChange={handlePhotoUpload}
                className="w-full text-xs text-slate-500 file:me-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-medium file:bg-slate-100 dark:file:bg-slate-800 file:text-slate-700 dark:file:text-slate-200"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs"
            >
              {t.common.cancel}
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-[#00AEEF] text-[#090D14] text-xs font-semibold"
            >
              {t.common.save}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Professional Corporate Dual-Sided Staff / Trainer ID Card Studio (Zero Confidential HR Data) */}
      <ModalDialog
        open={Boolean(liveIdCardStaff)}
        onClose={() => setIdCardStaff(null)}
        title={t.trainers.officialBadge}
        maxWidth="max-w-4xl"
      >
        {liveIdCardStaff && (() => {
          const staffAge = calculateAgeFromDob(liveIdCardStaff.dob, TODAY_ISO);
          const { issuedOn, validThru } = computeActiveStaffIdDates({
            hireDate: liveIdCardStaff.hireDate,
            customValidThru: liveIdCardStaff.idCardValidThru,
            todayIso: TODAY_ISO,
          });
          const qrPayload = sanitizeStaffIdQrPayload(
            liveIdCardStaff,
            settings.gymNameEn,
            validThru
          );
          const isCr80 = idCardLayout === 'cr80-portrait';
          const showBack = idCardSides === 'both';
          const cardDir =
            idCardDocLang === 'ar'
              ? 'rtl'
              : idCardDocLang === 'en'
                ? 'ltr'
                : language === 'ar'
                  ? 'rtl'
                  : 'ltr';
          const showCardEn = idCardDocLang !== 'ar';
          const showCardAr = idCardDocLang !== 'en';
          const primaryCardAr =
            idCardDocLang === 'ar' || (idCardDocLang === 'bilingual' && language === 'ar');

          return (
            <div className="space-y-4">
              {/* Print Mode Controls */}
              <div className="no-print flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#090D14]">
                    <button
                      type="button"
                      onClick={() => setIdCardLayout('a4-id-sheet')}
                      data-testid="id-layout-a4-btn"
                      className={`px-2.5 py-1 rounded-md text-xs font-semibold ${
                        idCardLayout === 'a4-id-sheet'
                          ? 'bg-white dark:bg-[#1A2230] text-slate-900 dark:text-[#00D9F5] shadow-sm'
                          : 'text-slate-500'
                      }`}
                    >
                      {t.printStudio.a4Cutout}
                    </button>
                    <button
                      type="button"
                      onClick={() => setIdCardLayout('cr80-portrait')}
                      data-testid="id-layout-cr80-btn"
                      className={`px-2.5 py-1 rounded-md text-xs font-semibold ${
                        idCardLayout === 'cr80-portrait'
                          ? 'bg-white dark:bg-[#1A2230] text-slate-900 dark:text-[#00D9F5] shadow-sm'
                          : 'text-slate-500'
                      }`}
                    >
                      {t.printStudio.cr80Direct}
                    </button>
                  </div>

                  <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#090D14]">
                    <button
                      type="button"
                      onClick={() => setIdCardSides('both')}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium ${
                        idCardSides === 'both'
                          ? 'bg-white dark:bg-[#1A2230] text-slate-900 dark:text-[#00D9F5] shadow-sm'
                          : 'text-slate-500'
                      }`}
                    >
                      {t.printStudio.frontSide} + {t.printStudio.backSide}
                    </button>
                    <button
                      type="button"
                      onClick={() => setIdCardSides('front')}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium ${
                        idCardSides === 'front'
                          ? 'bg-white dark:bg-[#1A2230] text-slate-900 dark:text-[#00D9F5] shadow-sm'
                          : 'text-slate-500'
                      }`}
                    >
                      {t.printStudio.frontSide}
                    </button>
                  </div>

                  <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300">
                    <span>{t.printStudio.docLanguage}:</span>
                    <select
                      value={idCardDocLang}
                      onChange={(e) =>
                        setIdCardDocLang(e.target.value as 'bilingual' | 'en' | 'ar')
                      }
                      data-testid="staff-id-doc-lang-select"
                      className="rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#090D14] px-2 py-1 text-xs font-medium"
                    >
                      <option value="bilingual">{t.printStudio.bilingual}</option>
                      <option value="en">{t.printStudio.englishOnly}</option>
                      <option value="ar">{t.printStudio.arabicOnly}</option>
                    </select>
                  </label>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      const el = document.querySelector('[data-testid="staff-id-print-sheet"]') as HTMLElement | null;
                      if (!el) return;
                      try {
                        const saved = await downloadElementAsPdf(el, {
                          filename: `${liveIdCardStaff.staffCode}-ID-${settings.gymNameEn}`,
                          preset: isCr80 ? 'cr80-portrait' : 'a4-id-sheet',
                        });
                        toast.success(language === 'ar' ? `تم تنزيل ${saved}` : `Downloaded ${saved}`);
                      } catch {
                        toast.error(t.printStudio.pdfError);
                      }
                    }}
                    data-testid="download-staff-id-pdf-btn"
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#00AEEF] hover:bg-[#00D9F5] text-[#090D14] text-xs font-bold shadow-sm"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>{t.printStudio.downloadPdf}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const el = document.querySelector('[data-testid="staff-id-print-sheet"]') as HTMLElement | null;
                      printElementSafely(el, {
                        preset: isCr80 ? 'cr80-portrait' : 'a4-id-sheet',
                        title: `${liveIdCardStaff.staffCode}-ID-${settings.gymNameEn}`,
                        onBlockedPrintFallback: (saved) => {
                          toast.info(
                            language === 'ar'
                              ? `تم تنزيل ${saved} الجاهز للطباعة`
                              : `Print dialog blocked by preview frame — saved ${saved} instead.`
                          );
                        },
                        onError: () => toast.error(t.printStudio.pdfError),
                      });
                    }}
                    data-testid="print-staff-id-btn"
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#161D29] hover:border-[#00AEEF] text-slate-800 dark:text-slate-100 text-xs font-semibold"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    <span>{t.trainers.printIdCard}</span>
                  </button>
                </div>
              </div>

              {/* Printable Sheet Container */}
              <div
                dir={cardDir}
                data-testid="staff-id-print-sheet"
                className={`print-area ${isCr80 ? 'print-cr80-card' : ''}`}
              >
                {!isCr80 && (
                  <div className="hidden print:block text-center text-[10px] text-slate-500 mb-3 font-mono">
                    {settings.gymNameEn} · {liveIdCardStaff.staffCode} · {t.printStudio.cutGuide}
                  </div>
                )}

                <div
                  className={`flex flex-wrap items-stretch justify-center gap-5 ${
                    isCr80 ? 'flex-col items-center' : ''
                  }`}
                >
                  {/* ================= FRONT SIDE ================= */}
                  <div className="print-avoid-break flex flex-col items-center">
                    {!isCr80 && (
                      <div className="text-[10px] font-bold uppercase tracking-widest text-slate-400 mb-1.5">
                        {t.printStudio.frontSide}
                      </div>
                    )}
                    <div
                      data-testid="corporate-staff-id-card"
                      className={`cr80-card-face w-full max-w-[340px] sm:w-[340px] rounded-2xl overflow-hidden bg-white text-slate-900 shadow-lg flex flex-col justify-between ${
                        isCr80
                          ? 'border border-slate-300'
                          : 'border-2 border-dashed border-slate-400 p-1'
                      }`}
                    >
                      <div className="rounded-xl overflow-hidden border border-slate-300 bg-white flex flex-col h-full">
                        {/* Lanyard Slot & Corporate Brand Banner */}
                        <div className="bg-gradient-to-br from-[#0B1220] via-[#101B2E] to-[#0B1220] text-white px-4 pt-2.5 pb-3.5 relative border-b-4 border-[#00AEEF]">
                          <div className="mx-auto w-14 h-2 rounded-full bg-slate-800 border border-slate-600 mb-2.5" />
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0 flex-1">
                              <BrandLogo
                                src={settings.logoUrl}
                                alt={settings.gymNameEn}
                                backdrop={settings.logoBackdrop}
                                className="h-9 w-12 rounded-md shrink-0"
                                imgClassName="p-0.5"
                              />
                              <div className="min-w-0 flex-1">
                                {showCardEn && (
                                  <div className="text-[10.5px] font-extrabold tracking-wide uppercase leading-tight text-white">
                                    {settings.gymNameEn}
                                  </div>
                                )}
                                {showCardAr && (
                                  <div className="text-[10.5px] font-bold text-[#00D9F5] truncate leading-tight mt-0.5" dir="rtl">
                                    {settings.gymNameAr}
                                  </div>
                                )}
                                <div className="text-[8px] tracking-widest uppercase text-slate-400 truncate mt-0.5">
                                  {primaryCardAr ? 'بطاقة هوية موظف رسمية' : t.trainers.officialBadge}
                                </div>
                              </div>
                            </div>

                            {/* Prominent Staff Code Pill */}
                            <div
                              data-testid="staff-id-badge-code"
                              className="shrink-0 px-2 py-1 rounded-lg bg-[#00AEEF]/15 border border-[#00AEEF]/60 text-end"
                              dir="ltr"
                            >
                              <div className="text-[7.5px] font-bold uppercase tracking-wider text-slate-300 leading-none">
                                STAFF ID
                              </div>
                              <div className="text-[11px] font-mono font-extrabold text-[#00D9F5] tracking-wider leading-tight mt-0.5">
                                {liveIdCardStaff.staffCode}
                              </div>
                            </div>
                          </div>
                        </div>

                        {/* Employee Photo + Primary Identity */}
                        <div className="p-4 space-y-3 flex-1">
                          <div className="flex items-center gap-3.5 pb-3 border-b border-slate-200">
                            <div className="h-20 w-20 rounded-xl overflow-hidden border-2 border-[#00AEEF] ring-2 ring-[#00AEEF]/15 bg-slate-100 shrink-0 flex items-center justify-center">
                              {liveIdCardStaff.photoUrl ? (
                                <img
                                  src={liveIdCardStaff.photoUrl}
                                  alt={liveIdCardStaff.fullNameEn}
                                  className="h-full w-full object-cover"
                                />
                              ) : (
                                <span className="text-lg font-bold text-[#0077B6]">
                                  {liveIdCardStaff.fullNameEn
                                    .split(' ')
                                    .filter(Boolean)
                                    .slice(0, 2)
                                    .map((w) => w[0]?.toUpperCase())
                                    .join('')}
                                </span>
                              )}
                            </div>

                            <div className="min-w-0 flex-1">
                              {showCardEn && (
                                <div className="text-sm font-extrabold text-slate-950 leading-tight">
                                  {liveIdCardStaff.fullNameEn}
                                </div>
                              )}
                              {showCardAr && (
                                <div className="text-xs font-bold text-slate-700 mt-0.5" dir="rtl">
                                  {liveIdCardStaff.fullNameAr}
                                </div>
                              )}
                              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                                <span
                                  data-testid="staff-id-designation-badge"
                                  className="inline-flex items-center px-2 py-0.5 rounded bg-[#0B1220] text-[#00D9F5] text-[10px] font-bold uppercase tracking-wide"
                                >
                                  {liveIdCardStaff.role}
                                </span>
                              </div>
                              {(primaryCardAr ? liveIdCardStaff.specialtyAr : liveIdCardStaff.specialtyEn) && (
                                <div className="text-[10px] text-slate-600 font-medium mt-1 leading-snug">
                                  {primaryCardAr
                                    ? liveIdCardStaff.specialtyAr
                                    : liveIdCardStaff.specialtyEn}
                                </div>
                              )}
                            </div>
                          </div>

                          {/* Public Corporate ID Fields ONLY (No Salary / No Civil ID) */}
                          <div className="grid grid-cols-2 gap-2 text-[11px]">
                            <div className="p-2 rounded-lg bg-slate-50 border border-slate-200/90">
                              <div className="text-[9px] uppercase tracking-wide text-slate-500 font-semibold">
                                {primaryCardAr ? 'العمر' : 'Age'}
                              </div>
                              <div className="font-bold text-slate-950 mt-0.5 tabular-nums">
                                {staffAge !== null
                                  ? `${staffAge} ${primaryCardAr ? 'سنة' : 'yrs'}`
                                  : '—'}
                              </div>
                            </div>

                            <div className="p-2 rounded-lg bg-slate-50 border border-slate-200/90">
                              <div className="text-[9px] uppercase tracking-wide text-slate-500 font-semibold">
                                {primaryCardAr ? 'الجنسية' : 'Nationality'}
                              </div>
                              <div className="font-bold text-slate-950 mt-0.5 truncate">
                                {liveIdCardStaff.nationality}
                              </div>
                            </div>

                            <div className="p-2 rounded-lg bg-slate-50 border border-slate-200/90">
                              <div className="text-[9px] uppercase tracking-wide text-slate-500 font-semibold flex items-center gap-1">
                                <Phone className="h-2.5 w-2.5 text-[#00AEEF]" />
                                <span>{primaryCardAr ? 'الهاتف' : 'Phone'}</span>
                              </div>
                              <div className="font-mono font-bold text-slate-950 mt-0.5" dir="ltr">
                                {liveIdCardStaff.phone}
                              </div>
                            </div>

                            <div className="p-2 rounded-lg bg-amber-50/90 border border-amber-300">
                              <div className="text-[9px] uppercase tracking-wide text-amber-900 font-semibold flex items-center gap-1">
                                <ShieldAlert className="h-2.5 w-2.5 text-amber-600" />
                                <span>{primaryCardAr ? 'الطوارئ' : 'Emergency'}</span>
                              </div>
                              <div className="font-mono font-bold text-amber-950 mt-0.5" dir="ltr">
                                {liveIdCardStaff.emergencyContact || liveIdCardStaff.phone}
                              </div>
                            </div>

                            <div className="col-span-2 p-2 rounded-lg bg-slate-50 border border-slate-200/90">
                              <div className="text-[9px] uppercase tracking-wide text-slate-500 font-semibold flex items-center gap-1">
                                <MapPin className="h-2.5 w-2.5 text-[#00AEEF]" />
                                <span>{primaryCardAr ? 'العنوان' : 'Address'}</span>
                              </div>
                              <div className="font-semibold text-slate-950 mt-0.5">
                                {liveIdCardStaff.address || settings.addressEn || 'Kuwait'}
                              </div>
                            </div>
                          </div>
                        </div>

                        {/* Front Footer Strip */}
                        <div className="px-4 py-2 bg-[#0B1220] text-white flex items-center justify-between gap-3 text-[9px] font-mono">
                          <span className="text-[#00D9F5] font-bold uppercase tracking-wider truncate">
                            {primaryCardAr ? 'موظف معتمد بالنادي' : 'Authorized Club Personnel'}
                          </span>
                          <span
                            data-testid="staff-id-front-valid-thru"
                            className="text-slate-300 shrink-0 whitespace-nowrap"
                            dir="ltr"
                          >
                            {primaryCardAr ? 'صالحة حتى' : 'VALID THRU'}: {validThru}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* ================= BACK SIDE ================= */}
                  {showBack && (
                    <div
                      className={`print-avoid-break flex flex-col items-center ${
                        isCr80 ? 'print-page-break' : ''
                      }`}
                    >
                      {!isCr80 && (
                        <div className="text-[10px] font-bold uppercase tracking-widest text-slate-400 mb-1.5">
                          {t.printStudio.backSide}
                        </div>
                      )}
                      <div
                        data-testid="corporate-staff-id-back"
                        className={`cr80-card-face w-full max-w-[340px] sm:w-[340px] rounded-2xl overflow-hidden bg-white text-slate-900 shadow-lg flex flex-col justify-between ${
                          isCr80
                            ? 'border border-slate-300'
                            : 'border-2 border-dashed border-slate-400 p-1'
                        }`}
                      >
                        <div className="rounded-xl overflow-hidden border border-slate-300 bg-white flex flex-col h-full justify-between">
                          {/* Back Magnetic / Header Strip */}
                          <div className="bg-[#0B1220] text-white px-4 py-3 border-b-2 border-[#00AEEF] flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-[10px] font-bold tracking-widest uppercase text-[#00D9F5] truncate">
                                {primaryCardAr ? settings.gymNameAr : settings.gymNameEn}
                              </div>
                              <div className="text-[9px] font-mono text-slate-400" dir="ltr">
                                CR: {settings.crNumber}
                              </div>
                            </div>
                            <span
                              dir="ltr"
                              className="px-2 py-0.5 rounded bg-[#00AEEF]/15 border border-[#00AEEF]/50 font-mono text-[10px] font-extrabold text-[#00D9F5] shrink-0"
                            >
                              {liveIdCardStaff.staffCode}
                            </span>
                          </div>

                          <div className="p-4 space-y-3 flex-1 flex flex-col justify-between">
                            {/* Shift & Validity Block (No Salary) */}
                            <div className="space-y-2 text-[10.5px]">
                              <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
                                <span className="text-slate-500 font-semibold uppercase text-[9.5px]">
                                  {primaryCardAr ? 'نظام الوردية' : 'Shift Schedule'}
                                </span>
                                <span className="font-bold text-slate-950">
                                  {liveIdCardStaff.shiftType === 'day'
                                    ? primaryCardAr
                                      ? 'صباحية'
                                      : 'Day Shift'
                                    : primaryCardAr
                                      ? 'مسائية'
                                      : 'Night Shift'}{' '}
                                  ·{' '}
                                  <span className="font-mono" dir="ltr">
                                    {primaryCardAr
                                      ? liveIdCardStaff.shiftAr
                                      : liveIdCardStaff.shiftEn}
                                  </span>
                                </span>
                              </div>

                              <div className="grid grid-cols-2 gap-2">
                                <div className="p-2 rounded-lg bg-slate-50 border border-slate-200">
                                  <div className="text-[9px] uppercase text-slate-500">
                                    {primaryCardAr ? 'تاريخ الإصدار' : 'Issued On'}
                                  </div>
                                  <div className="font-mono font-bold text-slate-950 mt-0.5" dir="ltr">
                                    {issuedOn}
                                  </div>
                                </div>
                                <div className="p-2 rounded-lg bg-slate-50 border border-slate-200">
                                  <div className="text-[9px] uppercase text-slate-500">
                                    {primaryCardAr ? 'صالحة حتى' : 'Valid Thru'}
                                  </div>
                                  <div
                                    data-testid="staff-id-back-valid-thru"
                                    className="font-mono font-bold text-[#0077B6] mt-0.5"
                                    dir="ltr"
                                  >
                                    {validThru}
                                  </div>
                                </div>
                              </div>
                            </div>

                            {/* QR Verification & Signatory */}
                            <div className="py-2.5 border-y border-dashed border-slate-300 flex items-center justify-between gap-3">
                              <div className="space-y-1.5 flex-1">
                                <div className="text-[9.5px] uppercase tracking-wider text-slate-500">
                                  {primaryCardAr ? 'التوقيع المعتمد' : 'Authorized Signatory'}
                                </div>
                                <div className="pt-1 border-t border-slate-400 text-xs font-bold text-slate-950">
                                  {settings.signatureName}
                                </div>
                                {settings.showStamp && (
                                  <div className="inline-block px-2 py-0.5 border-2 border-[#0077B6] text-[#0077B6] font-mono text-[8.5px] font-extrabold uppercase tracking-wider rounded">
                                    {settings.stampLabel}
                                  </div>
                                )}
                              </div>

                              <div className="flex flex-col items-center p-1.5 rounded-lg border border-slate-200 bg-white shrink-0">
                                <QRCodeSVG value={qrPayload} size={74} />
                              </div>
                            </div>

                            {/* Return Policy & Club Address */}
                            <div className="space-y-1 text-[9.5px] text-slate-600 leading-relaxed">
                              <div className="font-medium text-slate-800">
                                {formatLostCardNotice(
                                  settings.gymNameEn,
                                  settings.gymNameAr,
                                  idCardDocLang === 'ar'
                                    ? 'ar'
                                    : idCardDocLang === 'en'
                                      ? 'en'
                                      : language
                                )}
                              </div>
                              <div>
                                {primaryCardAr ? settings.addressAr : settings.addressEn}
                              </div>
                              <div className="font-mono font-semibold text-slate-900" dir="ltr">
                                {settings.phone} · {settings.website}
                              </div>
                            </div>
                          </div>

                          <div className="h-2 w-full bg-[#00AEEF]" />
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })()}
      </ModalDialog>

      {/* Remove / Quit Staff Confirmation Modal */}
      <ModalDialog
        open={Boolean(removeTarget)}
        onClose={() => setRemoveTarget(null)}
        title={t.trainers.confirmRemove}
        maxWidth="max-w-md"
      >
        {removeTarget && (
          <div className="space-y-4">
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              {t.trainers.confirmRemoveDesc}
            </p>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#090D14] p-3 flex items-center gap-3">
              <Avatar
                src={removeTarget.photoUrl}
                name={language === 'ar' ? removeTarget.fullNameAr : removeTarget.fullNameEn}
                size="sm"
              />
              <div className="text-xs">
                <div className="font-bold">
                  {language === 'ar' ? removeTarget.fullNameAr : removeTarget.fullNameEn}
                </div>
                <div className="font-mono text-[11px] text-[#00AEEF]">
                  {removeTarget.role}
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setRemoveTarget(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs"
              >
                {t.common.cancel}
              </button>
              <button
                type="button"
                data-testid="confirm-remove-staff-btn"
                onClick={() => {
                  removeStaff(removeTarget.id);
                  toast.success(
                    language === 'ar'
                      ? `تم حذف ${removeTarget.fullNameAr}`
                      : `Removed ${removeTarget.fullNameEn}`
                  );
                  setRemoveTarget(null);
                }}
                className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold"
              >
                {t.trainers.removeStaff}
              </button>
            </div>
          </div>
        )}
      </ModalDialog>

      {/* Edit Staff Attendance & Breaks Modal */}
      <ModalDialog
        open={Boolean(editingStaffAtt)}
        onClose={() => setEditingStaffAtt(null)}
        title={t.trainers.editAttendance}
        maxWidth="max-w-md"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!editingStaffAtt) return;
            updateStaffAttendance(editingStaffAtt.id, {
              loginTime: attLoginTime.trim() || editingStaffAtt.loginTime,
              logoutTime: attLogoutTime.trim() || undefined,
              prayerBreakStart: attPrayerStart.trim() || undefined,
              prayerBreakEnd: attPrayerEnd.trim() || undefined,
              mealBreakStart: attMealStart.trim() || undefined,
              mealBreakEnd: attMealEnd.trim() || undefined,
            });
            toast.success(t.trainers.editAttendance);
            setEditingStaffAtt(null);
          }}
          className="space-y-4"
        >
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="st-att-in" className="block text-xs font-medium mb-1">
                {t.trainers.loginTime}
              </label>
              <input
                id="st-att-in"
                type="text"
                value={attLoginTime}
                onChange={(e) => setAttLoginTime(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs font-mono"
              />
            </div>
            <div>
              <label htmlFor="st-att-out" className="block text-xs font-medium mb-1">
                {t.trainers.logoutTime}
              </label>
              <input
                id="st-att-out"
                type="text"
                placeholder="16:00"
                value={attLogoutTime}
                onChange={(e) => setAttLogoutTime(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs font-mono"
              />
            </div>
            <div>
              <label htmlFor="st-att-p-start" className="block text-xs font-medium mb-1">
                {t.trainers.prayerBreak} ({t.trainers.startBreak})
              </label>
              <input
                id="st-att-p-start"
                type="text"
                placeholder="12:00"
                value={attPrayerStart}
                onChange={(e) => setAttPrayerStart(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs font-mono"
              />
            </div>
            <div>
              <label htmlFor="st-att-p-end" className="block text-xs font-medium mb-1">
                {t.trainers.prayerBreak} ({t.trainers.endBreak})
              </label>
              <input
                id="st-att-p-end"
                type="text"
                placeholder="12:20"
                value={attPrayerEnd}
                onChange={(e) => setAttPrayerEnd(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs font-mono"
              />
            </div>
            <div>
              <label htmlFor="st-att-m-start" className="block text-xs font-medium mb-1">
                {t.trainers.lunchBreak} ({t.trainers.startBreak})
              </label>
              <input
                id="st-att-m-start"
                type="text"
                placeholder="13:00"
                value={attMealStart}
                onChange={(e) => setAttMealStart(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs font-mono"
              />
            </div>
            <div>
              <label htmlFor="st-att-m-end" className="block text-xs font-medium mb-1">
                {t.trainers.lunchBreak} ({t.trainers.endBreak})
              </label>
              <input
                id="st-att-m-end"
                type="text"
                placeholder="13:45"
                value={attMealEnd}
                onChange={(e) => setAttMealEnd(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs font-mono"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setEditingStaffAtt(null)}
              className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs"
            >
              {t.common.cancel}
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 rounded-xl bg-[#00AEEF] text-[#090D14] text-xs font-semibold"
            >
              {t.common.save}
            </button>
          </div>
        </form>
      </ModalDialog>

      <ConfirmModal
        open={Boolean(confirmCancelAtt)}
        onClose={() => setConfirmCancelAtt(null)}
        onConfirm={() => {
          if (!confirmCancelAtt) return;
          cancelStaffAttendance(confirmCancelAtt.id);
          toast.info(t.trainers.cancelAttendance);
        }}
        title={t.common.confirmCancelTitle}
        description={t.common.confirmCancelDesc}
        confirmLabel={t.trainers.cancelAttendance}
        cancelLabel={t.common.close}
        tone="warning"
        confirmTestId="confirm-cancel-staff-att-btn"
      />

      <ConfirmModal
        open={Boolean(confirmDeleteAtt)}
        onClose={() => setConfirmDeleteAtt(null)}
        onConfirm={() => {
          if (!confirmDeleteAtt) return;
          deleteStaffAttendance(confirmDeleteAtt.id);
          toast.success(t.trainers.deleteAttendance);
        }}
        title={t.common.confirmDeleteTitle}
        description={t.common.confirmDeleteDesc}
        confirmLabel={t.trainers.deleteAttendance}
        cancelLabel={t.common.cancel}
        tone="danger"
        confirmTestId="confirm-delete-staff-att-btn"
      />
    </div>
  );
}
