import React, { useCallback, useEffect, useState } from 'react';
import {
  FileBarChart2,
  FolderKanban,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  ReceiptText,
  RefreshCw,
  Users,
  Wallet,
  WifiOff,
  X,
} from 'lucide-react';
import { CashAndExpensesView } from './components/CashAndExpensesView';
import { CategoriesCampaignsView } from './components/CategoriesCampaignsView';
import { ChoristersView } from './components/ChoristersView';
import { ClosuresAuditSettingsView } from './components/ClosuresAuditSettingsView';
import { ContributionsView } from './components/ContributionsView';
import { DashboardView } from './components/DashboardView';
import { LoginScreen } from './components/LoginScreen';
import { PWAInstallButton } from './components/PWAInstallButton';
import { ReportsView } from './components/ReportsView';
import { ToastContainer, type ToastMessage } from './components/Toast';
import { AuthProvider, useAuth } from './context/AuthContext';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { choraleRepo } from './services/choraleRepository';
import type {
  AppSettings,
  AuditLog,
  Campaign,
  CampaignParticipant,
  CashSummary,
  CashTransaction,
  Chorister,
  Contribution,
  ContributionCategory,
  Expense,
  ExpenseCategory,
  MonthlyClosure,
  Profile,
} from './types/database';
import { CHOIR_OFFICIAL_NAME, DEFAULT_LOGO_ASSET, resolveParishMention } from './utils/formatters';

type NavTab =
  | 'dashboard'
  | 'choristers'
  | 'campaigns'
  | 'contributions'
  | 'cash'
  | 'reports'
  | 'governance';

const NAV_ITEMS: Array<{ id: NavTab; label: string; shortLabel: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'dashboard', label: 'Tableau de bord', shortLabel: 'Accueil', icon: LayoutDashboard },
  { id: 'choristers', label: 'Choristes', shortLabel: 'Choristes', icon: Users },
  { id: 'contributions', label: 'Contributions', shortLabel: 'Cotisations', icon: ReceiptText },
  { id: 'cash', label: 'Caisse & Dépenses', shortLabel: 'Caisse', icon: Wallet },
  { id: 'campaigns', label: 'Catégories & Campagnes', shortLabel: 'Campagnes', icon: FolderKanban },
  { id: 'reports', label: 'Rapports PDF / Excel', shortLabel: 'Rapports', icon: FileBarChart2 },
  { id: 'governance', label: 'Clôture, Audit & Comptes', shortLabel: 'Audit', icon: Lock },
];

