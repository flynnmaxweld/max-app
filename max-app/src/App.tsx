import React, { useEffect, lazy, Suspense } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { AppProvider, useApp } from './state/AppContext';
import { VaultGate } from './components/auth/VaultGate';
import { OnboardingWizard } from './components/auth/OnboardingWizard';
import { AppShell } from './components/shell/AppShell';
import { TodayView } from './components/today/TodayView';
import { PlanView } from './components/plan/PlanView';
import { SearchView } from './components/search/SearchView';
import { QuickAddModal } from './components/modals/QuickAddModal';
import { CommandPalette } from './components/modals/CommandPalette';
import { ConflictModal } from './components/modals/ConflictModal';
import { SettingsModal } from './components/settings/SettingsModal';
import { ReviewReportModal } from './components/settings/ReviewReportModal';

const MoneyView = lazy(() => import('./components/money/MoneyView').then(m => ({ default: m.MoneyView })));
const LibraryView = lazy(() => import('./components/library/LibraryView').then(m => ({ default: m.LibraryView })));

const ActiveView: React.FC = () => {
  const { activeTab } = useApp();

  switch (activeTab) {
    case 'today':
      return <TodayView />;
    case 'plan':
      return <PlanView />;
    case 'money':
      return (
        <Suspense fallback={<div className="p-8 text-center text-stone-500">Loading Money…</div>}>
          <MoneyView />
        </Suspense>
      );
    case 'library':
      return (
        <Suspense fallback={<div className="p-8 text-center text-stone-500">Loading Library…</div>}>
          <LibraryView />
        </Suspense>
      );
    case 'search':
      return <SearchView />;
  }
};

const MaxRoot: React.FC = () => {
  const {
    vaultStatus,
    settings,
    activeTab,
    setActiveTab,
    quickAddOpen,
    setQuickAddOpen,
    commandPaletteOpen,
    setCommandPaletteOpen,
    settingsOpen,
    setSettingsOpen,
    conflictModalOpen,
    setConflictModalOpen,
    reviewReportOpen,
    setReviewReportOpen,
  } = useApp();

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let cancelled = false;
    let handle: { remove: () => Promise<void> } | null = null;

    void CapacitorApp.addListener('backButton', ({ canGoBack }) => {
      if (commandPaletteOpen) {
        setCommandPaletteOpen(false);
      } else if (quickAddOpen) {
        setQuickAddOpen(false);
      } else if (conflictModalOpen) {
        setConflictModalOpen(false);
      } else if (reviewReportOpen) {
        setReviewReportOpen(false);
      } else if (settingsOpen) {
        setSettingsOpen(false);
      } else if (vaultStatus === 'unlocked' && activeTab !== 'today') {
        setActiveTab('today');
      } else if (canGoBack) {
        window.history.back();
      } else {
        void CapacitorApp.exitApp();
      }
    }).then((listener) => {
      if (cancelled) {
        void listener.remove();
      } else {
        handle = listener;
      }
    });

    return () => {
      cancelled = true;
      if (handle) {
        void handle.remove();
      }
    };
  }, [
    vaultStatus,
    activeTab,
    setActiveTab,
    quickAddOpen,
    setQuickAddOpen,
    commandPaletteOpen,
    setCommandPaletteOpen,
    settingsOpen,
    setSettingsOpen,
    conflictModalOpen,
    setConflictModalOpen,
    reviewReportOpen,
    setReviewReportOpen,
  ]);

  if (vaultStatus !== 'unlocked') {
    return <VaultGate />;
  }

  if (settings.onboardingCompleted === false) {
    return <OnboardingWizard />;
  }

  return (
    <AppShell>
      <Suspense fallback={<div className="card-subtle" style={{ margin: 16 }}>Loading…</div>}>
        <ActiveView />
        <QuickAddModal />
        <CommandPalette />
        <ConflictModal />
        <SettingsModal />
        <ReviewReportModal />
      </Suspense>
    </AppShell>
  );
};

export const App: React.FC = () => {
  return (
    <AppProvider>
      <MaxRoot />
    </AppProvider>
  );
};

export default App;
