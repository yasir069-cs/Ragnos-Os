import React, { useState } from 'react';
import {
  Eye,
  EyeOff,
  Globe,
  Loader2,
  MapPin,
  Moon,
  Sun,
} from 'lucide-react';
import { toast } from 'sonner';
import { initialGymSettings } from '../../data/mockData';
import { getTranslations } from '../../i18n/translations';
import {
  extractBranchLocationBadge,
  normalizeDisplayDigits,
  resolveGymDisplayName,
} from '../../lib/branding';
import { useRagnosStore } from '../../stores/useRagnosStore';
import { standaloneDemoBuild } from '../../lib/services/ragnosService';
import { BrandLogo } from '../shared/BrandLogo';

export function LoginScreen() {
  const { language, toggleLanguage, theme, toggleTheme, login, settings } = useRagnosStore();
  const t = getTranslations(language);
  const isAr = language === 'ar';

  const [username, setUsername] = useState('admin@ragnos.kw');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const gymName = resolveGymDisplayName(settings, language);
  const gymAddress = language === 'ar' ? settings.addressAr : settings.addressEn;
  const branchBadge = extractBranchLocationBadge(settings.addressEn, settings.addressAr, language);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!username.trim() || !password.trim()) {
      setErrorMsg(
        language === 'ar'
          ? 'يرجى إدخال اسم المستخدم وكلمة المرور.'
          : 'Please enter both username and password.'
      );
      return;
    }

    setLoading(true);
    try {
      const res = await login({ username, password, rememberMe });
      if (!res.ok) {
        setErrorMsg(
          res.error === 'RATE_LIMITED' ? t.login.rateLimited
            : ['AUTH_UNAVAILABLE', 'API_NOT_FOUND', 'DATABASE_UNAVAILABLE', 'AUTH_SERVICE_ERROR', 'HTTPS_REQUIRED'].includes(res.error ?? '')
              ? t.login.unavailable
              : t.login.invalidCreds
        );
        return;
      }
      toast.success(
        language === 'ar'
          ? `تم تسجيل الدخول إلى ${gymName}`
          : `Signed in to ${gymName}`
      );
    } finally {
      setLoading(false);
    }
  };

  const hours = (isAr ? settings.operatingHoursAr : settings.operatingHoursEn)?.trim()
    || (isAr ? 'النادي 24 ساعة · المسبح 5:00 ص – 2:00 ص' : 'Gym 24 hours · Pool 5:00 AM – 2:00 AM');
  const tagline = (isAr ? settings.taglineAr : settings.taglineEn)?.trim();
  const defaultTagline = isAr ? initialGymSettings.taglineAr : initialGymSettings.taglineEn;
  const clubDetails = [
    { label: isAr ? 'ساعات العمل' : 'Hours', value: hours },
    { label: isAr ? 'هاتف وواتساب النادي' : 'Club phone / WhatsApp', value: settings.phone, ltr: true },
    { label: 'Instagram', value: settings.instagram, ltr: true },
    { label: isAr ? 'العملة' : 'Currency', value: isAr ? 'دينار كويتي (3 خانات عشرية)' : 'KWD (3 decimal places)' },
    { label: t.billing.crNo, value: settings.crNumber, ltr: true },
  ];

  return (
    <div className="desk-ui min-h-dvh flex flex-col bg-desk-page text-desk-ink">
      <header className="border-b border-desk-line bg-desk-nav px-4 sm:px-8">
        <div className="mx-auto flex min-h-16 max-w-[1440px] items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-base font-semibold"><bdi>{t.brandName}</bdi></div>
            <div className="truncate text-xs text-desk-muted">{gymName}</div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button type="button" onClick={toggleLanguage} className="desk-control text-sm">
              <Globe size={16} strokeWidth={1.5} aria-hidden="true" />
              <span lang={isAr ? 'en' : 'ar'}>{isAr ? t.common.english : t.common.arabic}</span>
            </button>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? t.common.lightMode : t.common.darkMode}
              data-testid="login-theme-toggle"
              className="desk-control w-9 px-0"
            >
              {theme === 'dark'
                ? <Sun size={16} strokeWidth={1.5} aria-hidden="true" />
                : <Moon size={16} strokeWidth={1.5} aria-hidden="true" />}
            </button>
          </div>
        </div>
      </header>

      <main className="flex flex-1 items-center justify-center p-4 sm:p-8">
        <div className="desk-panel grid w-full max-w-[960px] overflow-hidden rounded-2xl md:grid-cols-[1fr_1.08fr]">
          <section
            aria-labelledby="login-club-name"
            className="order-2 border-t border-desk-line bg-desk-nav p-6 sm:p-8 md:order-1 md:border-e md:border-t-0 lg:p-10"
          >
            <BrandLogo
              src={settings.logoUrl}
              alt={gymName}
              backdrop={settings.logoBackdrop}
              className="h-16 w-28 rounded-lg"
              imgClassName="p-0"
              initialsClassName="text-xl"
            />
            <p className="mt-6 flex items-center gap-2 text-sm text-desk-muted">
              <MapPin size={16} strokeWidth={1.5} aria-hidden="true" />
              <bdi>{branchBadge}</bdi>
            </p>
            <h2 id="login-club-name" className="mt-2 text-2xl font-medium leading-tight break-words">
              <bdi>{gymName}</bdi>
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-desk-secondary">
              <bdi>{normalizeDisplayDigits(gymAddress)}</bdi>
            </p>
            {tagline && tagline !== hours && tagline !== defaultTagline && (
              <p className="mt-2 text-sm leading-relaxed text-desk-secondary"><bdi>{normalizeDisplayDigits(tagline)}</bdi></p>
            )}

            <dl className="mt-6 divide-y divide-desk-line border-y border-desk-line text-sm">
              {clubDetails.filter(({ value }) => Boolean(value)).map(({ label, value, ltr }) => (
                <div key={label} className="grid grid-cols-[auto_1fr] items-baseline gap-3 py-2">
                  <dt className="text-desk-muted">{label}</dt>
                  <dd className="min-w-0 text-end text-desk-secondary break-words">
                    <bdi dir={ltr ? 'ltr' : 'auto'} className={ltr ? 'font-mono text-xs tabular-nums' : undefined}>
                      {normalizeDisplayDigits(value ?? '')}
                    </bdi>
                  </dd>
                </div>
              ))}
            </dl>
            <p className="mt-4 text-xs leading-relaxed text-desk-muted">
              {standaloneDemoBuild ? t.demoMode : t.login.demoHint}
            </p>
          </section>

          <section
            aria-labelledby="login-title"
            className="order-1 flex min-w-0 flex-col justify-center p-6 sm:p-8 md:order-2 lg:p-12"
          >
            <h1 id="login-title" className="text-3xl font-medium leading-tight">{t.login.title}</h1>
            <p className="mt-2 text-sm leading-relaxed text-desk-secondary">{t.login.subtitle}</p>

            {errorMsg && (
              <div
                role="alert"
                className="mt-4 rounded-lg border border-red-600/30 bg-red-500/10 px-4 py-3 text-sm text-red-700 dark:text-red-300"
              >
                {errorMsg}
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              <div>
                <label htmlFor="login-username" className="mb-2 block text-sm font-medium">
                  {t.login.username}
                </label>
                <input
                  id="login-username"
                  type="text"
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  dir="ltr"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="min-h-11 w-full rounded-lg border border-desk-line bg-desk-page px-3 text-sm rtl:text-right"
                />
              </div>

              <div>
                <label htmlFor="login-password" className="mb-2 block text-sm font-medium">
                  {t.login.password}
                </label>
                <div className="relative">
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="min-h-11 w-full rounded-lg border border-desk-line bg-desk-page ps-3 pe-12 text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((visible) => !visible)}
                    aria-label={showPassword ? t.login.hidePassword : t.login.showPassword}
                    className="absolute inset-y-1 end-1 flex w-9 items-center justify-center rounded-md text-desk-muted transition-colors hover:bg-desk-raised hover:text-desk-ink"
                  >
                    {showPassword
                      ? <EyeOff size={16} strokeWidth={1.5} aria-hidden="true" />
                      : <Eye size={16} strokeWidth={1.5} aria-hidden="true" />}
                  </button>
                </div>
              </div>

              <label className="flex min-h-8 items-center gap-2 text-sm text-desk-secondary">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="size-4 rounded accent-desk-fill"
                />
                <span>{t.login.rememberMe}</span>
              </label>

              <button type="submit" disabled={loading} className="desk-primary min-h-11 w-full text-sm">
                {loading && <Loader2 size={16} strokeWidth={1.5} className="animate-spin" aria-hidden="true" />}
                {loading ? t.login.signingIn : t.login.signIn}
              </button>
            </form>
          </section>
        </div>
      </main>
    </div>
  );
}
