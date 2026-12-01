/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect } from 'react';
import { Toaster } from 'sonner';
import { AcademyModule } from './components/academy/AcademyModule';
import { ActivityLogsModule } from './components/activity/ActivityLogsModule';
import { AttendanceModule } from './components/attendance/AttendanceModule';
import { LoginScreen } from './components/auth/LoginScreen';
import { BillingModule } from './components/billing/BillingModule';
import { DashboardModule } from './components/dashboard/DashboardModule';
import { InventoryModule } from './components/inventory/InventoryModule';
import { AppShell } from './components/layout/AppShell';
import { LockersModule } from './components/lockers/LockersModule';
import { MembersModule } from './components/members/MembersModule';
import { PersonalTrainingModule } from './components/personal-training/PersonalTrainingModule';
import { PlansModule } from './components/plans/PlansModule';
import { ReportsModule } from './components/reports/ReportsModule';
import { SettingsModule } from './components/settings/SettingsModule';
import { RestrictedState } from './components/shared/UiPrimitives';
import { SupportModule } from './components/support/SupportModule';
import { TrainersModule } from './components/trainers/TrainersModule';
import { DailyVisitorsModule } from './components/visitors/DailyVisitorsModule';
import { getTranslations } from './i18n/translations';
import { buildDocumentTitle } from './lib/branding';
import { standaloneDemoBuild, subscribeGateStream } from './lib/services/ragnosService';
import { canRoleAccessSection, useRagnosStore } from './stores/useRagnosStore';

export default function App() {
  const {
    language,
    theme,
    auth,
    activeSection,
    rolePermissions,
    settings,
    oracleMode,
    hydrateFromOracle,
    refreshFromOracle,
    validateServerSession,
  } = useRagnosStore();
  const t = getTranslations(language);

  useEffect(() => {
    void hydrateFromOracle();
  }, [hydrateFromOracle]);

  useEffect(() => {
    if (oracleMode !== 'oracle-live' || !auth.authenticated || !canRoleAccessSection(auth.role, 'attendance', rolePermissions)) return;
    return subscribeGateStream(() => {
      void refreshFromOracle();
    });
  }, [auth.authenticated, auth.role, oracleMode, refreshFromOracle, rolePermissions]);

  useEffect(() => {
    if (!auth.authenticated) return;
    const validate = () => {
      if (document.visibilityState === 'visible') void validateServerSession();
    };
    const timer = window.setInterval(validate, 60_000);
    document.addEventListener('visibilitychange', validate);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', validate);
    };
  }, [auth.authenticated, validateServerSession]);

  useEffect(() => {
    const html = document.documentElement;
    html.dir = language === 'ar' ? 'rtl' : 'ltr';
    html.lang = language;
  }, [language]);

  useEffect(() => {
    document.title = buildDocumentTitle(
      settings,
      language,
      auth.authenticated ? t.nav[activeSection] : undefined
    );
  }, [settings.gymNameEn, settings.gymNameAr, language, auth.authenticated, activeSection, t.nav]);

  useEffect(() => {
    const html = document.documentElement;
    if (theme === 'dark') {
      html.classList.add('dark');
    } else {
      html.classList.remove('dark');
    }
  }, [theme]);

  const renderModule = () => {
    if (!canRoleAccessSection(auth.role, activeSection, rolePermissions)) {
      return (
        <RestrictedState
          title={t.roles.restrictedTitle}
          description={`${t.roles.restrictedDesc} (${t.roles[auth.role]})`}
        />
      );
    }

    switch (activeSection) {
      case 'dashboard':
        return <DashboardModule />;
      case 'members':
        return <MembersModule />;
      case 'plans':
        return <PlansModule />;
      case 'billing':
        return <BillingModule />;
      case 'attendance':
        return <AttendanceModule />;
      case 'personal_training':
        return <PersonalTrainingModule />;
      case 'lockers':
        return <LockersModule />;
      case 'academy':
        return <AcademyModule />;
      case 'visitors':
        return <DailyVisitorsModule />;
      case 'trainers':
        return <TrainersModule />;
      case 'inventory':
        return <InventoryModule />;
      case 'reports':
        return <ReportsModule />;
      case 'activity_logs':
        return <ActivityLogsModule />;
      case 'settings':
        return <SettingsModule />;
      case 'support':
        return <SupportModule />;
      default:
        return <DashboardModule />;
    }
  };

  return (
    <>
      <Toaster
        position={language === 'ar' ? 'bottom-left' : 'bottom-right'}
        theme={theme}
        richColors
      />
      {!auth.authenticated ? (
        <LoginScreen />
      ) : (
        <AppShell>
          {standaloneDemoBuild && (
            <p className="no-print mb-4 text-sm font-medium text-desk-secondary">{t.demoMode}</p>
          )}
          {renderModule()}
        </AppShell>
      )}
    </>
  );
}
