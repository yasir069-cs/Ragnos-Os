import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Bell,
  CheckCheck,
  ClipboardCheck,
  ClipboardList,
  CreditCard,
  Dumbbell,
  Globe,
  GraduationCap,
  LayoutDashboard,
  LifeBuoy,
  Lock,
  LogOut,
  MapPin,
  Menu,
  Moon,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Settings as SettingsIcon,
  Shield,
  Sun,
  UserCheck,
  UserCog,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { getTranslations } from '../../i18n/translations';
import { buildDocumentTitle, resolveGymDisplayName } from '../../lib/branding';
import {
  canRoleAccessSection,
  filterNotificationsForRole,
  useRagnosStore,
} from '../../stores/useRagnosStore';
import type { NavSection } from '../../types/ragnos';
import { BrandLogo } from '../shared/BrandLogo';

const NAV_ITEMS: Array<{ id: NavSection; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'dashboard', icon: LayoutDashboard },
  { id: 'members', icon: Users },
  { id: 'plans', icon: Dumbbell },
  { id: 'billing', icon: CreditCard },
  { id: 'attendance', icon: ClipboardCheck },
  { id: 'personal_training', icon: UserCog },
  { id: 'lockers', icon: Lock },
  { id: 'academy', icon: GraduationCap },
  { id: 'visitors', icon: UserPlus },
  { id: 'trainers', icon: UserCheck },
  { id: 'inventory', icon: Package },
  { id: 'reports', icon: BarChart3 },
  { id: 'activity_logs', icon: ClipboardList },
  { id: 'settings', icon: SettingsIcon },
  { id: 'support', icon: LifeBuoy },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const {
    language,
    toggleLanguage,
    theme,
    toggleTheme,
    auth,
    logout,
    activeSection,
    setActiveSection,
    settings,
    rolePermissions,
    notifications,
    readNotificationIds,
    markNotificationRead,
    markAllNotificationsRead,
  } = useRagnosStore();
  const t = getTranslations(language);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('ragnos_sidebar_collapsed') === 'true';
    } catch {
      return false;
    }
  });

  const toggleSidebarCollapsed = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('ragnos_sidebar_collapsed', String(next));
      } catch {
        // Ignore storage restriction
      }
      return next;
    });
  };

  const visibleNotifications = useMemo(
    () => filterNotificationsForRole(notifications, auth.role, rolePermissions),
    [notifications, auth.role, rolePermissions]
  );

  const unreadCount = visibleNotifications.filter(
    (n) => !readNotificationIds.includes(n.id)
  ).length;

  const handleNavClick = (section: NavSection) => {
    setActiveSection(section);
    setMobileOpen(false);
    setNotifOpen(false);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const activeGymName = resolveGymDisplayName(settings, language);
  const activeGymLocation =
    (language === 'ar' ? settings.addressAr : settings.addressEn)?.trim() ||
    (language === 'ar' ? 'الكويت' : 'Kuwait');

  useEffect(() => {
    document.title = buildDocumentTitle(settings, language, t.nav[activeSection]);
  }, [settings, language, activeSection, t]);

  const renderSidebarContent = (collapsed: boolean) => (
    <div className="h-full flex flex-col bg-[#0E1116] text-slate-100 border-e border-slate-800/80">
      {/* Compact Brand Header */}
      <div
        className={`py-4 border-b border-slate-800/80 flex items-center ${
          collapsed ? 'flex-col gap-2 px-2 justify-center' : 'px-4 justify-between gap-2'
        }`}
      >
        <div className={`flex items-center gap-2.5 min-w-0 ${collapsed ? 'justify-center' : ''}`}>
          <BrandLogo
            src={settings.logoUrl}
            alt={activeGymName}
            backdrop={settings.logoBackdrop}
            className={collapsed ? 'h-9 w-11 rounded-lg' : 'h-10 w-14 rounded-lg'}
            imgClassName="p-1"
          />
          {!collapsed && (
            <div className="min-w-0">
              <div className="text-sm font-bold tracking-tight text-white truncate">
                {activeGymName}
              </div>
              <div className="text-[10.5px] text-slate-400 truncate">
                {t.login.poweredBy}
              </div>
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={toggleSidebarCollapsed}
          aria-label={collapsed ? t.nav.expandSidebar : t.nav.collapseSidebar}
          title={collapsed ? t.nav.expandSidebar : t.nav.collapseSidebar}
          data-testid="sidebar-collapse-toggle"
          className="hidden lg:flex h-8 w-8 rounded-lg items-center justify-center text-slate-400 hover:text-[#00D9F5] hover:bg-slate-800 transition-colors shrink-0"
        >
          {collapsed ? (
            <PanelLeftOpen className="h-4 w-4 rtl:rotate-180" />
          ) : (
            <PanelLeftClose className="h-4 w-4 rtl:rotate-180" />
          )}
        </button>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          aria-label="Close navigation menu"
          className="lg:hidden h-8 w-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-white hover:bg-slate-800"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Navigation Links */}
      <nav
        aria-label="Main navigation"
        className={`flex-1 overflow-y-auto py-4 space-y-1 ${collapsed ? 'px-2' : 'px-3'}`}
      >
        {NAV_ITEMS.filter(({ id }) => {
          // Module 9: Activity Logs nav item is hidden completely from non-Admin/Owner roles
          if (id === 'activity_logs') {
            return auth.role === 'master_key' || auth.role === 'admin';
          }
          return true;
        }).map(({ id, icon: Icon }) => {
          const allowed = canRoleAccessSection(auth.role, id, rolePermissions);
          const isActive = activeSection === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => handleNavClick(id)}
              title={t.nav[id]}
              aria-label={t.nav[id]}
              className={`w-full flex items-center ${
                collapsed ? 'justify-center px-2 py-2.5' : 'justify-between gap-2.5 px-3 py-2'
              } rounded-xl text-xs font-medium transition-colors whitespace-nowrap ${
                isActive
                  ? 'bg-[#00D9F5]/15 text-[#00D9F5] border border-[#00D9F5]/30'
                  : allowed
                    ? 'text-slate-300 hover:text-white hover:bg-slate-800/70 border border-transparent'
                    : 'text-slate-500 hover:bg-slate-900/60 border border-transparent opacity-70'
              }`}
            >
              <span className={`flex items-center ${collapsed ? 'justify-center' : 'gap-2.5 truncate'}`}>
                <Icon className="h-4 w-4 shrink-0" />
                {!collapsed && <span className="truncate">{t.nav[id]}</span>}
              </span>
              {!collapsed && !allowed && (
                <span className="text-[10px] text-amber-400/80">
                  {language === 'ar' ? 'مقيد' : 'Locked'}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Bottom Authenticated Operator Card */}
      <div className="p-3 border-t border-slate-800/80 space-y-2 bg-[#090D14]/60">
        {collapsed ? (
          <div className="flex flex-col items-center gap-2">
            <button
              type="button"
              onClick={logout}
              aria-label={t.common.signOut}
              title={`${language === 'ar' ? auth.displayNameAr : auth.displayNameEn} · ${t.common.signOut}`}
              className="h-8 w-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-red-400 hover:bg-slate-800 transition-colors shrink-0"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#00D9F5]/15 text-[#00D9F5] text-[10px] font-semibold">
                  {t.roles[auth.role]}
                </span>
              </div>
              <div className="text-xs font-medium text-white truncate mt-1.5">
                {language === 'ar' ? auth.displayNameAr : auth.displayNameEn}
              </div>
              <div className="text-[11px] text-slate-400 truncate">{auth.username}</div>
            </div>
            <button
              type="button"
              onClick={logout}
              aria-label={t.common.signOut}
              title={t.common.signOut}
              className="h-8 w-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-red-400 hover:bg-slate-800 transition-colors shrink-0"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="print-shell min-h-screen flex bg-[#F4F5F7] dark:bg-[#090D14] text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden lg:block shrink-0 sticky top-0 h-screen no-print transition-all duration-200 ${
          sidebarCollapsed ? 'w-[72px]' : 'w-64'
        }`}
      >
        {renderSidebarContent(sidebarCollapsed)}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div className="w-64 h-full shadow-2xl">{renderSidebarContent(false)}</div>
          <button
            type="button"
            aria-label="Close sidebar overlay"
            onClick={() => setMobileOpen(false)}
            className="flex-1 bg-black/50"
          />
        </div>
      )}

      {/* Main Workspace */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar Contract */}
        <header className="sticky top-0 z-30 bg-white/95 dark:bg-[#0E1116]/95 backdrop-blur border-b border-slate-200 dark:border-slate-800 px-3 sm:px-6 py-2.5 sm:py-3 flex items-center justify-between gap-2 sm:gap-4 no-print">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden h-9 w-9 rounded-lg border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300 shrink-0"
            >
              <Menu className="h-4 w-4" />
            </button>
            <BrandLogo
              src={settings.logoUrl}
              alt={activeGymName}
              backdrop={settings.logoBackdrop}
              className="h-9 w-12 sm:h-10 sm:w-14 rounded-lg"
              imgClassName="p-0.5 sm:p-1"
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  data-testid="app-header-gym-name"
                  className="text-sm sm:text-base font-extrabold tracking-tight text-slate-950 dark:text-white truncate"
                >
                  {activeGymName}
                </span>
                <span
                  aria-hidden="true"
                  className="hidden sm:inline text-slate-300 dark:text-slate-700 shrink-0"
                >
                  ·
                </span>
                <span className="hidden sm:inline text-xs text-[#0077B6] dark:text-[#00D9F5] font-semibold truncate">
                  {t.nav[activeSection]}
                </span>
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate flex items-center gap-1 mt-0.5">
                <span className="sm:hidden text-[#0077B6] dark:text-[#00D9F5] font-semibold truncate">
                  {t.nav[activeSection]}
                </span>
                <MapPin className="hidden sm:inline-block h-3 w-3 text-[#FF6B2C] shrink-0" />
                <span
                  data-testid="app-header-gym-location"
                  className="hidden sm:inline truncate"
                >
                  {activeGymLocation}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 relative">
            {/* Role-Scoped Notification Bell */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
                aria-label={t.notifications.title}
                data-testid="notifications-trigger"
                className="relative h-8 w-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#141A24] flex items-center justify-center hover:border-[#00D9F5] transition-colors"
              >
                <Bell className="h-4 w-4 text-slate-700 dark:text-slate-200" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -end-1 min-w-[16px] h-4 px-1 rounded-full bg-[#FF6B2C] text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div
                  data-testid="notifications-dropdown"
                  className="absolute end-0 mt-2 w-[calc(100vw-1.5rem)] max-w-sm sm:w-96 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#11161F] shadow-2xl overflow-hidden z-50"
                >
                  <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 bg-slate-50 dark:bg-[#0E1116]">
                    <div>
                      <div className="text-xs font-bold flex items-center gap-1.5">
                        <span>{t.notifications.title}</span>
                        <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-[#00D9F5]/15 text-[#00AEEF]">
                          {t.roles[auth.role]}
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400 flex items-center gap-1 mt-0.5">
                        <Shield className="h-3 w-3 text-emerald-500" />
                        <span>{t.notifications.privacyScoped}</span>
                      </div>
                    </div>
                    {visibleNotifications.length > 0 && unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          markAllNotificationsRead(visibleNotifications.map((n) => n.id))
                        }
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-[#00AEEF] hover:underline"
                      >
                        <CheckCheck className="h-3.5 w-3.5" />
                        <span>{language === 'ar' ? 'تحديد الكل كمقروء' : 'Mark read'}</span>
                      </button>
                    )}
                  </div>

                  <div className="max-h-80 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800">
                    {visibleNotifications.length === 0 ? (
                      <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                        {t.notifications.empty}
                      </div>
                    ) : (
                      visibleNotifications.map((n) => {
                        const isRead = readNotificationIds.includes(n.id);
                        return (
                          <button
                            key={n.id}
                            type="button"
                            onClick={() => {
                              markNotificationRead(n.id);
                              if (canRoleAccessSection(auth.role, n.targetSection, rolePermissions)) {
                                setActiveSection(n.targetSection);
                              }
                              setNotifOpen(false);
                            }}
                            className={`w-full text-start px-4 py-3 hover:bg-slate-50 dark:hover:bg-[#161D29] transition-colors flex items-start gap-2.5 ${
                              isRead ? 'opacity-70' : 'bg-[#00D9F5]/[0.04]'
                            }`}
                          >
                            <span
                              className={`mt-1.5 h-2 w-2 rounded-full shrink-0 ${
                                n.category === 'financial'
                                  ? 'bg-[#D4AF37]'
                                  : n.category === 'stock'
                                    ? 'bg-[#FF6B2C]'
                                    : n.category === 'training'
                                      ? 'bg-[#00D9F5]'
                                      : n.category === 'support'
                                        ? 'bg-purple-500'
                                        : 'bg-emerald-500'
                              }`}
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                                  {language === 'ar' ? n.titleAr : n.titleEn}
                                </span>
                                <span className="text-[10px] font-mono text-slate-400 shrink-0">
                                  {n.createdAt.split(' ')[1] ?? n.createdAt}
                                </span>
                              </div>
                              <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5 leading-snug">
                                {language === 'ar' ? n.bodyAr : n.bodyEn}
                              </p>
                            </div>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={toggleLanguage}
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#141A24] text-xs font-medium hover:border-[#00D9F5] transition-colors whitespace-nowrap"
            >
              <Globe className="h-3.5 w-3.5 text-[#00AEEF]" />
              <span>{language === 'en' ? 'العربية' : 'English'}</span>
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? t.common.lightMode : t.common.darkMode}
              className="h-8 w-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#141A24] flex items-center justify-center hover:border-[#00D9F5] transition-colors"
            >
              {theme === 'dark' ? (
                <Sun className="h-4 w-4 text-amber-400" />
              ) : (
                <Moon className="h-4 w-4 text-slate-700" />
              )}
            </button>
          </div>
        </header>

        <main className="flex-1 p-3.5 sm:p-6 xl:px-8 2xl:px-10 max-w-[1920px] w-full mx-auto min-w-0">
          {children}
        </main>
      </div>
    </div>
  );
}
