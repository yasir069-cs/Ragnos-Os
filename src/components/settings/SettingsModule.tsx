import React, { useEffect, useState } from 'react';
import {
  Archive,
  CreditCard,
  Edit3,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Plus,
  Power,
  RotateCcw,
  Save,
  ShieldAlert,
  Trash2,
  Upload,
  UserPlus,
} from 'lucide-react';
import { toast } from 'sonner';
import { GYM_LOGO_PATH } from '../../data/mockData';
import { getTranslations } from '../../i18n/translations';
import {
  resolveGymDisplayName,
  resolveLogoBackdrop,
  syncDerivedBrandingFields,
} from '../../lib/branding';
import { isValidKuwaitPhone } from '../../lib/gymCalculations';
import {
  canManagePaymentMethods,
  isPaymentMethodReferencedByReceipts,
} from '../../lib/modules4to10';
import { type RoleCapabilityKey, useRagnosStore } from '../../stores/useRagnosStore';
import type {
  NavSection,
  PaymentMethod,
  PaymentMethodConfig,
  ReceiptFormat,
  SystemUser,
  UserRole,
} from '../../types/ragnos';
import { ArabicSuggestHelper } from '../shared/ArabicSuggestHelper';
import { BrandLogo } from '../shared/BrandLogo';
import { KuwaitPhoneInput } from '../shared/KuwaitInputs';
import { ModalDialog, StatusText } from '../shared/UiPrimitives';

function isSafeImageSource(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith('/assets/')) return true;
  if (/^https?:\/\/[^\s]+$/i.test(trimmed)) return true;
  if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) return true;
  return false;
}

const ALL_SECTIONS: NavSection[] = [
  'dashboard',
  'members',
  'plans',
  'billing',
  'attendance',
  'personal_training',
  'lockers',
  'academy',
  'visitors',
  'trainers',
  'inventory',
  'reports',
  'activity_logs',
  'settings',
  'support',
];

const ALL_ROLES: UserRole[] = ['master_key', 'admin', 'manager', 'reception', 'trainer'];

const CAPABILITIES: RoleCapabilityKey[] = [
  'canViewRevenue',
  'canViewUnmaskedCivilId',
  'canViewFinancialNotifications',
  'canViewStockAlerts',
];