const ChoraleAppShell: React.FC = () => {
  const { profile, loading: authLoading, isAdmin, signOut } = useAuth();
  const { isOnline, verifyConnectivity, checking } = useOnlineStatus();

  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [showMobileDrawer, setShowMobileDrawer] = useState(false);
  const [openContribForm, setOpenContribForm] = useState(false);
  const [openExpenseForm, setOpenExpenseForm] = useState(false);

  const [dataLoading, setDataLoading] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  // États métier réels depuis Supabase PostgreSQL
  const [cashSummary, setCashSummary] = useState<CashSummary | null>(null);
  const [choristers, setChoristers] = useState<Chorister[]>([]);
  const [categories, setCategories] = useState<ContributionCategory[]>([]);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [participants, setParticipants] = useState<CampaignParticipant[]>([]);
  const [contributions, setContributions] = useState<Contribution[]>([]);
  const [expenseCategories, setExpenseCategories] = useState<ExpenseCategory[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [transactions, setTransactions] = useState<CashTransaction[]>([]);
  const [closures, setClosures] = useState<MonthlyClosure[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [customLogoUrl, setCustomLogoUrl] = useState<string | null>(null);

  const notify = useCallback((type: ToastMessage['type'], title: string, description?: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev, { id, type, title, description }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 6000);
  }, []);

  const loadAllData = useCallback(async () => {
    if (!profile) return;
    setDataLoading(true);
    setDataError(null);
    try {
      const [
        summaryRes,
        choristersRes,
        catRes,
        campRes,
        partRes,
        contribRes,
        expCatRes,
        expRes,
        txRes,
        closuresRes,
        auditRes,
        profilesRes,
        settingsRes,
      ] = await Promise.all([
        choraleRepo.getCashSummary(),
        choraleRepo.getChoristers(),
        choraleRepo.getContributionCategories(),
        choraleRepo.getCampaigns(),
        choraleRepo.getCampaignParticipants(),
        choraleRepo.getContributions(),
        choraleRepo.getExpenseCategories(),
        choraleRepo.getExpenses(),
        choraleRepo.getCashTransactions(),
        choraleRepo.getMonthlyClosures(),
        choraleRepo.getAuditLogs(200),
        choraleRepo.getProfiles(),
        choraleRepo.getSettings(),
      ]);

      setCashSummary(summaryRes);
      setChoristers(choristersRes);
      setCategories(catRes);
      setCampaigns(campRes);
      setParticipants(partRes);
      setContributions(contribRes);
      setExpenseCategories(expCatRes);
      setExpenses(expRes);
      setTransactions(txRes);
      setClosures(closuresRes);
      setAuditLogs(auditRes);
      setProfiles(profilesRes);
      setSettings(settingsRes);

      if (settingsRes?.logo_storage_path) {
        const signed = await choraleRepo.getSignedFileUrl(settingsRes.logo_storage_path);
        setCustomLogoUrl(signed);
      } else {
        setCustomLogoUrl(null);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Impossible de charger les données Supabase.';
      setDataError(msg);
    } finally {
      setDataLoading(false);
    }
  }, [profile]);

  useEffect(() => {
    if (profile) {
      void loadAllData();
    }
  }, [profile, loadAllData]);

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <div className="text-center">
          <img
            src={DEFAULT_LOGO_ASSET}
            alt="Chorale Anuarite"
            referrerPolicy="no-referrer"
            className="mx-auto h-14 w-14 rounded-2xl border border-slate-200 bg-white object-cover shadow-sm"
          />
          <p className="mt-4 font-display text-base font-semibold text-slate-900">
            {CHOIR_OFFICIAL_NAME}
          </p>
          <p className="mt-1 text-xs text-slate-500">Vérification de session Supabase...</p>
        </div>
      </div>
    );
  }

  if (!profile) {
    return <LoginScreen isOnline={isOnline} />;
  }

  const currentNav = NAV_ITEMS.find((n) => n.id === activeTab);

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-clip bg-slate-50 text-slate-900 lg:flex">
      {/* Sidebar Desktop */}
      <aside className="hidden w-64 shrink-0 flex-col justify-between border-r border-slate-200 bg-white lg:flex">
        <div>
          <div className="flex items-center gap-3 border-b border-slate-100 px-5 py-5">
            <img
              src={customLogoUrl || DEFAULT_LOGO_ASSET}
              alt="Logo Chorale Anuarite"
              referrerPolicy="no-referrer"
              className={`h-10 w-10 rounded-xl border border-slate-200 bg-white ${customLogoUrl ? 'object-contain p-1' : 'object-cover'}`}
            />
            <div className="min-w-0">
              <p className="truncate font-display text-base font-bold text-slate-900">
                {CHOIR_OFFICIAL_NAME}
              </p>
              <p className="line-clamp-2 text-[11px] leading-tight text-slate-500">
                {resolveParishMention(settings?.parish_name)}
              </p>
            </div>
          </div>

          <nav className="space-y-1 p-3" aria-label="Navigation principale">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3.5 text-left text-sm font-medium transition whitespace-nowrap ${
                    active
                      ? 'bg-blue-900 text-white'
                      : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="space-y-3 border-t border-slate-100 p-4">
          <div className="text-xs">
            <p className="truncate font-semibold text-slate-900">{profile.full_name}</p>
            <p className="text-slate-500">
              {isAdmin ? 'Administrateur / Trésorier' : 'Compte Lecture seule'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void signOut()}
            className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <LogOut className="h-4 w-4" />
            <span>Déconnexion</span>
          </button>
        </div>
      </aside>

      {/* Colonne principale */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top App Bar */}
        <header className="sticky top-0 z-30 flex min-h-14 pt-safe items-center justify-between gap-3 border-b border-slate-200 bg-white/95 px-4 backdrop-blur-md lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <img
              src={customLogoUrl || DEFAULT_LOGO_ASSET}
              alt="Logo"
              referrerPolicy="no-referrer"
              className={`h-8 w-8 rounded-lg border border-slate-200 lg:hidden ${customLogoUrl ? 'object-contain p-0.5' : 'object-cover'}`}
            />
            <h1 className="truncate font-display text-base font-bold text-slate-900 lg:text-lg">
              {currentNav?.label || CHOIR_OFFICIAL_NAME}
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton />
            <button
              type="button"
              onClick={() => void loadAllData()}
              disabled={dataLoading}
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              aria-label="Actualiser les données"
              title="Actualiser depuis Supabase"
            >
              <RefreshCw className={`h-4 w-4 ${dataLoading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </header>

        {/* Bandeau critique hors ligne (Mode 100% en ligne obligatoire) */}
        {!isOnline && (
          <div className="border-b border-red-200 bg-red-50 px-4 py-3 text-red-950 lg:px-8">
            <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2.5">
                <WifiOff className="h-4 w-4 shrink-0 text-red-700" />
                <span>
                  <strong>Connexion Internet indisponible :</strong> fonctionnement exclusivement en ligne. Toute validation de contribution, dépense ou clôture est bloquée.
                </span>
              </div>
              <button
                type="button"
                onClick={() => void verifyConnectivity()}
                disabled={checking}
                className="rounded-lg bg-red-700 px-3 py-1.5 font-semibold text-white hover:bg-red-800"
              >
                {checking ? 'Vérification...' : 'Réessayer'}
              </button>
            </div>
          </div>
        )}

        {/* Contenu principal */}
        <main className="mx-auto w-full min-w-0 max-w-7xl flex-1 overflow-x-clip px-3.5 py-5 pb-24 sm:px-4 sm:py-6 lg:px-8 lg:pb-10">
          {dataError && (
            <div className="mb-6 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-900">
              <p className="font-semibold">Erreur de synchronisation Supabase</p>
              <p className="mt-1 text-xs">{dataError}</p>
            </div>
          )}

          {dataLoading && choristers.length === 0 && transactions.length === 0 ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-28 animate-pulse rounded-2xl border border-slate-200 bg-white" />
              ))}
            </div>
          ) : (
            <>
              {activeTab === 'dashboard' && (
                <DashboardView
                  isAdmin={isAdmin}
                  cashSummary={cashSummary}
                  choristers={choristers}
                  campaigns={campaigns}
                  participants={participants}
                  contributions={contributions}
                  expenses={expenses}
                  transactions={transactions}
                  onQuickAction={(action) => {
                    if (action === 'new_contribution') {
                      setOpenContribForm(true);
                      setActiveTab('contributions');
                    } else if (action === 'new_expense') {
                      setOpenExpenseForm(true);
                      setActiveTab('cash');
                    } else if (action === 'campaigns') {
                      setActiveTab('campaigns');
                    } else {
                      setActiveTab('cash');
                    }
                  }}
                />
              )}

              {activeTab === 'choristers' && (
                <ChoristersView
                  isAdmin={isAdmin}
                  isOnline={isOnline}
                  choristers={choristers}
                  contributions={contributions}
                  participants={participants}
                  categories={categories}
                  campaigns={campaigns}
                  onRefresh={loadAllData}
                  onNotify={notify}
                />
              )}

              {activeTab === 'campaigns' && (
                <CategoriesCampaignsView
                  isAdmin={isAdmin}
                  isOnline={isOnline}
                  currentUserId={profile.id}
                  categories={categories}
                  campaigns={campaigns}
                  participants={participants}
                  choristers={choristers}
                  onRefresh={loadAllData}
                  onNotify={notify}
                />
              )}

              {activeTab === 'contributions' && (
                <ContributionsView
                  isAdmin={isAdmin}
                  isOnline={isOnline}
                  profile={profile}
                  settings={settings}
                  customLogoUrl={customLogoUrl}
                  choristers={choristers}
                  categories={categories}
                  campaigns={campaigns}
                  contributions={contributions}
                  openCreateInitially={openContribForm}
                  onCreateConsumed={() => setOpenContribForm(false)}
                  onRefresh={loadAllData}
                  onNotify={notify}
                />
              )}

              {activeTab === 'cash' && (
                <CashAndExpensesView
                  isAdmin={isAdmin}
                  isOnline={isOnline}
                  cashSummary={cashSummary}
                  transactions={transactions}
                  expenses={expenses}
                  expenseCategories={expenseCategories}
                  openExpenseInitially={openExpenseForm}
                  onExpenseConsumed={() => setOpenExpenseForm(false)}
                  onRefresh={loadAllData}
                  onNotify={notify}
                />
              )}

              {activeTab === 'reports' && (
                <ReportsView
                  cashSummary={cashSummary}
                  transactions={transactions}
                  contributions={contributions}
                  expenses={expenses}
                  choristers={choristers}
                  categories={categories}
                  campaigns={campaigns}
                  participants={participants}
                  onNotify={notify}
                />
              )}

              {activeTab === 'governance' && (
                <ClosuresAuditSettingsView
                  isAdmin={isAdmin}
                  isOnline={isOnline}
                  cashSummary={cashSummary}
                  closures={closures}
                  auditLogs={auditLogs}
                  profiles={profiles}
                  settings={settings}
                  customLogoUrl={customLogoUrl}
                  onRefresh={loadAllData}
                  onNotify={notify}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* Barre de navigation inférieure Mobile (Thumb Zone, <= 15% hauteur) */}
      <nav
        aria-label="Navigation mobile"
        className="fixed bottom-0 left-0 right-0 z-40 grid grid-cols-5 border-t border-slate-200 bg-white/95 backdrop-blur-md pb-safe lg:hidden"
      >
        {[
          NAV_ITEMS[0],
          NAV_ITEMS[1],
          NAV_ITEMS[2],
          NAV_ITEMS[3],
        ].map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setActiveTab(item.id);
                setShowMobileDrawer(false);
              }}
              className={`flex min-h-[56px] flex-col items-center justify-center gap-0.5 text-[10px] font-semibold ${
                active ? 'text-blue-900' : 'text-slate-500'
              }`}
            >
              <Icon className="h-5 w-5" />
              <span>{item.shortLabel}</span>
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => setShowMobileDrawer(true)}
          className={`flex min-h-[56px] flex-col items-center justify-center gap-0.5 text-[10px] font-semibold ${
            ['campaigns', 'reports', 'governance'].includes(activeTab)
              ? 'text-blue-900'
              : 'text-slate-500'
          }`}
        >
          <Menu className="h-5 w-5" />
          <span>Plus</span>
        </button>
      </nav>

      {/* Tiroir Mobile « Plus » */}
      {showMobileDrawer && (
        <div className="fixed inset-0 z-50 flex items-end bg-slate-950/50 backdrop-blur-sm lg:hidden">
          <div className="w-full rounded-t-3xl bg-white p-5 pb-8 shadow-2xl">
            <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-slate-300" />
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div>
                <p className="font-display text-base font-bold text-slate-900">{profile.full_name}</p>
                <p className="text-xs text-slate-500">
                  {isAdmin ? 'Administrateur / Trésorier' : 'Lecture seule'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowMobileDrawer(false)}
                className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-500"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-3 space-y-1.5">
              {NAV_ITEMS.slice(4).map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setShowMobileDrawer(false);
                    }}
                    className={`flex min-h-[46px] w-full items-center gap-3 rounded-xl px-4 text-sm font-medium ${
                      activeTab === item.id ? 'bg-blue-900 text-white' : 'bg-slate-50 text-slate-800'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    <span>{item.label}</span>
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => void signOut()}
                className="mt-3 flex min-h-[46px] w-full items-center gap-3 rounded-xl border border-red-200 bg-red-50 px-4 text-sm font-semibold text-red-800"
              >
                <LogOut className="h-4 w-4" />
                <span>Se déconnecter</span>
              </button>
            </div>
          </div>
        </div>
      )}

      <ToastContainer
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </div>
  );
};

export default function App() {
  return (
    <AuthProvider>
      <ChoraleAppShell />
    </AuthProvider>
  );
}
