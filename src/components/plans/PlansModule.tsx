import React, { useState } from 'react';
import { Check, Clock, Crown, Edit3, Plus, Power, Sparkles, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { getTranslations } from '../../i18n/translations';
import { formatKwd, formatPlanDurationLabels } from '../../lib/gymCalculations';
import { useRagnosStore } from '../../stores/useRagnosStore';
import type {
  MembershipPlan,
  PlanDurationUnit,
  PlanGenderEligibility,
  PlanOfferCategory,
} from '../../types/ragnos';
import { ArabicSuggestHelper } from '../shared/ArabicSuggestHelper';
import { ConfirmModal, ModalDialog, StatusText } from '../shared/UiPrimitives';

export function PlansModule() {
  const { language, auth, settings, plans, members, addPlan, updatePlan, togglePlanActive, deletePlan } =
    useRagnosStore();
  const t = getTranslations(language);

  const canManage = auth.role === 'master_key' || auth.role === 'admin' || auth.role === 'manager';
  const [offerFilter, setOfferFilter] = useState<'all' | PlanOfferCategory>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<MembershipPlan | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<MembershipPlan | null>(null);

  const [nameEn, setNameEn] = useState('');
  const [nameAr, setNameAr] = useState('');
  const [durationUnit, setDurationUnit] = useState<PlanDurationUnit>('days');
  const [durationDays, setDurationDays] = useState('37');
  const [durationMonths, setDurationMonths] = useState('1');
  const [bonusDays, setBonusDays] = useState('7');
  const [offerCategory, setOfferCategory] = useState<PlanOfferCategory>('special_offer');
  const [priceKwd, setPriceKwd] = useState('40.000');
  const [freezeDaysAllowed, setFreezeDaysAllowed] = useState('5');
  const [genderEligibility, setGenderEligibility] = useState<PlanGenderEligibility>('men');
  const [featuresEnText, setFeaturesEnText] = useState('');
  const [featuresArText, setFeaturesArText] = useState('');
  const [isVip, setIsVip] = useState(false);

  const filteredPlans = plans.filter((p) => {
    if (offerFilter === 'all') return true;
    return (p.offerCategory ?? 'standard') === offerFilter;
  });

  const openAdd = () => {
    setEditing(null);
    setNameEn('');
    setNameAr('');
    setDurationUnit('days');
    setDurationDays('37');
    setDurationMonths('1');
    setBonusDays('7');
    setOfferCategory('special_offer');
    setPriceKwd('40.000');
    setFreezeDaysAllowed('5');
    setGenderEligibility('men');
    setFeaturesEnText('Gym Open 24 Hours Access, Pool Facility (5:00 AM – 2:00 AM)');
    setFeaturesArText('دخول النادي ٢٤ ساعة، المسبح (٥:٠٠ ص – ٢:٠٠ ص)');
    setIsVip(false);
    setModalOpen(true);
  };

  const openEdit = (p: MembershipPlan) => {
    setEditing(p);
    setNameEn(p.nameEn);
    setNameAr(p.nameAr);
    setDurationUnit(p.durationUnit ?? 'days');
    setDurationDays(String(p.durationDays));
    setDurationMonths(
      String(p.durationMonths ?? Math.max(1, Math.round((p.durationDays || 30) / 30)))
    );
    setBonusDays(String(p.bonusDays ?? 0));
    setOfferCategory(p.offerCategory ?? 'standard');
    setPriceKwd(p.priceKwd.toFixed(3));
    setFreezeDaysAllowed(String(p.freezeDaysAllowed));
    setGenderEligibility('men');
    setFeaturesEnText(p.featuresEn.join(', '));
    setFeaturesArText(p.featuresAr.join('، '));
    setIsVip(Boolean(p.isVip));
    setModalOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const monthsVal = Math.round(Number(durationMonths));
    const daysVal = Math.round(Number(durationDays));
    const dur = durationUnit === 'months' ? monthsVal * 30 : daysVal;
    const bonus = Math.max(0, Math.round(Number(bonusDays) || 0));
    const price = Number(priceKwd);
    const freeze = Number(freezeDaysAllowed);
    if (
      !nameEn.trim() ||
      !nameAr.trim() ||
      (durationUnit === 'months'
        ? !Number.isFinite(monthsVal) || monthsVal <= 0
        : !Number.isFinite(daysVal) || daysVal <= 0) ||
      !Number.isFinite(price) ||
      price < 0
    ) {
      toast.error(language === 'ar' ? 'يرجى التحقق من حقول الخطة' : 'Please provide valid plan details.');
      return;
    }

    const badgeEn =
      offerCategory === 'male_offer'
        ? 'Exclusive Male Offer'
        : offerCategory === 'special_offer'
          ? isVip
            ? 'Special Offer · VIP'
            : 'Special Offer'
          : undefined;
    const badgeAr =
      offerCategory === 'male_offer'
        ? 'عرض الرجال الحصري'
        : offerCategory === 'special_offer'
          ? isVip
            ? 'عرض خاص · VIP'
            : 'عرض خاص'
          : undefined;

    const payload = {
      nameEn: nameEn.trim(),
      nameAr: nameAr.trim(),
      durationDays: Math.max(1, dur),
      durationUnit,
      durationMonths: durationUnit === 'months' ? monthsVal : undefined,
      bonusDays: bonus > 0 ? bonus : undefined,
      offerCategory,
      badgeEn,
      badgeAr,
      priceKwd: price,
      freezeDaysAllowed: Math.max(0, Math.round(freeze)),
      genderEligibility,
      featuresEn: featuresEnText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      featuresAr: featuresArText
        .split(/[،,]/)
        .map((s) => s.trim())
        .filter(Boolean),
      isActive: editing ? editing.isActive : true,
      isVip,
    };

    if (editing) {
      updatePlan(editing.id, payload);
      toast.success(language === 'ar' ? 'تم تحديث الخطة' : `Updated ${payload.nameEn}`);
    } else {
      addPlan(payload);
      toast.success(language === 'ar' ? 'تمت إضافة الخطة' : `Added ${payload.nameEn}`);
    }
    setModalOpen(false);
  };

  const specialCount = plans.filter((p) => p.offerCategory === 'special_offer').length;
  const maleCount = plans.filter((p) => p.offerCategory === 'male_offer').length;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight">{t.plans.title}</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 text-[#0077B6] dark:text-[#00D9F5] font-medium">
              <Clock className="h-3.5 w-3.5" />
              {language === 'ar'
                ? settings.operatingHoursAr || 'النادي ٢٤ ساعة · المسبح ٥:٠٠ ص – ٢:٠٠ ص'
                : settings.operatingHoursEn || 'Gym 24 Hours · Pool 5:00 AM – 2:00 AM'}
            </span>
            <span>·</span>
            <span dir="ltr" className="font-mono">
              {settings.phone}
            </span>
          </p>
        </div>

        {canManage && (
          <button
            type="button"
            onClick={openAdd}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#00AEEF] hover:bg-[#00D9F5] text-[#090D14] text-xs font-semibold transition-colors whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            <span>{t.plans.addPlan}</span>
          </button>
        )}
      </div>

      {/* Offer Category Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-[#0E1116]">
          {(
            [
              ['all', `${t.common.all} (${plans.length})`],
              [
                'special_offer',
                `${language === 'ar' ? 'العروض الخاصة' : 'Special Offers'} (${specialCount})`,
              ],
              [
                'male_offer',
                `${language === 'ar' ? 'عروض الرجال الحصرية' : 'Exclusive Male Offers'} (${maleCount})`,
              ],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setOfferFilter(id)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                offerFilter === id
                  ? 'bg-white dark:bg-[#1A2230] text-slate-900 dark:text-[#00D9F5] shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-4">
        {filteredPlans.map((p) => {
          const activeCount = members.filter((m) => m.planId === p.id && m.status === 'active').length;
          const features = language === 'ar' ? p.featuresAr : p.featuresEn;
          const badge = language === 'ar' ? p.badgeAr : p.badgeEn;
          const isMaleOffer = p.offerCategory === 'male_offer';
          return (
            <div
              key={p.id}
              className={`rounded-2xl border bg-white dark:bg-[#11161F] p-5 flex flex-col justify-between transition-opacity ${
                p.isVip
                  ? 'border-[#D4AF37]/60'
                  : isMaleOffer
                    ? 'border-[#00AEEF]/40'
                    : 'border-slate-200 dark:border-slate-800'
              } ${!p.isActive ? 'opacity-65' : ''}`}
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    {badge && (
                      <div
                        className={`inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider mb-1 ${
                          p.isVip
                            ? 'text-[#B58B12] dark:text-[#D4AF37]'
                            : isMaleOffer
                              ? 'text-[#0077B6] dark:text-[#00D9F5]'
                              : 'text-[#FF6B2C]'
                        }`}
                      >
                        <Sparkles className="h-3 w-3" />
                        <span>{badge}</span>
                      </div>
                    )}
                    <div className="flex items-center gap-1.5">
                      {p.isVip && <Crown className="h-4 w-4 text-[#D4AF37] shrink-0" />}
                      <h2 className="text-base font-bold">
                        {language === 'ar' ? p.nameAr : p.nameEn}
                      </h2>
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {(() => {
                        const labels = formatPlanDurationLabels(p);
                        return language === 'ar' ? labels.ar : labels.en;
                      })()}{' '}
                      · {t.common[p.genderEligibility]}
                    </div>
                  </div>
                  <StatusText
                    status={p.isActive ? 'success' : 'neutral'}
                    label={p.isActive ? t.common.active : t.common.inactive}
                  />
                </div>

                <div className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-800">
                  <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                    {formatKwd(p.priceKwd, language)}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                    {t.plans.freezeDays}: {p.freezeDaysAllowed} {t.common.days} · {t.plans.subscribers}:{' '}
                    {activeCount}
                  </div>
                </div>

                <ul className="mt-4 space-y-2 text-xs text-slate-600 dark:text-slate-300">
                  {features.map((feat, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <Check className="h-3.5 w-3.5 text-[#00AEEF] shrink-0 mt-0.5" />
                      <span>{feat}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {canManage && (
                <div className="mt-6 pt-4 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openEdit(p)}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium hover:border-[#00D9F5]"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    <span>{t.common.edit}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      togglePlanActive(p.id);
                      toast.info(p.isActive ? t.plans.deactivate : t.plans.activate);
                    }}
                    className="inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium hover:border-[#FF6B2C] hover:text-[#FF6B2C]"
                  >
                    <Power className="h-3.5 w-3.5" />
                    <span>{p.isActive ? t.plans.deactivate : t.plans.activate}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(p)}
                    title={t.plans.deletePlan}
                    aria-label={`${t.plans.deletePlan} ${p.nameEn}`}
                    data-testid={`delete-plan-${p.id}`}
                    className="p-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-red-500 hover:border-red-500"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <ModalDialog
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? t.plans.editPlan : t.plans.addPlan}
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="plan-name-en" className="block text-xs font-medium mb-1">
                {t.plans.nameEn}
              </label>
              <input
                id="plan-name-en"
                type="text"
                value={nameEn}
                onChange={(e) => setNameEn(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label htmlFor="plan-name-ar" className="block text-xs font-medium mb-1">
                {t.plans.nameAr}
              </label>
              <input
                id="plan-name-ar"
                type="text"
                dir="rtl"
                value={nameAr}
                onChange={(e) => setNameAr(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
              />
              <ArabicSuggestHelper
                englishValue={nameEn}
                arabicValue={nameAr}
                onApply={setNameAr}
              />
            </div>
            <div>
              <label htmlFor="plan-duration-unit" className="block text-xs font-medium mb-1">
                {t.plans.durationUnit}
              </label>
              <select
                id="plan-duration-unit"
                data-testid="plan-duration-unit"
                value={durationUnit}
                onChange={(e) => setDurationUnit(e.target.value as PlanDurationUnit)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
              >
                <option value="days">{t.plans.durationUnitDays}</option>
                <option value="months">{t.plans.durationUnitMonths}</option>
              </select>
            </div>
            {durationUnit === 'months' ? (
              <div>
                <label htmlFor="plan-duration-months" className="block text-xs font-medium mb-1">
                  {t.plans.durationMonths}
                </label>
                <input
                  id="plan-duration-months"
                  data-testid="plan-duration-months"
                  type="number"
                  min={1}
                  max={36}
                  value={durationMonths}
                  onChange={(e) => setDurationMonths(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs font-mono"
                />
              </div>
            ) : (
              <div>
                <label htmlFor="plan-duration" className="block text-xs font-medium mb-1">
                  {t.plans.durationDays}
                </label>
                <input
                  id="plan-duration"
                  type="number"
                  min={1}
                  value={durationDays}
                  onChange={(e) => setDurationDays(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs font-mono"
                />
              </div>
            )}
            <div>
              <label htmlFor="plan-bonus" className="block text-xs font-medium mb-1">
                {language === 'ar' ? 'الأيام المجانية المشمولة' : 'Included Bonus Days'}
              </label>
              <input
                id="plan-bonus"
                type="number"
                min={0}
                value={bonusDays}
                onChange={(e) => setBonusDays(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs font-mono"
              />
            </div>
            <div>
              <label htmlFor="plan-price" className="block text-xs font-medium mb-1">
                {t.plans.priceKwd}
              </label>
              <input
                id="plan-price"
                type="number"
                step="0.001"
                min={0}
                value={priceKwd}
                onChange={(e) => setPriceKwd(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs font-mono"
              />
            </div>
            <div>
              <label htmlFor="plan-freeze" className="block text-xs font-medium mb-1">
                {t.plans.freezeDays}
              </label>
              <input
                id="plan-freeze"
                type="number"
                min={0}
                value={freezeDaysAllowed}
                onChange={(e) => setFreezeDaysAllowed(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs font-mono"
              />
            </div>
            <div>
              <label htmlFor="plan-gender" className="block text-xs font-medium mb-1">
                {t.plans.genderEligibility}
              </label>
              <select
                id="plan-gender"
                value={genderEligibility}
                onChange={(e) => setGenderEligibility(e.target.value as PlanGenderEligibility)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
              >
                <option value="men">{t.common.men}</option>
              </select>
            </div>
            <div>
              <label htmlFor="plan-offer-cat" className="block text-xs font-medium mb-1">
                {language === 'ar' ? 'تصنيف العرض' : 'Offer Tier Category'}
              </label>
              <select
                id="plan-offer-cat"
                value={offerCategory}
                onChange={(e) => setOfferCategory(e.target.value as PlanOfferCategory)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
              >
                <option value="special_offer">
                  {language === 'ar' ? 'عرض خاص' : 'Special Offer'}
                </option>
                <option value="male_offer">
                  {language === 'ar' ? 'عرض الرجال الحصري' : 'Exclusive Male Offer'}
                </option>
                <option value="standard">
                  {language === 'ar' ? 'خطة قياسية' : 'Standard Plan'}
                </option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="plan-feat-en" className="block text-xs font-medium mb-1">
              {t.plans.features} (EN)
            </label>
            <input
              id="plan-feat-en"
              type="text"
              value={featuresEnText}
              onChange={(e) => setFeaturesEnText(e.target.value)}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
            />
          </div>

          <div>
            <label htmlFor="plan-feat-ar" className="block text-xs font-medium mb-1">
              {t.plans.features} (AR)
            </label>
            <input
              id="plan-feat-ar"
              type="text"
              dir="rtl"
              value={featuresArText}
              onChange={(e) => setFeaturesArText(e.target.value)}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#090D14] px-3 py-2 text-xs"
            />
          </div>

          <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={isVip}
              onChange={(e) => setIsVip(e.target.checked)}
              className="rounded border-slate-300 dark:border-slate-700"
            />
            <span>VIP Gold Tier</span>
          </label>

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

      <ConfirmModal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (!deleteTarget) return;
          deletePlan(deleteTarget.id);
          toast.success(
            language === 'ar'
              ? `تم حذف خطة ${deleteTarget.nameAr}`
              : `Deleted plan ${deleteTarget.nameEn}`
          );
        }}
        title={t.plans.deletePlan}
        description={t.common.confirmDeleteDesc}
        confirmLabel={t.common.delete}
        cancelLabel={t.common.cancel}
        confirmTestId="confirm-delete-plan-btn"
      >
        {deleteTarget && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#090D14] p-3 text-xs font-semibold">
            {language === 'ar' ? deleteTarget.nameAr : deleteTarget.nameEn}
          </div>
        )}
      </ConfirmModal>
    </div>
  );
}
