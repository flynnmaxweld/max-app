import React, { useEffect, lazy, Suspense } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { AppProvider, useApp } from './state/AppContext';
import { VaultGate } from './components/auth/VaultGate';
import { AppShell } from './components/shell/AppShell';
import { TodayView } from './components/today/TodayView';

const OnboardingWizard = lazy(() =>
  import('./components/auth/OnboardingWizard').then((m) => ({ default: m.OnboardingWizard })),
);
const PlanView = lazy(() =>
  import('./components/plan/PlanView').then((m) => ({ default: m.PlanView })),
);
const SearchView = lazy(() =>
  import('./components/search/SearchView').then((m) => ({ default: m.SearchView })),
);
const MoneyView = lazy(() =>
  import('./components/money/MoneyView').then((m) => ({ default: m.MoneyView })),
);
const LibraryView = lazy(() =>
  import('./components/library/LibraryView').then((m) => ({ default: m.LibraryView })),
);
const QuickAddModal = lazy(() =>
  import('./components/modals/QuickAddModal').then((m) => ({ default: m.QuickAddModal })),
);
const CommandPalette = lazy(() =>
  import('./components/modals/CommandPalette').then((m) => ({ default: m.CommandPalette })),
);
const ConflictModal = lazy(() =>
  import('./components/modals/ConflictModal').then((m) => ({ default: m.ConflictModal })),
);
const SettingsModal = lazy(() =>
  import('./components/settings/SettingsModal').then((m) => ({ default: m.SettingsModal })),
);
const ReviewReportModal = lazy(() =>
  import('./components/settings/ReviewReportModal').then((m) => ({ default: m.ReviewReportModal })),
);

const ActiveView: React.FC = () => {
  const { activeTab } = useApp();

  switch (activeTab) {
    case 'today':
      return <TodayView />;
    case 'plan':
      return (
        <Suspense fallback={<div className="card-subtle">Loading Plan…</div>}>
          <PlanView />
        </Suspense>
      );
    case 'money':
      return (
        <Suspense fallback={<div className="card-subtle">Loading Money…</div>}>
          <MoneyView />
        </Suspense>
      );
    case 'library':
      return (
        <Suspense fallback={<div className="card-subtle">Loading Library…</div>}>
          <LibraryView />
        </Suspense>
      );
    case 'search':
      return (
        <Suspense fallback={<div className="card-subtle">Loading Search…</div>}>
          <SearchView />
        </Suspense>
      );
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
    return (
      <Suspense fallback={<div className="vault-gate"><div className="vault-card">Loading…</div></div>}>
        <OnboardingWizard />
      </Suspense>
    );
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