export function SettingsModule() {
  const {
    language,
    auth,
    settings,
    systemUsers,
    rolePermissions,
    paymentMethods,
    receipts,
    updateSettings,
    addSystemUser,
    changeOwnPassword,
    updateSystemUserPassword,
    updateSystemUserRole,
    removeSystemUser,
    toggleSystemUserActive,
    toggleRoleSectionPermission,
    toggleRoleCapabilityPermission,
    savePaymentMethod,
    togglePaymentMethodEnabled,
    removeOrArchivePaymentMethod,
  } = useRagnosStore();
  const t = getTranslations(language);
  const canEditPayments = canManagePaymentMethods(auth.role);

  const [tab, setTab] = useState<'profile' | 'receipt' | 'ramadan' | 'payments' | 'users'>('profile');
  const [form, setForm] = useState(settings);

  // Payment Method modal state (Module 7 — Admin & Owner only)
  const [pmModalOpen, setPmModalOpen] = useState(false);
  const [editingPm, setEditingPm] = useState<PaymentMethodConfig | null>(null);
  const [pmNameEn, setPmNameEn] = useState('');
  const [pmNameAr, setPmNameAr] = useState('');
  const [pmChannel, setPmChannel] = useState<Exclude<PaymentMethod, 'split'>>('knet');
  const [pmAllowedRoles, setPmAllowedRoles] = useState<UserRole[]>(['master_key', 'admin', 'manager', 'reception']);
  const [pmAllowedUserIds, setPmAllowedUserIds] = useState<string[]>([]);
  const [pmEnabled, setPmEnabled] = useState(true);
  const [savingPm, setSavingPm] = useState(false);

  const openAddPaymentMethod = () => {
    setEditingPm(null);
    setPmNameEn('');
    setPmNameAr('');
    setPmChannel('knet');
    setPmAllowedRoles(['master_key', 'admin', 'manager', 'reception']);
    setPmAllowedUserIds([]);
    setPmEnabled(true);
    setPmModalOpen(true);
  };

  const openEditPaymentMethod = (pm: PaymentMethodConfig) => {
    setEditingPm(pm);
    setPmNameEn(pm.nameEn);
    setPmNameAr(pm.nameAr);
    setPmChannel(pm.channelBucket);
    setPmAllowedRoles([...pm.allowedRoles]);
    setPmAllowedUserIds([...pm.allowedUserIds]);
    setPmEnabled(pm.enabled);
    setPmModalOpen(true);
  };

  const handleSavePaymentMethod = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pmNameEn.trim()) {
      toast.error(language === 'ar' ? 'يرجى إدخال اسم وسيلة الدفع' : 'Enter payment method name.');
      return;
    }
    setSavingPm(true);
    try {
      const res = await savePaymentMethod({
        id: editingPm?.id,
        code:
          editingPm?.code ??
          (pmNameEn
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '_')
            .replace(/^_|_$/g, '') ||
            pmChannel),
        nameEn: pmNameEn.trim(),
        nameAr: pmNameAr.trim() || pmNameEn.trim(),
        channelBucket: pmChannel,
        enabled: pmEnabled,
        archived: editingPm?.archived ?? false,
        allowedRoles: pmAllowedRoles,
        allowedUserIds: pmAllowedUserIds,
        createdAt: editingPm?.createdAt,
      });
      if (!res.ok) {
        toast.error(res.error || 'Could not save payment method');
        return;
      }
      toast.success(
        editingPm
          ? language === 'ar'
            ? 'تم تحديث وسيلة الدفع'
            : `Updated payment method: ${pmNameEn.trim()}`
          : language === 'ar'
            ? 'تمت إضافة وسيلة الدفع'
            : `Added payment method: ${pmNameEn.trim()}`
      );
      setPmModalOpen(false);
    } finally {
      setSavingPm(false);
    }
  };

  useEffect(() => {
    setForm(settings);
  }, [settings]);

  const applyBrandPatch = (patch: Partial<typeof form>) => {
    setForm((prev) => syncDerivedBrandingFields(prev, patch));
  };

  // Add System User modal state
  const [userModalOpen, setUserModalOpen] = useState(false);
  const [newFullNameEn, setNewFullNameEn] = useState('');
  const [newFullNameAr, setNewFullNameAr] = useState('');
  const [newUsername, setNewUsername] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [newUserPhone, setNewUserPhone] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('reception');
  const [newUserActive, setNewUserActive] = useState(true);
  const [userFormError, setUserFormError] = useState('');
  const [savingUser, setSavingUser] = useState(false);

  // Own password change & Admin reset password state
  const [ownCurrentPw, setOwnCurrentPw] = useState('');
  const [ownNewPw, setOwnNewPw] = useState('');
  const [changingOwnPw, setChangingOwnPw] = useState(false);
  const [resetTargetUser, setResetTargetUser] = useState<SystemUser | null>(null);
  const [resetPwValue, setResetPwValue] = useState('');
  const [savingResetPw, setSavingResetPw] = useState(false);

  const openAddUserModal = () => {
    setNewFullNameEn('');
    setNewFullNameAr('');
    setNewUsername('');
    setNewPassword('');
    setShowNewPassword(false);
    setNewUserPhone('');
    setNewRole('reception');
    setNewUserActive(true);
    setUserFormError('');
    setUserModalOpen(true);
  };

  const handleAddUserSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setUserFormError('');
    if (!newFullNameEn.trim() || !newUsername.trim() || newPassword.trim().length < 8) {
      setUserFormError(
        newPassword.trim().length < 8
          ? t.settings.min8CharsPassword
          : language === 'ar'
            ? 'يرجى إدخال الاسم واسم المستخدم وكلمة المرور'
            : 'Enter full name, username/email, and password.'
      );
      return;
    }
    if (newUserPhone.trim() !== '' && !isValidKuwaitPhone(newUserPhone)) {
      setUserFormError(
        language === 'ar'
          ? 'رقم الهاتف الكويتي يجب أن يتكون من ٨ أرقام بعد +965'
          : 'Kuwait phone number must be exactly 8 digits after +965.'
      );
      return;
    }
    setSavingUser(true);
    try {
      const res = await addSystemUser({
        username: newUsername,
        fullNameEn: newFullNameEn,
        fullNameAr: newFullNameAr,
        phone: newUserPhone || undefined,
        password: newPassword,
        role: newRole,
        active: newUserActive,
      });
      if (!res.ok) {
        setUserFormError(
          res.error === 'USERNAME_EXISTS'
            ? t.settings.usernameExists
            : res.error === 'PASSWORD_TOO_SHORT'
              ? t.settings.min8CharsPassword
              : language === 'ar'
                ? 'يرجى التحقق من البيانات المدخلة'
                : 'Please verify the entered details.'
        );
        return;
      }
      toast.success(`${t.settings.userCreated}: ${res.user?.username}`);
      setUserModalOpen(false);
    } finally {
      setSavingUser(false);
    }
  };

  const handleOwnPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ownCurrentPw || ownNewPw.trim().length < 8) {
      toast.error(t.settings.min8CharsPassword);
      return;
    }
    setChangingOwnPw(true);
    try {
      const res = await changeOwnPassword(ownCurrentPw, ownNewPw.trim());
      if (!res.ok) {
        toast.error(
          res.error === 'PASSWORD_TOO_SHORT' || res.error === 'WEAK_PASSWORD'
            ? t.settings.min8CharsPassword
            : t.login.invalidCreds
        );
        return;
      }
      toast.success(t.settings.passwordUpdated);
      setOwnCurrentPw('');
      setOwnNewPw('');
    } finally {
      setChangingOwnPw(false);
    }
  };

  const handleResetPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTargetUser || resetPwValue.trim().length < 8) {
      toast.error(t.settings.min8CharsPassword);
      return;
    }
    setSavingResetPw(true);
    try {
      const res = await updateSystemUserPassword(resetTargetUser.id, resetPwValue.trim());
      if (!res.ok) {
        toast.error(t.settings.min8CharsPassword);
        return;
      }
      toast.success(`${t.settings.passwordUpdated} (${resetTargetUser.username})`);
      setResetTargetUser(null);
      setResetPwValue('');
    } finally {
      setSavingResetPw(false);
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.gymNameEn.trim()) {
      toast.error(
        language === 'ar' ? 'يرجى إدخال اسم النادي' : 'Please enter the Gym Name (EN).'
      );
      return;
    }
    if (!isSafeImageSource(form.logoUrl)) {
      toast.error(t.settings.invalidImageFile);
      return;
    }
    updateSettings(form);
    toast.success(
      language === 'ar'
        ? 'تم حفظ الإعدادات وتحديث الاسم والشعار في الترويسة والفواتير وملفات PDF'
        : 'Settings saved. Club name & logo updated across header, bills, A4/80mm receipts & PDFs.'
    );
  };

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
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
      if (typeof reader.result === 'string' && isSafeImageSource(reader.result)) {
        applyBrandPatch({ logoUrl: reader.result });
      } else {
        toast.error(t.settings.invalidImageFile);
      }
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold tracking-tight">{t.settings.title}</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          {t.settings.snapshotHint}
        </p>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-1.5 p-1 rounded-xl bg-slate-200/70 dark:bg-[#0E1116] w-full sm:w-fit">
        {(
          [
            ['profile', t.settings.gymProfile],
            ['receipt', t.settings.receiptConfig],
            ['ramadan', t.settings.ramadanConfig],
            ...(canEditPayments
              ? ([['payments', language === 'ar' ? 'وسائل الدفع' : 'Payment Methods']] as const)
              : []),
            ['users', t.settings.usersRoles],
          ] as ReadonlyArray<readonly ['profile' | 'receipt' | 'ramadan' | 'payments' | 'users', string]>
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            data-testid={`settings-tab-${id}`}
            onClick={() => setTab(id)}
            className={`px-3.5 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
              tab === id
                ? 'bg-white dark:bg-[#1A2230] text-slate-900 dark:text-[#00D9F5] shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'payments' && canEditPayments ? (
        <div className="space-y-4" data-testid="settings-payment-methods-panel">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11161F] overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold flex items-center gap-2">
                  <CreditCard className="h-4 w-4 text-[#00AEEF]" />
                  <span>{language === 'ar' ? 'إدارة وسائل الدفع وصلاحيات الموظفين' : 'Payment Methods & Staff Access'}</span>
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {language === 'ar'
                    ? 'متاح للمدير العام والمالك فقط. لا يظهر للموظف في شاشات التحصيل إلا الوسائل المفعّلة والمسموحة لدوره أو حسابه. الوسائل المرتبطة بإيصالات سابقة تُؤرشف لحماية السجل.'
                    : 'Admin & Owner only. Staff only see enabled methods allowed for their role or user account across all payment flows. Methods referenced by receipts are archived to protect history.'}
                </p>
              </div>
              <button
                type="button"
                onClick={openAddPaymentMethod}
                data-testid="add-payment-method-btn"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#00AEEF] hover:bg-[#00D9F5] text-[#090D14] text-xs font-semibold whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{language === 'ar' ? 'إضافة وسيلة دفع' : 'Add Payment Method'}</span>
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-start border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-[#0E1116]">
                    <th className="py-3 px-4 text-start">{language === 'ar' ? 'الاسم' : 'Method Name'}</th>
                    <th className="py-3 px-4 text-start">{language === 'ar' ? 'القناة المحاسبية' : 'Accounting Channel'}</th>
                    <th className="py-3 px-4 text-start">{language === 'ar' ? 'الأدوار المسموحة' : 'Allowed Roles'}</th>
                    <th className="py-3 px-4 text-start">{language === 'ar' ? 'موظفون محددون' : 'Specific Staff'}</th>
                    <th className="py-3 px-4 text-start">{t.common.status}</th>
                    <th className="py-3 px-4 text-end">{t.common.actions}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800/80 text-xs">
                  {paymentMethods.map((pm) => {
                    const referenced = isPaymentMethodReferencedByReceipts(pm, receipts);
                    return (
                      <tr key={pm.id} data-testid={`payment-method-row-${pm.id}`}>
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900 dark:text-white">{pm.nameEn}</div>
                          <div className="text-[11px] text-slate-500" dir="rtl">
                            {pm.nameAr}
                          </div>
                        </td>
                        <td className="py-3 px-4 font-mono uppercase text-[11px] text-slate-600 dark:text-slate-300">
                          {pm.channelBucket.replace('_', ' ')}
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex flex-wrap gap-1">
                            {pm.allowedRoles.length === 0 ? (
                              <span className="text-[11px] text-slate-400">
                                {language === 'ar' ? 'لا يوجد دور محدد' : 'None (staff-only)'}
                              </span>
                            ) : (
                              pm.allowedRoles.map((r) => (
                                <span
                                  key={r}
                                  className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-medium"
                                >
                                  {t.roles[r]}
                                </span>
                              ))
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-[11px] text-slate-500 dark:text-slate-400">
                          {pm.allowedUserIds.length === 0
                            ? '—'
                            : pm.allowedUserIds
                                .map((uid) => {
                                  const u = systemUsers.find((su) => su.id === uid);
                                  return u ? (language === 'ar' ? u.fullNameAr : u.fullNameEn) : uid;
                                })
                                .join(', ')}
                        </td>
                        <td className="py-3 px-4">
                          <StatusText
                            status={
                              pm.archived ? 'neutral' : pm.enabled ? 'success' : 'warning'
                            }
                            label={
                              pm.archived
                                ? language === 'ar'
                                  ? 'مؤرشف'
                                  : 'Archived'
                                : pm.enabled
                                  ? t.common.active
                                  : language === 'ar'
                                    ? 'معطّل'
                                    : 'Disabled'
                            }
                          />
                        </td>
                        <td className="py-3 px-4 text-end">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditPaymentMethod(pm)}
                              data-testid={`edit-pm-${pm.id}`}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-[#00D9F5] text-[11px]"
                            >
                              <Edit3 className="h-3 w-3" />
                              <span>{t.common.edit}</span>
                            </button>
                            {!pm.archived && (
                              <button
                                type="button"
                                onClick={async () => {
                                  const res = await togglePaymentMethodEnabled(pm.id);
                                  if (res.ok) {
                                    toast.success(
                                      pm.enabled
                                        ? language === 'ar'
                                          ? 'تم تعطيل وسيلة الدفع'
                                          : `Disabled ${pm.nameEn}`
                                        : language === 'ar'
                                          ? 'تم تفعيل وسيلة الدفع'
                                          : `Enabled ${pm.nameEn}`
                                    );
                                  }
                                }}
                                data-testid={`toggle-pm-${pm.id}`}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px]"
                              >
                                <Power className="h-3 w-3" />
                                <span>
                                  {pm.enabled
                                    ? language === 'ar'
                                      ? 'تعطيل'
                                      : 'Disable'
                                    : language === 'ar'
                                      ? 'تفعيل'
                                      : 'Enable'}
                                </span>
                              </button>
                            )}
                            {!pm.archived && (
                              <button
                                type="button"
                                onClick={async () => {
                                  const res = await removeOrArchivePaymentMethod(pm.id);
                                  if (res.ok) {
                                    toast.info(
                                      res.archived
                                        ? language === 'ar'
                                          ? `تمت أرشفة ${pm.nameAr} للحفاظ على سجل الإيصالات`
                                          : `Archived ${pm.nameEn} to preserve historical receipts.`
                                        : language === 'ar'
                                          ? `تم حذف ${pm.nameAr}`
                                          : `Deleted ${pm.nameEn}`
                                    );
                                  }
                                }}
                                data-testid={`delete-pm-${pm.id}`}
                                title={referenced ? 'Archive (in use by receipts)' : 'Delete'}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 text-[11px]"
                              >
                                {referenced ? (
                                  <>
                                    <Archive className="h-3 w-3" />
                                    <span>{language === 'ar' ? 'أرشفة' : 'Archive'}</span>
                                  </>
                                ) : (
                                  <>
                                    <Trash2 className="h-3 w-3" />
                                    <span>{t.common.delete}</span>
                                  </>
                                )}
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : tab !== 'users' ? (
        <form
          onSubmit={handleSave}
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11161F] p-4 sm:p-6 space-y-5"
        >
          {tab === 'profile' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Live Brand Identity Preview Banner */}
              <div className="sm:col-span-2 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] p-4 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3.5 min-w-0 flex-1">
                  <BrandLogo
                    src={form.logoUrl}
                    alt={resolveGymDisplayName(form, language)}
                    backdrop={resolveLogoBackdrop(form)}
                    className="h-14 w-24 rounded-xl shadow-sm"
                    imgClassName="p-1.5"
                    initialsClassName="text-base"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-[#00AEEF]">
                      {language === 'ar'
                        ? 'معاينة الترويسة والفواتير الحية'
                        : 'Live Header, Invoice & Receipt Identity Preview'}
                    </div>
                    <div className="text-base font-extrabold text-slate-900 dark:text-white truncate mt-0.5">
                      {form.gymNameEn || '—'}
                    </div>
                    <div className="text-xs font-semibold text-slate-600 dark:text-slate-300 truncate" dir="rtl">
                      {form.gymNameAr || '—'}
                    </div>
                  </div>
                </div>
                <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 text-end shrink-0">
                  <div>{form.stampLabel}</div>
                  <div dir="ltr">{form.phone}</div>
                </div>
              </div>

              <div>
                <label htmlFor="s-name-en" className="block text-xs font-medium mb-1">
                  {t.settings.gymNameEn}
                </label>
                <input
                  id="s-name-en"
                  type="text"
                  required
                  value={form.gymNameEn}
                  onChange={(e) => applyBrandPatch({ gymNameEn: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label htmlFor="s-name-ar" className="block text-xs font-medium mb-1">
                  {t.settings.gymNameAr}
                </label>
                <input
                  id="s-name-ar"
                  type="text"
                  dir="rtl"
                  value={form.gymNameAr}
                  onChange={(e) => applyBrandPatch({ gymNameAr: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
                />
                <ArabicSuggestHelper
                  englishValue={form.gymNameEn}
                  arabicValue={form.gymNameAr}
                  onApply={(val) => applyBrandPatch({ gymNameAr: val })}
                />
              </div>
              <div>
                <label htmlFor="s-tag-en" className="block text-xs font-medium mb-1">
                  {t.settings.taglineEn}
                </label>
                <input
                  id="s-tag-en"
                  type="text"
                  value={form.taglineEn}
                  onChange={(e) => setForm({ ...form, taglineEn: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label htmlFor="s-tag-ar" className="block text-xs font-medium mb-1">
                  {t.settings.taglineAr}
                </label>
                <input
                  id="s-tag-ar"
                  type="text"
                  dir="rtl"
                  value={form.taglineAr}
                  onChange={(e) => setForm({ ...form, taglineAr: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label htmlFor="s-addr-en" className="block text-xs font-medium mb-1">
                  {t.members.address} (EN)
                </label>
                <input
                  id="s-addr-en"
                  type="text"
                  value={form.addressEn}
                  onChange={(e) => setForm({ ...form, addressEn: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label htmlFor="s-addr-ar" className="block text-xs font-medium mb-1">
                  {t.members.address} (AR)
                </label>
                <input
                  id="s-addr-ar"
                  type="text"
                  dir="rtl"
                  value={form.addressAr}
                  onChange={(e) => setForm({ ...form, addressAr: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
                />
                <ArabicSuggestHelper
                  englishValue={form.addressEn}
                  arabicValue={form.addressAr}
                  onApply={(val) => setForm({ ...form, addressAr: val })}
                />
              </div>
              <div>
                <label htmlFor="s-phone" className="block text-xs font-medium mb-1">
                  {t.members.phone}
                </label>
                <KuwaitPhoneInput
                  id="s-phone"
                  value={form.phone}
                  onChange={(val) => applyBrandPatch({ phone: val })}
                />
              </div>
              <div>
                <label htmlFor="s-cr" className="block text-xs font-medium mb-1">
                  {t.settings.crNumber}
                </label>
                <input
                  id="s-cr"
                  type="text"
                  value={form.crNumber}
                  onChange={(e) => setForm({ ...form, crNumber: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs font-mono"
                />
              </div>
              <div>
                <label htmlFor="s-email" className="block text-xs font-medium mb-1">
                  Email
                </label>
                <input
                  id="s-email"
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label htmlFor="s-hours-en" className="block text-xs font-medium mb-1">
                  {language === 'ar' ? 'ساعات عمل النادي والمسبح (إنجليزي)' : 'Operating Hours (EN)'}
                </label>
                <input
                  id="s-hours-en"
                  type="text"
                  value={form.operatingHoursEn ?? ''}
                  onChange={(e) => setForm({ ...form, operatingHoursEn: e.target.value })}
                  placeholder="Gym 24 Hours · Pool 5:00 AM – 2:00 AM"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label htmlFor="s-hours-ar" className="block text-xs font-medium mb-1">
                  {language === 'ar' ? 'ساعات عمل النادي والمسبح (عربي)' : 'Operating Hours (AR)'}
                </label>
                <input
                  id="s-hours-ar"
                  type="text"
                  dir="rtl"
                  value={form.operatingHoursAr ?? ''}
                  onChange={(e) => setForm({ ...form, operatingHoursAr: e.target.value })}
                  placeholder="النادي ٢٤ ساعة · المسبح ٥:٠٠ ص – ٢:٠٠ ص"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label htmlFor="s-instagram" className="block text-xs font-medium mb-1">
                  Instagram
                </label>
                <input
                  id="s-instagram"
                  type="text"
                  dir="ltr"
                  value={form.instagram ?? ''}
                  onChange={(e) => setForm({ ...form, instagram: e.target.value })}
                  placeholder="@stretch_fc"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs font-mono"
                />
              </div>
              <div>
                <label htmlFor="s-website" className="block text-xs font-medium mb-1">
                  Website
                </label>
                <input
                  id="s-website"
                  type="text"
                  value={form.website}
                  onChange={(e) => setForm({ ...form, website: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
                />
              </div>
              <div className="sm:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#090D14] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold">
                      {language === 'ar' ? 'شعار الشركة / النادي وخلفيته' : 'Company / Gym Logo & Backdrop'}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {language === 'ar'
                        ? 'ارفع شعاراً (PNG/JPG/SVG) أو أدخل رابطاً مباشراً واختر خلفية مناسبة بدون اقتصاص'
                        : 'Upload PNG/JPG/SVG or paste an image URL. Pick Dark or Light logo frame so dark or light logos always show crisply.'}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setForm((prev) => ({ ...prev, logoBackdrop: 'dark' }))}
                      data-testid="logo-backdrop-dark-btn"
                      className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium ${
                        resolveLogoBackdrop(form) === 'dark'
                          ? 'border-[#00AEEF] bg-[#0B0F17] text-[#00D9F5]'
                          : 'border-slate-300 dark:border-slate-700 text-slate-500'
                      }`}
                    >
                      {language === 'ar' ? 'خلفية داكنة' : 'Dark Frame'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setForm((prev) => ({ ...prev, logoBackdrop: 'light' }))}
                      data-testid="logo-backdrop-light-btn"
                      className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium ${
                        resolveLogoBackdrop(form) === 'light'
                          ? 'border-[#00AEEF] bg-white text-slate-900 shadow-sm'
                          : 'border-slate-300 dark:border-slate-700 text-slate-500'
                      }`}
                    >
                      {language === 'ar' ? 'خلفية فاتحة' : 'Light Frame'}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
                  <div className="sm:col-span-5">
                    <label
                      htmlFor="s-logo"
                      className="flex items-center justify-center gap-2 px-3 py-2 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-[#11161F] text-xs font-medium cursor-pointer hover:border-[#00D9F5]"
                    >
                      <Upload className="h-3.5 w-3.5 text-[#00AEEF]" />
                      <span>{language === 'ar' ? 'اختر ملف الشعار' : 'Upload Logo File'}</span>
                    </label>
                    <input
                      id="s-logo"
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handleLogoUpload}
                      className="sr-only"
                    />
                  </div>
                  <div className="sm:col-span-5">
                    <input
                      id="s-logo-url"
                      type="text"
                      dir="ltr"
                      aria-label={language === 'ar' ? 'رابط الشعار' : 'Logo Image URL'}
                      placeholder="https://... or /assets/..."
                      value={form.logoUrl.startsWith('data:') ? '' : form.logoUrl}
                      onChange={(e) => applyBrandPatch({ logoUrl: e.target.value })}
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#11161F] px-3 py-2 text-xs font-mono"
                    />
                  </div>
                  <div className="sm:col-span-2 flex justify-end">
                    <button
                      type="button"
                      onClick={() => applyBrandPatch({ logoUrl: GYM_LOGO_PATH, logoBackdrop: 'dark' })}
                      className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-[11px] font-medium hover:border-[#FF6B2C] hover:text-[#FF6B2C] whitespace-nowrap"
                    >
                      <RotateCcw className="h-3 w-3" />
                      <span>{language === 'ar' ? 'افتراضي' : 'Reset'}</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === 'receipt' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="s-prefix" className="block text-xs font-medium mb-1">
                  {t.settings.receiptPrefix}
                </label>
                <input
                  id="s-prefix"
                  type="text"
                  value={form.receiptPrefix}
                  onChange={(e) => setForm({ ...form, receiptPrefix: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs font-mono"
                />
              </div>
              <div>
                <label htmlFor="s-format" className="block text-xs font-medium mb-1">
                  {t.settings.defaultFormat}
                </label>
                <select
                  id="s-format"
                  value={form.defaultReceiptFormat}
                  onChange={(e) =>
                    setForm({ ...form, defaultReceiptFormat: e.target.value as ReceiptFormat })
                  }
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
                >
                  <option value="A4">{t.billing.formatA4}</option>
                  <option value="80mm">{t.billing.format80mm}</option>
                </select>
              </div>
              <div>
                <label htmlFor="s-tax" className="block text-xs font-medium mb-1">
                  {t.settings.taxRate}
                </label>
                <input
                  id="s-tax"
                  type="number"
                  step="0.1"
                  value={form.taxRatePercent}
                  onChange={(e) => setForm({ ...form, taxRatePercent: Number(e.target.value) || 0 })}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs font-mono"
                />
              </div>
              <div>
                <label htmlFor="s-disc" className="block text-xs font-medium mb-1">
                  {t.settings.maxDiscount}
                </label>
                <input
                  id="s-disc"
                  type="number"
                  value={form.maxDiscountPercent}
                  onChange={(e) =>
                    setForm({ ...form, maxDiscountPercent: Number(e.target.value) || 0 })
                  }
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs font-mono"
                />
              </div>
              <div>
                <label htmlFor="s-sig" className="block text-xs font-medium mb-1">
                  {t.settings.signatureName}
                </label>
                <input
                  id="s-sig"
                  type="text"
                  value={form.signatureName}
                  onChange={(e) => setForm({ ...form, signatureName: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label htmlFor="s-stamp" className="block text-xs font-medium mb-1">
                  {t.settings.stampLabel}
                </label>
                <input
                  id="s-stamp"
                  type="text"
                  value={form.stampLabel}
                  onChange={(e) => setForm({ ...form, stampLabel: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs font-mono"
                />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="s-terms-en" className="block text-xs font-medium mb-1">
                  {t.settings.termsEn}
                </label>
                <textarea
                  id="s-terms-en"
                  rows={2}
                  value={form.termsEn}
                  onChange={(e) => setForm({ ...form, termsEn: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
                />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="s-terms-ar" className="block text-xs font-medium mb-1">
                  {t.settings.termsAr}
                </label>
                <textarea
                  id="s-terms-ar"
                  rows={2}
                  dir="rtl"
                  value={form.termsAr}
                  onChange={(e) => setForm({ ...form, termsAr: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label htmlFor="s-footer-en" className="block text-xs font-medium mb-1">
                  {language === 'ar' ? 'تذييل الإيصال (إنجليزي)' : 'Receipt Footer (EN)'}
                </label>
                <input
                  id="s-footer-en"
                  type="text"
                  value={form.receiptFooterEn}
                  onChange={(e) => setForm({ ...form, receiptFooterEn: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label htmlFor="s-footer-ar" className="block text-xs font-medium mb-1">
                  {language === 'ar' ? 'تذييل الإيصال (عربي)' : 'Receipt Footer (AR)'}
                </label>
                <input
                  id="s-footer-ar"
                  type="text"
                  dir="rtl"
                  value={form.receiptFooterAr}
                  onChange={(e) => setForm({ ...form, receiptFooterAr: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
                />
              </div>
              <label className="inline-flex items-center gap-2 text-xs cursor-pointer sm:col-span-2">
                <input
                  type="checkbox"
                  checked={form.showStamp}
                  onChange={(e) => setForm({ ...form, showStamp: e.target.checked })}
                  className="rounded border-slate-300 dark:border-slate-700"
                />
                <span>{t.settings.showStamp}</span>
              </label>
            </div>
          )}

          {tab === 'ramadan' && (
            <div className="space-y-4">
              <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.ramadanModeEnabled}
                  onChange={(e) => setForm({ ...form, ramadanModeEnabled: e.target.checked })}
                  className="rounded border-slate-300 dark:border-slate-700"
                />
                <span>{t.settings.ramadanEnabled}</span>
              </label>
              <div>
                <label htmlFor="s-ram-en" className="block text-xs font-medium mb-1">
                  Ramadan Operating Hours (EN)
                </label>
                <input
                  id="s-ram-en"
                  type="text"
                  value={form.ramadanHoursEn}
                  onChange={(e) => setForm({ ...form, ramadanHoursEn: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label htmlFor="s-ram-ar" className="block text-xs font-medium mb-1">
                  ساعات العمل في رمضان (AR)
                </label>
                <input
                  id="s-ram-ar"
                  type="text"
                  dir="rtl"
                  value={form.ramadanHoursAr}
                  onChange={(e) => setForm({ ...form, ramadanHoursAr: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
                />
              </div>
            </div>
          )}

          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex justify-end">
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[#00AEEF] hover:bg-[#00D9F5] text-[#090D14] text-xs font-semibold"
            >
              <Save className="h-3.5 w-3.5" />
              <span>{t.settings.saveSettings}</span>
            </button>
          </div>
        </form>
      ) : (
        <div className="space-y-4">
          <div className="rounded-2xl border border-amber-200 dark:border-amber-900/50 bg-amber-50/70 dark:bg-amber-950/30 p-4 flex items-center gap-3 text-xs text-amber-800 dark:text-amber-300">
            <ShieldAlert className="h-4 w-4 shrink-0" />
            <span>{t.roles.roleNotice}</span>
          </div>

          {/* Change Own Password Card */}
          <form
            onSubmit={handleOwnPasswordSubmit}
            className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11161F] p-5 space-y-3"
          >
            <div className="flex items-center gap-2 text-sm font-bold">
              <KeyRound className="h-4 w-4 text-[#00AEEF]" />
              <span>{t.settings.changeMyPassword}</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
              <div>
                <label htmlFor="own-cur-pw" className="block text-xs font-medium mb-1">
                  {t.settings.currentPassword}
                </label>
                <input
                  id="own-cur-pw"
                  type="password"
                  value={ownCurrentPw}
                  onChange={(e) => setOwnCurrentPw(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs font-mono"
                />
              </div>
              <div>
                <label htmlFor="own-new-pw" className="block text-xs font-medium mb-1">
                  {t.settings.newPassword}
                </label>
                <input
                  id="own-new-pw"
                  type="password"
                  minLength={8}
                  value={ownNewPw}
                  onChange={(e) => setOwnNewPw(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs font-mono"
                />
              </div>
              <div>
                <button
                  type="submit"
                  disabled={changingOwnPw}
                  data-testid="change-own-password-btn"
                  className="px-4 py-2 rounded-xl bg-[#00AEEF] hover:bg-[#00D9F5] text-[#090D14] text-xs font-semibold disabled:opacity-60"
                >
                  {t.settings.changeMyPassword}
                </button>
              </div>
            </div>
          </form>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11161F] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold">{t.settings.usersRoles}</h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {systemUsers.length}{' '}
                  {language === 'ar' ? 'حساب مستخدم نشط/مسجل' : 'system accounts'}
                </p>
              </div>
              <button
                type="button"
                onClick={openAddUserModal}
                data-testid="add-system-user-btn"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#00AEEF] hover:bg-[#00D9F5] text-[#090D14] text-xs font-semibold transition-colors whitespace-nowrap"
              >
                <UserPlus className="h-3.5 w-3.5" />
                <span>{t.settings.addUser}</span>
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-start border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-[#0E1116]">
                    <th className="py-3 px-4 text-start">{t.login.username}</th>
                    <th className="py-3 px-4 text-start">{t.members.fullNameEn}</th>
                    <th className="py-3 px-4 text-start">{t.members.phone}</th>
                    <th className="py-3 px-4 text-start">{t.trainers.role}</th>
                    <th className="py-3 px-4 text-start">{t.common.status}</th>
                    <th className="py-3 px-4 text-end">{t.common.actions}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800/80 text-xs">
                  {systemUsers.map((u) => {
                    const isSelf = u.username.toLowerCase() === auth.username.toLowerCase();
                    return (
                      <tr key={u.id}>
                        <td className="py-3 px-4 font-mono">{u.username}</td>
                        <td className="py-3 px-4 font-medium">
                          <div>{language === 'ar' ? u.fullNameAr : u.fullNameEn}</div>
                        </td>
                        <td className="py-3 px-4 font-mono text-[11px] text-slate-500" dir="ltr">
                          {u.phone || '—'}
                        </td>
                        <td className="py-3 px-4">
                          <select
                            aria-label={`${t.trainers.role} ${u.username}`}
                            value={u.role}
                            onChange={(e) => {
                              const nextRole = e.target.value as UserRole;
                              updateSystemUserRole(u.id, nextRole);
                              toast.success(`${u.username} → ${t.roles[nextRole]}`);
                            }}
                            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#090D14] px-2 py-1 text-[11px] font-medium"
                          >
                            <option value="master_key">{t.roles.master_key}</option>
                            <option value="admin">{t.roles.admin}</option>
                            <option value="manager">{t.roles.manager}</option>
                            <option value="reception">{t.roles.reception}</option>
                            <option value="trainer">{t.roles.trainer}</option>
                          </select>
                        </td>
                        <td className="py-3 px-4">
                          <StatusText
                            status={u.active ? 'success' : 'neutral'}
                            label={u.active ? t.common.active : t.common.inactive}
                          />
                        </td>
                        <td className="py-3 px-4 text-end">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setResetTargetUser(u);
                                setResetPwValue('');
                              }}
                              data-testid={`reset-pw-${u.username}`}
                              aria-label={`${t.settings.resetUserPassword} ${u.username}`}
                              title={t.settings.resetUserPassword}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-[#00D9F5] text-[11px]"
                            >
                              <KeyRound className="h-3 w-3 text-[#00AEEF]" />
                              <span>{t.settings.resetUserPassword}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => toggleSystemUserActive(u.id)}
                              className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px]"
                            >
                              {u.active ? t.plans.deactivate : t.plans.activate}
                            </button>
                            {!isSelf && (
                              <button
                                type="button"
                                onClick={() => {
                                  removeSystemUser(u.id);
                                  toast.info(`${t.settings.removeUser}: ${u.username}`);
                                }}
                                aria-label={`${t.settings.removeUser} ${u.username}`}
                                className="p-1.5 rounded-lg border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Tick-Based Role & Module Permission Matrix */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11161F] overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-sm font-bold">{t.roles.permissionMatrix}</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {t.roles.roleNotice}
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-start border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-[#0E1116]">
                    <th className="py-3 px-4 text-start">{t.roles.permissionMatrix}</th>
                    <th className="py-3 px-3 text-center text-[#D4AF37]">{t.roles.master_key}</th>
                    <th className="py-3 px-3 text-center">{t.roles.admin}</th>
                    <th className="py-3 px-3 text-center">{t.roles.manager}</th>
                    <th className="py-3 px-3 text-center">{t.roles.reception}</th>
                    <th className="py-3 px-3 text-center">{t.roles.trainer}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800/80 text-xs">
                  {ALL_SECTIONS.map((sec) => {
                    const isActivityLogs = sec === 'activity_logs';
                    return (
                      <tr key={sec} className="hover:bg-slate-50 dark:hover:bg-[#161D29]/60">
                        <td className="py-2.5 px-4 font-medium">
                          <div className="flex items-center gap-1.5">
                            <span>{t.nav[sec]}</span>
                            {isActivityLogs && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-700 dark:text-amber-300 text-[10px] font-semibold">
                                <Lock className="h-2.5 w-2.5" />
                                {language === 'ar' ? 'المدير والمالك فقط' : 'Admin & Owner only'}
                              </span>
                            )}
                          </div>
                        </td>
                        {(['master_key', 'admin', 'manager', 'reception', 'trainer'] as UserRole[]).map((role) => {
                          const checked = isActivityLogs
                            ? role === 'admin' || role === 'master_key'
                            : Boolean(rolePermissions[role]?.sections[sec]);
                          const locked =
                            isActivityLogs ||
                            ((role === 'admin' || role === 'master_key') && sec === 'settings');
                          return (
                            <td key={role} className="py-2.5 px-3 text-center">
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={locked}
                                aria-label={`${t.roles[role]} ${t.nav[sec]}`}
                                data-testid={`perm-${role}-${sec}`}
                                onChange={() => toggleRoleSectionPermission(role, sec)}
                                className="h-4 w-4 rounded border-slate-300 dark:border-slate-600 text-[#00AEEF] focus:ring-[#00D9F5] disabled:opacity-50 cursor-pointer"
                              />
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}

                  <tr className="bg-slate-50 dark:bg-[#0E1116]">
                    <td
                      colSpan={6}
                      className="py-2.5 px-4 text-[11px] font-bold uppercase tracking-wider text-[#00AEEF]"
                    >
                      {t.roles.privacyCapabilities}
                    </td>
                  </tr>

                  {CAPABILITIES.map((cap) => (
                    <tr key={cap} className="hover:bg-slate-50 dark:hover:bg-[#161D29]/60">
                      <td className="py-2.5 px-4 font-medium">{t.roles[cap]}</td>
                      {(['master_key', 'admin', 'manager', 'reception', 'trainer'] as UserRole[]).map((role) => (
                        <td key={role} className="py-2.5 px-3 text-center">
                          <input
                            type="checkbox"
                            checked={Boolean(rolePermissions[role]?.[cap])}
                            aria-label={`${t.roles[role]} ${t.roles[cap]}`}
                            data-testid={`perm-${role}-${cap}`}
                            onChange={() => toggleRoleCapabilityPermission(role, cap)}
                            className="h-4 w-4 rounded border-slate-300 dark:border-slate-600 text-[#00AEEF] focus:ring-[#00D9F5] cursor-pointer"
                          />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
      {/* Add System User Modal */}
      <ModalDialog
        open={userModalOpen}
        onClose={() => setUserModalOpen(false)}
        title={t.settings.addUser}
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleAddUserSubmit} className="space-y-4">
          {userFormError && (
            <div className="p-2.5 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-600 dark:text-red-400">
              {userFormError}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="u-name-en" className="block text-xs font-medium mb-1">
                {t.members.fullNameEn}
              </label>
              <input
                id="u-name-en"
                type="text"
                required
                placeholder="Salman Al-Hajri"
                value={newFullNameEn}
                onChange={(e) => setNewFullNameEn(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label htmlFor="u-name-ar" className="block text-xs font-medium mb-1">
                {t.members.fullNameAr}
              </label>
              <input
                id="u-name-ar"
                type="text"
                dir="rtl"
                placeholder="سلمان الهاجري"
                value={newFullNameAr}
                onChange={(e) => setNewFullNameAr(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
              />
              <ArabicSuggestHelper
                englishValue={newFullNameEn}
                arabicValue={newFullNameAr}
                onApply={setNewFullNameAr}
              />
            </div>
            <div>
              <label htmlFor="u-username" className="block text-xs font-medium mb-1">
                {t.login.username}
              </label>
              <input
                id="u-username"
                type="text"
                required
                dir="ltr"
                placeholder="salman@thegym.kw"
                value={newUsername}
                onChange={(e) => setNewUsername(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs font-mono"
              />
            </div>
            <div>
              <label htmlFor="u-password" className="block text-xs font-medium mb-1">
                {t.settings.userPassword}
              </label>
              <div className="relative">
                <input
                  id="u-password"
                  type={showNewPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  dir="ltr"
                  placeholder="••••••••"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 pe-9 text-xs font-mono"
                />
                <button
                  type="button"
                  onClick={() => setShowNewPassword((v) => !v)}
                  aria-label="Toggle password visibility"
                  className="absolute end-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  {showNewPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </button>
              </div>
            </div>
            <div>
              <label htmlFor="u-phone" className="block text-xs font-medium mb-1">
                {t.settings.userPhone}
              </label>
              <KuwaitPhoneInput
                id="u-phone"
                value={newUserPhone}
                onChange={setNewUserPhone}
              />
            </div>
            <div>
              <label htmlFor="u-role" className="block text-xs font-medium mb-1">
                {t.trainers.role}
              </label>
              <select
                id="u-role"
                value={newRole}
                onChange={(e) => setNewRole(e.target.value as UserRole)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
              >
                <option value="master_key">{t.roles.master_key}</option>
                <option value="admin">{t.roles.admin}</option>
                <option value="manager">{t.roles.manager}</option>
                <option value="reception">{t.roles.reception}</option>
                <option value="trainer">{t.roles.trainer}</option>
              </select>
            </div>
          </div>

          <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={newUserActive}
              onChange={(e) => setNewUserActive(e.target.checked)}
              className="rounded border-slate-300 dark:border-slate-700"
            />
            <span>{t.common.active}</span>
          </label>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setUserModalOpen(false)}
              className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs"
            >
              {t.common.cancel}
            </button>
            <button
              type="submit"
              disabled={savingUser}
              data-testid="save-system-user-btn"
              className="px-4 py-2 rounded-xl bg-[#00AEEF] hover:bg-[#00D9F5] text-[#090D14] text-xs font-semibold disabled:opacity-60"
            >
              {t.common.save}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Admin Reset System User Password Modal */}
      <ModalDialog
        open={Boolean(resetTargetUser)}
        onClose={() => setResetTargetUser(null)}
        title={`${t.settings.resetUserPassword} · ${resetTargetUser?.username ?? ''}`}
        maxWidth="max-w-sm"
      >
        <form onSubmit={handleResetPasswordSubmit} className="space-y-4">
          <div>
            <label htmlFor="reset-user-pw" className="block text-xs font-medium mb-1">
              {t.settings.newPassword}
            </label>
            <input
              id="reset-user-pw"
              type="password"
              required
              minLength={8}
              dir="ltr"
              placeholder="••••••••"
              value={resetPwValue}
              onChange={(e) => setResetPwValue(e.target.value)}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs font-mono"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setResetTargetUser(null)}
              className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs"
            >
              {t.common.cancel}
            </button>
            <button
              type="submit"
              disabled={savingResetPw}
              data-testid="confirm-reset-user-pw-btn"
              className="px-4 py-2 rounded-xl bg-[#00AEEF] hover:bg-[#00D9F5] text-[#090D14] text-xs font-semibold disabled:opacity-60"
            >
              {t.common.save}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Add / Edit Payment Method Modal (Module 7 — Admin & Owner only) */}
      <ModalDialog
        open={pmModalOpen}
        onClose={() => setPmModalOpen(false)}
        title={
          editingPm
            ? language === 'ar'
              ? 'تعديل وسيلة الدفع'
              : 'Edit Payment Method'
            : language === 'ar'
              ? 'إضافة وسيلة دفع جديدة'
              : 'Add Payment Method'
        }
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleSavePaymentMethod} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="pm-name-en" className="block text-xs font-medium mb-1">
                {language === 'ar' ? 'الاسم بالإنجليزية' : 'Method Name (EN)'}
              </label>
              <input
                id="pm-name-en"
                data-testid="pm-name-en-input"
                type="text"
                required
                placeholder="e.g. Apple Pay / Link"
                value={pmNameEn}
                onChange={(e) => setPmNameEn(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label htmlFor="pm-name-ar" className="block text-xs font-medium mb-1">
                {language === 'ar' ? 'الاسم بالعربية' : 'Method Name (AR)'}
              </label>
              <input
                id="pm-name-ar"
                data-testid="pm-name-ar-input"
                type="text"
                dir="rtl"
                placeholder="مثال: أبل باي / رابط"
                value={pmNameAr}
                onChange={(e) => setPmNameAr(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
            <div>
              <label htmlFor="pm-channel" className="block text-xs font-medium mb-1">
                {language === 'ar' ? 'القناة المحاسبية في التقارير' : 'Accounting Channel'}
              </label>
              <select
                id="pm-channel"
                value={pmChannel}
                onChange={(e) => setPmChannel(e.target.value as Exclude<PaymentMethod, 'split'>)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
              >
                <option value="knet">{t.billing.paymentChannelKnet}</option>
                <option value="cash">{t.billing.paymentChannelCash}</option>
                <option value="card">{t.billing.paymentChannelCard}</option>
                <option value="bank_transfer">{t.billing.paymentChannelBank}</option>
              </select>
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer pt-4">
              <input
                type="checkbox"
                checked={pmEnabled}
                onChange={(e) => setPmEnabled(e.target.checked)}
                className="rounded border-slate-300 dark:border-slate-700"
              />
              <span>{language === 'ar' ? 'مفعّلة في شاشات الدفع' : 'Enabled for payment collection'}</span>
            </label>
          </div>

          {/* Allowed Roles */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-2">
            <div className="text-xs font-semibold">
              {language === 'ar' ? 'الأدوار المسموح لها باستخدام هذه الوسيلة' : 'Allowed Roles'}
            </div>
            <div className="flex flex-wrap gap-3">
              {ALL_ROLES.map((r) => {
                const checked = pmAllowedRoles.includes(r);
                return (
                  <label key={r} className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => {
                        setPmAllowedRoles((prev) =>
                          e.target.checked
                            ? Array.from(new Set([...prev, r]))
                            : prev.filter((x) => x !== r)
                        );
                      }}
                      className="rounded border-slate-300 dark:border-slate-700"
                    />
                    <span>{t.roles[r]}</span>
                  </label>
                );
              })}
            </div>
          </div>

          {/* Specific Staff Users */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-2">
            <div className="text-xs font-semibold">
              {language === 'ar'
                ? 'صلاحية لموظفين محددين (اختياري — تُضاف إلى الأدوار المختارة)'
                : 'Specific Staff Users (Optional — permitted in addition to checked roles)'}
            </div>
            <div className="max-h-32 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              {systemUsers.map((u) => {
                const checked = pmAllowedUserIds.includes(u.id);
                return (
                  <label key={u.id} className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => {
                        setPmAllowedUserIds((prev) =>
                          e.target.checked
                            ? Array.from(new Set([...prev, u.id]))
                            : prev.filter((x) => x !== u.id)
                        );
                      }}
                      className="rounded border-slate-300 dark:border-slate-700"
                    />
                    <span className="truncate">
                      {language === 'ar' ? u.fullNameAr : u.fullNameEn}{' '}
                      <span className="text-slate-400">({t.roles[u.role]})</span>
                    </span>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setPmModalOpen(false)}
              className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs"
            >
              {t.common.cancel}
            </button>
            <button
              type="submit"
              disabled={savingPm}
              data-testid="save-payment-method-btn"
              className="px-4 py-2 rounded-xl bg-[#00AEEF] hover:bg-[#00D9F5] text-[#090D14] text-xs font-semibold disabled:opacity-60"
            >
              {t.common.save}
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
