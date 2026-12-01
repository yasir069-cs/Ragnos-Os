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
  Sun,
  UserCheck,
  UserCog,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { getTranslations } from '../../i18n/translations';
import { buildDocumentTitle, normalizeDisplayDigits, resolveGymDisplayName } from '../../lib/branding';
import {
  canRoleAccessSection,
  filterNotificationsForRole,
  useRagnosStore,
} from '../../stores/useRagnosStore';
import type { NavSection } from '../../types/ragnos';
import { BrandLogo } from '../shared/BrandLogo';

const NAV_ITEMS: Array<{ id: NavSection; icon: React.ComponentType<{ className?: string; size?: number; strokeWidth?: number }> }> = [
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
  const isAr = language === 'ar';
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
    <div className="flex h-full flex-col border-e border-desk-line bg-desk-nav">
      <div className={`flex min-h-16 shrink-0 items-center gap-2 border-b border-desk-line ${
        collapsed ? 'flex-col py-3' : 'justify-between px-4'
      }`}>
        <div className="flex min-w-0 items-center gap-3">
          <BrandLogo
            src={settings.logoUrl}
            alt={activeGymName}
            backdrop={settings.logoBackdrop}
            className={collapsed ? 'h-8 w-12 rounded-md' : 'h-9 w-14 rounded-md'}
            imgClassName="p-0"
          />
          {!collapsed && (
            <div className="truncate text-sm font-semibold"><bdi>{t.brandName}</bdi></div>
          )}
        </div>
        <button
          type="button"
          onClick={toggleSidebarCollapsed}
          aria-label={collapsed ? t.nav.expandSidebar : t.nav.collapseSidebar}
          title={collapsed ? t.nav.expandSidebar : t.nav.collapseSidebar}
          aria-expanded={!collapsed}
          data-testid="sidebar-collapse-toggle"
          className="desk-control hidden w-8 shrink-0 border-transparent bg-transparent px-0 lg:inline-flex"
        >
          {collapsed
            ? <PanelLeftOpen size={16} strokeWidth={1.5} className="rtl:-scale-x-100" />
            : <PanelLeftClose size={16} strokeWidth={1.5} className="rtl:-scale-x-100" />}
        </button>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          aria-label={isAr ? 'إغلاق قائمة التنقل' : 'Close navigation menu'}
          className="desk-control w-9 shrink-0 px-0 lg:hidden"
        >
          <X size={16} strokeWidth={1.5} />
        </button>
      </div>

      <nav
        aria-label={isAr ? 'التنقل الرئيسي' : 'Main navigation'}
        className={`flex-1 space-y-1 overflow-y-auto py-4 ${collapsed ? 'px-2' : 'px-3'}`}
      >
        {NAV_ITEMS.filter(({ id }) =>
          id !== 'activity_logs' || auth.role === 'master_key' || auth.role === 'admin'
        ).map(({ id, icon: Icon }) => {
          const allowed = canRoleAccessSection(auth.role, id, rolePermissions);
          const isActive = activeSection === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => handleNavClick(id)}
              title={t.nav[id]}
              aria-label={t.nav[id]}
              aria-current={isActive ? 'page' : undefined}
              className={`flex min-h-9 w-full items-center rounded-lg border px-3 text-sm transition-colors ${
                collapsed ? 'justify-center' : 'justify-between gap-2 text-start'
              } ${
                isActive
                  ? 'border-desk-line bg-desk-raised font-medium text-desk-ink'
                  : `border-transparent hover:bg-desk-panel hover:text-desk-ink ${allowed ? 'text-desk-secondary' : 'text-desk-muted'}`
              }`}
            >
              <span className="flex min-w-0 items-center gap-2">
                <Icon
                  size={16}
                  strokeWidth={1.5}
                  className={isActive ? 'shrink-0 text-desk-accent' : 'shrink-0 text-desk-muted'}
                />
                {!collapsed && <span className="truncate">{t.nav[id]}</span>}
              </span>
              {!collapsed && !allowed && (
                <span className="text-xs text-desk-muted">{isAr ? 'مقيد' : 'Locked'}</span>
              )}
            </button>
          );
        })}
      </nav>

      <div className={`flex shrink-0 items-center border-t border-desk-line p-3 ${
        collapsed ? 'justify-center' : 'justify-between gap-2'
      }`}>
        {!collapsed && (
          <div className="min-w-0">
            <div className="truncate text-sm font-medium">
              <bdi>{isAr ? auth.displayNameAr : auth.displayNameEn}</bdi>
            </div>
            <div className="truncate text-xs text-desk-muted">{t.roles[auth.role]}</div>
            <div className="truncate text-xs text-desk-muted"><bdi>{auth.username}</bdi></div>
          </div>
        )}
        <button
          type="button"
          onClick={logout}
          aria-label={t.common.signOut}
          title={t.common.signOut}
          className="desk-control w-9 shrink-0 px-0"
        >
          <LogOut size={16} strokeWidth={1.5} className="rtl:-scale-x-100" />
        </button>
      </div>
    </div>
  );

  return (
    <div className="desk-ui print-shell flex min-h-dvh bg-desk-page text-desk-ink">
      <aside className={`no-print sticky top-0 hidden h-dvh shrink-0 lg:block ${sidebarCollapsed ? 'w-[72px]' : 'w-64'}`}>
        {renderSidebarContent(sidebarCollapsed)}
      </aside>

      {mobileOpen && (
        <div
          className="no-print fixed inset-0 z-50 flex lg:hidden"
          onKeyDown={(event) => {
            if (event.key === 'Escape') setMobileOpen(false);
          }}
        >
          <div className="h-full w-64 max-w-[84vw]">{renderSidebarContent(false)}</div>
          <button
            type="button"
            aria-label={isAr ? 'إغلاق قائمة التنقل' : 'Close sidebar overlay'}
            onClick={() => setMobileOpen(false)}
            className="flex-1 bg-black/55"
          />
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-30 flex min-h-16 items-center justify-between gap-2 border-b border-desk-line bg-desk-nav px-4 sm:gap-4 sm:px-6 xl:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => {
                setMobileOpen(true);
                setNotifOpen(false);
              }}
              aria-label={isAr ? 'فتح قائمة التنقل' : 'Open navigation menu'}
              aria-expanded={mobileOpen}
              className="desk-control w-9 shrink-0 px-0 lg:hidden"
            >
              <Menu size={16} strokeWidth={1.5} />
            </button>

            <div className="min-w-0">
              <div className="flex min-w-0 items-center gap-2">
                <span data-testid="app-header-gym-name" className="hidden truncate text-sm text-desk-muted sm:inline">
                  <bdi>{activeGymName}</bdi>
                </span>
                <span aria-hidden="true" className="hidden text-desk-muted sm:inline">/</span>
                <span className="truncate text-sm font-medium">{t.nav[activeSection]}</span>
              </div>
              <div className="hidden items-center gap-1 text-xs text-desk-muted sm:flex">
                <MapPin size={16} strokeWidth={1.5} className="shrink-0" />
                <span data-testid="app-header-gym-location" className="truncate"><bdi>{normalizeDisplayDigits(activeGymLocation)}</bdi></span>
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setNotifOpen((open) => !open)}
              aria-label={t.notifications.title}
              aria-expanded={notifOpen}
              data-testid="notifications-trigger"
              className="desk-control relative w-9 px-0"
            >
              <Bell size={16} strokeWidth={1.5} />
              {unreadCount > 0 && (
                <span className="absolute -end-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-md bg-desk-fill px-1 text-xs tabular-nums text-desk-on-fill">
                  {unreadCount}
                </span>
              )}
            </button>

            {notifOpen && (
              <div
                data-testid="notifications-dropdown"
                className="desk-panel absolute end-4 top-full z-50 mt-2 w-[calc(100vw-2rem)] max-w-sm shadow-lg dark:shadow-none sm:end-6 xl:end-8"
                onKeyDown={(event) => {
                  if (event.key === 'Escape') setNotifOpen(false);
                }}
              >
                <div className="flex items-start justify-between gap-3 border-b border-desk-line px-4 py-3">
                  <div>
                    <div className="text-sm font-semibold">{t.notifications.title}</div>
                    <div className="text-xs text-desk-muted">{t.notifications.privacyScoped}</div>
                  </div>
                  {unreadCount > 0 && (
                    <button
                      type="button"
                      onClick={() => markAllNotificationsRead(visibleNotifications.map((n) => n.id))}
                      className="inline-flex shrink-0 items-center gap-2 rounded text-xs font-medium text-desk-accent hover:underline"
                    >
                      <CheckCheck size={16} strokeWidth={1.5} />
                      {isAr ? 'تحديد الكل كمقروء' : 'Mark all read'}
                    </button>
                  )}
                </div>

                <div className="max-h-80 divide-y divide-desk-line overflow-y-auto rounded-b-xl">
                  {visibleNotifications.length === 0 ? (
                    <div className="p-6 text-center text-sm text-desk-muted">{t.notifications.empty}</div>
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
                          className={`flex w-full items-start gap-3 px-4 py-3 text-start transition-colors hover:bg-desk-raised ${isRead ? 'text-desk-muted' : 'text-desk-ink'}`}
                        >
                          <span className={`mt-2 size-2 shrink-0 rounded-full ${isRead ? 'bg-transparent' : 'bg-desk-fill'}`} />
                          <span className="min-w-0 flex-1">
                            <span className="flex flex-wrap items-baseline justify-between gap-x-2">
                              <span className="text-sm font-medium"><bdi>{isAr ? n.titleAr : n.titleEn}</bdi></span>
                              <bdi dir="ltr" className="font-mono text-xs text-desk-muted">
                                {n.createdAt.split(' ')[1] ?? n.createdAt}
                              </bdi>
                            </span>
                            <span className="mt-1 block text-xs leading-relaxed text-desk-secondary">
                              <bdi>{isAr ? n.bodyAr : n.bodyEn}</bdi>
                            </span>
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            )}

            <button type="button" onClick={toggleLanguage} className="desk-control text-sm">
              <Globe size={16} strokeWidth={1.5} className="hidden sm:inline" />
              <span lang={isAr ? 'en' : 'ar'}>{isAr ? t.common.english : t.common.arabic}</span>
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? t.common.lightMode : t.common.darkMode}
              className="desk-control w-9 px-0"
            >
              {theme === 'dark' ? <Sun size={16} strokeWidth={1.5} /> : <Moon size={16} strokeWidth={1.5} />}
            </button>
          </div>
        </header>

        <main className="mx-auto w-full min-w-0 max-w-[1600px] flex-1 p-4 sm:p-6 xl:px-8">
          {children}
        </main>
      </div>
    </div>
  );
}
