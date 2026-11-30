import React, { useState } from 'react';
import {
  Eye,
  EyeOff,
  Globe,
  Loader2,
  Lock,
  MapPin,
  Moon,
  ShieldCheck,
  Sun,
  User,
} from 'lucide-react';
import { toast } from 'sonner';
import { OFFICIAL_LOGO_PATH } from '../../data/mockData';
import { getTranslations } from '../../i18n/translations';
import {
  extractBranchLocationBadge,
  resolveGymDisplayName,
} from '../../lib/branding';
import { useRagnosStore } from '../../stores/useRagnosStore';
import { BrandLogo } from '../shared/BrandLogo';

export function LoginScreen() {
  const { language, toggleLanguage, theme, toggleTheme, login, settings } = useRagnosStore();
  const t = getTranslations(language);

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
        setErrorMsg(res.error === 'RATE_LIMITED' ? t.login.rateLimited : t.login.invalidCreds);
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

  return (
    <div className="min-h-screen flex flex-col bg-[#F4F5F7] dark:bg-[#090D14] text-slate-900 dark:text-slate-100 transition-colors">
      {/* Executive Header Bar */}
      <header className="flex items-center justify-between gap-2 px-3.5 sm:px-8 py-3 sm:py-3.5 border-b border-slate-200 dark:border-slate-800/80 bg-white/95 dark:bg-[#0E1116]/95 backdrop-blur transition-colors">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
          <BrandLogo
            src={settings.logoUrl}
            alt={gymName}
            backdrop={settings.logoBackdrop}
            className="h-9 w-14 sm:w-16 rounded-lg"
            imgClassName="p-1"
          />
          <div className="min-w-0">
            <div className="font-bold tracking-tight text-xs sm:text-sm text-slate-900 dark:text-white truncate">
              {gymName}
            </div>
            <div className="text-[10.5px] sm:text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {t.login.poweredBy}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={toggleLanguage}
            className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#141A24] text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-[#00AEEF] transition-colors whitespace-nowrap"
          >
            <Globe className="h-3.5 w-3.5 text-[#00AEEF]" />
            <span>{language === 'en' ? t.common.arabic : t.common.english}</span>
          </button>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? t.common.lightMode : t.common.darkMode}
            data-testid="login-theme-toggle"
            className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#141A24] text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-[#00AEEF] transition-colors whitespace-nowrap"
          >
            {theme === 'dark' ? (
              <>
                <Sun className="h-3.5 w-3.5 text-amber-400" />
                <span className="hidden sm:inline">{t.common.lightMode}</span>
              </>
            ) : (
              <>
                <Moon className="h-3.5 w-3.5 text-[#00AEEF]" />
                <span className="hidden sm:inline">{t.common.darkMode}</span>
              </>
            )}
          </button>
        </div>
      </header>

      {/* Main Auth Container */}
      <main className="flex-1 flex items-center justify-center p-3 sm:p-8">
        <div className="w-full max-w-5xl 2xl:max-w-6xl grid grid-cols-1 lg:grid-cols-12 rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1116] shadow-2xl transition-colors">
          {/* Left Club & Software Brand Panel */}
          <div className="order-2 lg:order-1 lg:col-span-5 bg-slate-100 dark:bg-[#0B0F17] text-slate-900 dark:text-white p-5 sm:p-9 flex flex-col justify-between border-t lg:border-t-0 lg:border-e border-slate-200 dark:border-slate-800 transition-colors">
            <div>
              {/* Official Club Logo Showcase */}
              <BrandLogo
                src={settings.logoUrl}
                alt={gymName}
                backdrop={settings.logoBackdrop}
                className="w-full h-28 rounded-2xl shadow-lg"
                imgClassName="p-3"
                initialsClassName="text-2xl"
              />

              <div className="mt-6">
                <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#FF6B2C]">
                  <MapPin className="h-3.5 w-3.5 shrink-0" />
                  <span>{branchBadge}</span>
                </div>
                <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-slate-900 dark:text-white break-words">
                  {gymName}
                </h1>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  {gymAddress}
                </p>
              </div>

              {/* Powered by Ragnos GymOS Software Strip */}
              <div className="mt-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-[#11161F] p-3.5 flex items-center gap-3">
                <img
                  src={OFFICIAL_LOGO_PATH}
                  alt="Ragnos GymOS"
                  className="h-11 w-16 rounded-lg object-contain bg-[#0B0F17] p-0.5 border border-slate-700 shrink-0"
                />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <span>{t.brandName}</span>
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#00D9F5]/15 text-[#00AEEF]">
                      v4.0
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    {language === 'ar' ? settings.taglineAr : settings.taglineEn}
                  </div>
                </div>
              </div>
            </div>

            {/* Structured Branch & Terminal Metadata */}
            <div className="mt-8 pt-5 border-t border-slate-200 dark:border-slate-800 space-y-2.5 text-xs text-slate-500 dark:text-slate-400">
              <div className="flex items-center justify-between gap-2">
                <span>{language === 'ar' ? 'ساعات العمل' : 'Hours'}</span>
                <span className="text-slate-900 dark:text-slate-200 font-medium text-end">
                  {language === 'ar'
                    ? settings.operatingHoursAr || 'النادي ٢٤ ساعة · المسبح ٥ ص – ٢ ص'
                    : settings.operatingHoursEn || 'Gym 24 Hours · Pool 5am – 2am'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span>{language === 'ar' ? 'هاتف وواتساب النادي' : 'Club / WhatsApp'}</span>
                <span className="font-mono text-slate-900 dark:text-slate-200" dir="ltr">
                  {settings.phone}
                </span>
              </div>
              {settings.instagram && (
                <div className="flex items-center justify-between">
                  <span>Instagram</span>
                  <span className="font-mono text-[#0077B6] dark:text-[#00D9F5]" dir="ltr">
                    {settings.instagram}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between">
                <span>{language === 'ar' ? 'العملة المعتمدة' : 'Currency'}</span>
                <span className="text-slate-900 dark:text-slate-200 font-medium">
                  {language === 'ar' ? 'دينار كويتي (٣ خانات عشرية)' : 'KWD (3 Decimals)'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span>{t.billing.crNo}</span>
                <span className="font-mono text-slate-900 dark:text-slate-200">
                  {settings.crNumber}
                </span>
              </div>
              <div className="pt-2 text-[11px] text-[#0077B6] dark:text-cyan-300/90 flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#00AEEF] dark:text-[#00D9F5]" />
                <span>{t.login.demoHint}</span>
              </div>
            </div>
          </div>

          {/* Right Authentication Panel */}
          <div className="order-1 lg:order-2 lg:col-span-7 p-5 sm:p-10 flex flex-col justify-center bg-white dark:bg-[#0E1116] transition-colors">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
                  {t.login.title}
                </h2>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {gymName} · {t.login.subtitle}
                </p>
              </div>
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="mt-4 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-xs text-red-700 dark:text-red-300"
              >
                {errorMsg}
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              <div>
                <label
                  htmlFor="login-username"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  {t.login.username}
                </label>
                <div className="relative">
                  <User className="h-4 w-4 text-slate-400 absolute start-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="login-username"
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="admin@ragnos.kw"
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50/50 dark:bg-[#141A24] ps-10 pe-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#00D9F5]"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="login-password"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  {t.login.password}
                </label>
                <div className="relative">
                  <Lock className="h-4 w-4 text-slate-400 absolute start-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50/50 dark:bg-[#141A24] ps-10 pe-10 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#00D9F5]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute inset-y-0 end-0 px-3 flex items-center text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="rounded border-slate-300 dark:border-slate-700 text-[#00AEEF] focus:ring-[#00D9F5]"
                  />
                  <span>{t.login.rememberMe}</span>
                </label>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#00AEEF] hover:bg-[#00D9F5] text-[#090D14] font-semibold text-sm py-2.5 px-4 transition-colors disabled:opacity-60 shadow-sm"
              >
                {loading && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>{loading ? t.login.signingIn : t.login.signIn}</span>
              </button>
            </form>
          </div>
        </div>
      </main>
    </div>
  );
}
