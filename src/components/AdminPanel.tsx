import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Ban,
  CheckCircle2,
  Coins,
  Crown,
  Eye,
  Image as ImageIcon,
  Lock,
  MessageSquare,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { ISHITA_PHOTOS, TARA_AVATAR_URL } from '../data/catalog';
import { AdminPaidPhotosTab } from './AdminPaidPhotosTab';
import { apiUrl } from '../lib/apiBase';
import {
  computeAdminMetrics,
  isValidAvatarImageSource,
} from '../engine/adminLogic';
import {
  adminInspectUserChats,
  adminResolveSafetyFlagInFirestore,
  adminUpdateUserInFirestore,
  fetchAdminDashboardData,
  loadLocalAdminAudit,
  loadLocalSafetyFlags,
  saveGlobalCompanionConfig,
  writeAdminAuditLog,
} from '../lib/storage';
import type {
  AdminAuditRecord,
  AppGlobalConfig,
  ChatMessage,
  PlanTier,
  SafetyFlagRecord,
  SafetyReportRecord,
  TransactionRecord,
  UserProfile,
} from '../types';

interface AdminPanelProps {
  onBack: () => void;
  currentUser: UserProfile;
  isFirebaseSynced: boolean;
  globalConfig: AppGlobalConfig;
  onGlobalConfigChange: (next: AppGlobalConfig) => void;
  localTransactions: TransactionRecord[];
  onLocalUserMutate?: (uid: string, patch: Partial<UserProfile>) => void;
  onShowNotice: (msg: string) => void;
}

type AdminTab = 'overview' | 'users' | 'safety' | 'avatar' | 'photos' | 'audit';
type UserFilter =
  | 'all'
  | 'active'
  | 'inactive'
  | 'subscribed'
  | 'flagged'
  | 'blocked'
  | 'admins'
  | 'deleted';

interface ServerHealthStatus {
  ok: boolean;
  hasGeminiDefault?: boolean;
  hasGeminiKey1: boolean;
  hasGeminiKey2: boolean;
  hasGroqKey1: boolean;
  hasGroqKey2: boolean;
  hasOpenRouter: boolean;
  activeChatSlots: number;
  activeLiveKeys?: number;
}

function formatDateTime(ms: number): string {
  const d = new Date(ms);
  return `${d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })} · ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
}

function formatInr(amount: number): string {
  return `₹${Math.round(amount).toLocaleString('en-IN')}`;
}

/**
 * Compresses an uploaded image file to a crisp 256x256 center-cropped JPEG data URL
 * so it stores cleanly inside Firestore appConfig/companion without hitting doc size caps.
 */
function compressImageFileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read selected image.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Unsupported image format.'));
      img.onload = () => {
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas unavailable.'));
          return;
        }
        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
        resolve(canvas.toDataURL('image/jpeg', 0.84));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export const AdminPanel: React.FC<AdminPanelProps> = ({
  onBack,
  currentUser,
  isFirebaseSynced,
  globalConfig,
  onGlobalConfigChange,
  localTransactions,
  onLocalUserMutate,
  onShowNotice,
}) => {
  const [tab, setTab] = useState<AdminTab>('overview');
  const [loading, setLoading] = useState(true);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [transactions, setTransactions] = useState<TransactionRecord[]>([]);
  const [safetyFlags, setSafetyFlags] = useState<SafetyFlagRecord[]>([]);
  const [reports, setReports] = useState<SafetyReportRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AdminAuditRecord[]>([]);
  const [health, setHealth] = useState<ServerHealthStatus | null>(null);

  // Directory filters
  const [searchQuery, setSearchQuery] = useState('');
  const [userFilter, setUserFilter] = useState<UserFilter>('all');

  // Privacy-Gated Chat Inspector state
  const [inspectTarget, setInspectTarget] = useState<UserProfile | null>(null);
  const [inspectReason, setInspectReason] = useState('');
  const [inspectUnlocked, setInspectUnlocked] = useState(false);
  const [inspectBusy, setInspectBusy] = useState(false);
  const [inspectedMessages, setInspectedMessages] = useState<ChatMessage[]>([]);
  const [inspectedSource, setInspectedSource] = useState<'cloud_safety_mirror' | 'local_phone_vault' | 'none'>('none');

  // Block modal state
  const [blockTarget, setBlockTarget] = useState<UserProfile | null>(null);
  const [blockReasonDraft, setBlockReasonDraft] = useState('Repeated safety/creepy behavior violation');

  // AI Avatar & Persona Studio draft state
  const [configDraft, setConfigDraft] = useState<AppGlobalConfig>(globalConfig);
  const [customUrlInput, setCustomUrlInput] = useState('');
  const [savingConfig, setSavingConfig] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setConfigDraft(globalConfig);
  }, [globalConfig]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const healthPromise = fetch(apiUrl('/api/health'))
        .then((r) => (r.ok ? (r.json() as Promise<ServerHealthStatus>) : null))
        .catch(() => null);

      if (isFirebaseSynced) {
        const [snapshot, srvHealth] = await Promise.all([
          fetchAdminDashboardData(),
          healthPromise,
        ]);
        setUsers(snapshot.users.length > 0 ? snapshot.users : [currentUser]);
        setTransactions(snapshot.transactions);
        setSafetyFlags(
          snapshot.safetyFlags.length > 0 ? snapshot.safetyFlags : loadLocalSafetyFlags(),
        );
        setReports(snapshot.reports);
        setAuditLogs(
          snapshot.auditLogs.length > 0 ? snapshot.auditLogs : loadLocalAdminAudit(),
        );
        setHealth(srvHealth);
      } else {
        const srvHealth = await healthPromise;
        setUsers([currentUser]);
        setTransactions(localTransactions);
        setSafetyFlags(loadLocalSafetyFlags());
        setReports([]);
        setAuditLogs(loadLocalAdminAudit());
        setHealth(srvHealth);
      }
    } catch {
      setUsers([currentUser]);
      setTransactions(localTransactions);
      setSafetyFlags(loadLocalSafetyFlags());
      setAuditLogs(loadLocalAdminAudit());
    } finally {
      setLoading(false);
    }
  }, [currentUser, isFirebaseSynced, localTransactions]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const metrics = useMemo(() => computeAdminMetrics(users, transactions), [users, transactions]);

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const now = Date.now();
    const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;

    return users.filter((u) => {
      if (q) {
        const hay = `${u.name} ${u.email || ''} ${u.uid}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      const status = u.accountStatus || 'active';
      const lastSeen = u.lastActiveAt || u.updatedAt || u.createdAt;
      switch (userFilter) {
        case 'active':
          return status === 'active' && now - lastSeen <= sevenDaysMs;
        case 'inactive':
          return status === 'active' && now - lastSeen > sevenDaysMs;
        case 'subscribed':
          return status !== 'deleted' && u.planTier !== 'free';
        case 'flagged':
          return (u.riskScore || 0) >= 20 || (u.flagCount || 0) >= 1;
        case 'blocked':
          return status === 'blocked';
        case 'admins':
          return u.role === 'super_admin';
        case 'deleted':
          return status === 'deleted';
        case 'all':
        default:
          return true;
      }
    });
  }, [searchQuery, userFilter, users]);

  const openFlagsCount = useMemo(
    () => safetyFlags.filter((f) => !f.resolved).length,
    [safetyFlags],
  );

  // --- Admin Mutations ---
  const applyUserPatch = async (
    target: UserProfile,
    patch: Partial<UserProfile>,
    action: AdminAuditRecord['action'],
    reason: string,
  ) => {
    setUsers((prev) => prev.map((u) => (u.uid === target.uid ? { ...u, ...patch } : u)));
    if (target.uid === currentUser.uid && onLocalUserMutate) {
      onLocalUserMutate(target.uid, patch);
    }
    if (isFirebaseSynced) {
      await adminUpdateUserInFirestore(target.uid, {
        accountStatus: patch.accountStatus,
        blockReason: patch.blockReason,
        planTier: patch.planTier,
        coinBalance: patch.coinBalance,
        role: patch.role,
        riskScore: patch.riskScore,
        flagCount: patch.flagCount,
        chatCloudSyncEnabled: patch.chatCloudSyncEnabled,
      });
    }
    const log = await writeAdminAuditLog(
      {
        adminUid: currentUser.uid,
        adminName: currentUser.name,
        action,
        targetUid: target.uid,
        reason,
      },
      isFirebaseSynced,
    );
    setAuditLogs((prev) => [log, ...prev]);
  };

  const handleConfirmBlock = async () => {
    if (!blockTarget) return;
    const reason = blockReasonDraft.trim() || 'Blocked by Super Admin';
    await applyUserPatch(
      blockTarget,
      { accountStatus: 'blocked', blockReason: reason },
      'block_user',
      reason,
    );
    onShowNotice(`${blockTarget.name} has been blocked.`);
    setBlockTarget(null);
  };

  const handleUnblock = async (target: UserProfile) => {
    await applyUserPatch(
      target,
      { accountStatus: 'active', blockReason: null, riskScore: 0 },
      'unblock_user',
      'Unblocked and risk cleared by Super Admin',
    );
    onShowNotice(`${target.name} has been unblocked.`);
  };

  const handleToggleSoftDelete = async (target: UserProfile) => {
    const isDeleted = target.accountStatus === 'deleted';
    await applyUserPatch(
      target,
      { accountStatus: isDeleted ? 'active' : 'deleted' },
      isDeleted ? 'restore_user' : 'delete_user',
      isDeleted ? 'Account restored by Super Admin' : 'Account archived/deleted by Super Admin',
    );
    onShowNotice(isDeleted ? `${target.name} restored.` : `${target.name} moved to Deleted.`);
  };

  const handleChangeUserPlan = async (target: UserProfile, nextTier: PlanTier) => {
    await applyUserPatch(
      target,
      { planTier: nextTier },
      'update_plan',
      `Plan updated to ${nextTier.toUpperCase()}`,
    );
    onShowNotice(`${target.name}'s plan set to ${nextTier.toUpperCase()}.`);
  };

  const handleGrantCoins = async (target: UserProfile, addCoins: number) => {
    const nextCoins = Math.min(9_999_999, (target.coinBalance || 0) + addCoins);
    await applyUserPatch(
      target,
      { coinBalance: nextCoins },
      'update_plan',
      `Granted +${addCoins} coins`,
    );
    onShowNotice(`Granted +${addCoins} coins to ${target.name}.`);
  };

  const handleToggleCloudAuditSync = async (target: UserProfile) => {
    const next = !target.chatCloudSyncEnabled;
    await applyUserPatch(
      target,
      { chatCloudSyncEnabled: next },
      'update_config',
      next
        ? 'Enabled safety moderation chat mirror for flagged account'
        : 'Returned account to local-only phone storage',
    );
    onShowNotice(
      next
        ? `Safety chat mirror enabled for ${target.name}.`
        : `${target.name} returned to local-phone-only chat storage.`,
    );
  };

  // --- Privacy-Gated Chat Inspection ---
  const openInspectorFor = (target: UserProfile) => {
    setInspectTarget(target);
    setInspectReason('');
    setInspectUnlocked(false);
    setInspectedMessages([]);
    setInspectedSource('none');
  };

  const handleUnlockChatInspection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inspectTarget) return;
    const reason = inspectReason.trim();
    if (reason.length < 4) {
      onShowNotice('Enter a short audit reason (min 4 characters) before viewing chats.');
      return;
    }
    setInspectBusy(true);
    try {
      const res = await adminInspectUserChats({
        targetUid: inspectTarget.uid,
        adminUid: currentUser.uid,
        adminName: currentUser.name,
        reason,
        isFirebaseSynced,
      });
      setInspectedMessages(res.messages);
      setInspectedSource(res.source);
      setAuditLogs((prev) => [res.auditEntry, ...prev]);
      setInspectUnlocked(true);
    } finally {
      setInspectBusy(false);
    }
  };

  // --- Safety Flag Resolution ---
  const handleResolveFlag = async (flag: SafetyFlagRecord) => {
    setSafetyFlags((prev) => prev.map((f) => (f.id === flag.id ? { ...f, resolved: true } : f)));
    if (isFirebaseSynced) {
      await adminResolveSafetyFlagInFirestore(flag.id);
    }
    const log = await writeAdminAuditLog(
      {
        adminUid: currentUser.uid,
        adminName: currentUser.name,
        action: 'resolve_flag',
        targetUid: flag.uid,
        reason: `Resolved ${flag.category} flag`,
      },
      isFirebaseSynced,
    );
    setAuditLogs((prev) => [log, ...prev]);
    onShowNotice('Safety incident marked resolved.');
  };

  // --- AI Avatar & Global Config Save ---
  const handleAvatarFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      onShowNotice('Please select a valid image file (JPG, PNG, or WebP).');
      return;
    }
    try {
      const compressed = await compressImageFileToDataUrl(file);
      setConfigDraft((prev) => ({ ...prev, avatarUrl: compressed }));
      onShowNotice('Image ready — click Save & Apply to update Rimi everywhere.');
    } catch {
      onShowNotice('Could not process that image. Please try another photo.');
    } finally {
      e.target.value = '';
    }
  };

  const handleApplyCustomUrl = () => {
    const trimmed = customUrlInput.trim();
    if (!isValidAvatarImageSource(trimmed)) {
      onShowNotice('Enter a valid HTTPS image URL (e.g. https://...).');
      return;
    }
    setConfigDraft((prev) => ({ ...prev, avatarUrl: trimmed }));
    setCustomUrlInput('');
    onShowNotice('Preview updated — click Save & Apply to publish.');
  };

  const handleSaveGlobalConfig = async () => {
    if (!isValidAvatarImageSource(configDraft.avatarUrl)) {
      onShowNotice('Avatar image source is invalid.');
      return;
    }
    setSavingConfig(true);
    try {
      await saveGlobalCompanionConfig(configDraft, isFirebaseSynced);
      onGlobalConfigChange(configDraft);
      const log = await writeAdminAuditLog(
        {
          adminUid: currentUser.uid,
          adminName: currentUser.name,
          action: configDraft.avatarUrl !== globalConfig.avatarUrl ? 'update_avatar' : 'update_config',
          targetUid: null,
          reason:
            configDraft.avatarUrl !== globalConfig.avatarUrl
              ? `Updated AI companion avatar & persona (${configDraft.personaName})`
              : `Updated global safety/app settings`,
        },
        isFirebaseSynced,
      );
      setAuditLogs((prev) => [log, ...prev]);
      onShowNotice('AI image & global settings published live!');
    } catch {
      onShowNotice('Could not save settings. Please try again.');
    } finally {
      setSavingConfig(false);
    }
  };

  const navItems: Array<{ id: AdminTab; label: string; icon: React.ReactNode; count?: number }> = [
    { id: 'overview', label: 'Overview', icon: <Activity className="w-4 h-4" /> },
    { id: 'users', label: 'Users & Chats', icon: <Users className="w-4 h-4" />, count: metrics.totalUsers },
    { id: 'safety', label: 'Safety Radar', icon: <ShieldAlert className="w-4 h-4" />, count: openFlagsCount || undefined },
    { id: 'avatar', label: 'AI Avatar & Policy', icon: <ImageIcon className="w-4 h-4" /> },
    { id: 'photos', label: 'Paid Photos', icon: <Lock className="w-4 h-4" /> },
    { id: 'audit', label: 'System & Audit', icon: <ShieldCheck className="w-4 h-4" /> },
  ];

  return (
    <div
      data-testid="admin-panel"
      className="flex-1 flex flex-col min-w-0 h-full bg-zinc-50 dark:bg-[#121214] text-zinc-900 dark:text-zinc-100"
    >
      {/* Top Bar Contract: Breadcrumb Left — Primary Actions Right */}
      <header className="min-h-[3.5rem] h-[calc(3.5rem+env(safe-area-inset-top,0px))] pt-[env(safe-area-inset-top,0px)] shrink-0 px-3 sm:px-6 flex items-center justify-between gap-4 border-b border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#18181b]">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onBack}
            data-testid="admin-back-btn"
            aria-label="Back to chat"
            className="min-h-[40px] min-w-[40px] -ml-1 rounded-lg flex items-center justify-center text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0 flex items-center gap-2 text-sm">
            <span className="font-display font-semibold tracking-tight whitespace-nowrap">
              Rimi AI Admin
            </span>
            <span className="text-zinc-400" aria-hidden="true">/</span>
            <span className="text-zinc-500 dark:text-zinc-400 truncate capitalize">
              {navItems.find((n) => n.id === tab)?.label}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="hidden md:inline text-xs text-zinc-500 dark:text-zinc-400 whitespace-nowrap">
            Super Admin · {isFirebaseSynced ? 'Live Firestore' : 'Preview Mode'}
          </span>
          <button
            type="button"
            onClick={() => void loadData()}
            disabled={loading}
            className="h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-[#202024] text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </header>

      {/* Workspace Canvas: Responsive Sidebar + Main Viewport */}
      <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
        {/* Admin Navigation Rail */}
        <nav
          aria-label="Admin sections"
          className="lg:w-[230px] shrink-0 border-b lg:border-b-0 lg:border-r border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#161619] px-3 py-2.5 lg:py-4 flex lg:flex-col gap-1 overflow-x-auto"
        >
          {navItems.map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`admin-tab-${item.id}`}
                onClick={() => setTab(item.id)}
                className={`min-h-[40px] px-3 py-2 rounded-lg text-xs sm:text-sm font-medium flex items-center justify-between gap-2 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  active
                    ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950'
                    : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800/80 hover:text-zinc-900 dark:hover:text-zinc-100'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  {item.icon}
                  <span>{item.label}</span>
                </span>
                {typeof item.count === 'number' && (
                  <span
                    className={`font-mono tabular-nums text-xs ${
                      active ? 'opacity-80' : item.id === 'safety' ? 'text-rose-500 font-semibold' : 'text-zinc-400'
                    }`}
                  >
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Main Content Viewport */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          <div className="max-w-5xl mx-auto space-y-6">
            {/* TAB 1: OVERVIEW & REVENUE ANALYTICS */}
            {tab === 'overview' && (
              <>
                <div>
                  <h1 className="text-xl font-display font-semibold tracking-tight">
                    Platform Overview
                  </h1>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
                    First 3 registered users hold unlimited Super Admin privileges · Chats default to user&apos;s local phone storage for privacy.
                  </p>
                </div>

                {/* High-Contrast KPI Grid (Single Elevation, Tabular Numerals) */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  {[
                    { label: 'Total Users', value: String(metrics.totalUsers), sub: `${metrics.superAdminCount} Super Admins` },
                    { label: 'Active (7d)', value: String(metrics.activeUsers), sub: `${metrics.inactiveUsers} inactive` },
                    { label: 'Paid Subscribers', value: String(metrics.subscribedUsers), sub: `${metrics.freeUsers} on free tier` },
                    { label: 'Total Revenue', value: formatInr(metrics.totalRevenueInr), sub: `${metrics.completedOrders} completed orders` },
                    { label: 'Sub Sales', value: formatInr(metrics.subscriptionRevenueInr), sub: 'Trial, Weekly, Plus, VIP' },
                    { label: 'Gifts & Coins', value: formatInr(metrics.giftAndCoinRevenueInr), sub: 'In-app purchases' },
                    { label: 'Flagged / Creepy', value: String(metrics.flaggedUsers), sub: `${openFlagsCount} open alerts`, alert: metrics.flaggedUsers > 0 },
                    { label: 'Blocked / Deleted', value: `${metrics.blockedUsers} / ${metrics.deletedUsers}`, sub: 'Suspended / archived' },
                  ].map((kpi) => (
                    <div
                      key={kpi.label}
                      className="p-4 rounded-xl bg-white dark:bg-[#1a1a1e] border border-zinc-200 dark:border-zinc-800"
                    >
                      <div className="text-xs text-zinc-500 dark:text-zinc-400">{kpi.label}</div>
                      <div
                        className={`mt-1.5 text-2xl font-mono font-semibold tabular-nums tracking-tight ${
                          kpi.alert ? 'text-rose-600 dark:text-rose-400' : 'text-zinc-900 dark:text-zinc-100'
                        }`}
                      >
                        {kpi.value}
                      </div>
                      <div className="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                        {kpi.sub}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Subscription Plan Breakdown */}
                <section className="p-5 rounded-xl bg-white dark:bg-[#1a1a1e] border border-zinc-200 dark:border-zinc-800 space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-semibold">Subscription Tier Distribution</h2>
                    <span className="text-xs text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
                      {metrics.totalUsers - metrics.deletedUsers} active/blocked accounts
                    </span>
                  </div>
                  <div className="space-y-3">
                    {(
                      [
                        { id: 'free', label: 'Free Tier (₹0)', color: 'bg-zinc-400 dark:bg-zinc-600' },
                        { id: 'trial', label: '3-Day Trial (₹19)', color: 'bg-sky-500' },
                        { id: 'weekly', label: 'Weekly Pass (₹99)', color: 'bg-indigo-500' },
                        { id: 'plus', label: 'Monthly Plus (₹249)', color: 'bg-rose-500' },
                        { id: 'vip', label: 'Monthly VIP / Unlimited (₹499)', color: 'bg-amber-500' },
                      ] as const
                    ).map((row) => {
                      const count = metrics.planBreakdown[row.id];
                      const denom = Math.max(1, metrics.totalUsers - metrics.deletedUsers);
                      const pct = Math.round((count / denom) * 100);
                      return (
                        <div key={row.id} className="space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="text-zinc-700 dark:text-zinc-300">{row.label}</span>
                            <span className="font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                              {count} ({pct}%)
                            </span>
                          </div>
                          <div className="h-2 rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden">
                            <div
                              style={{ width: `${pct}%` }}
                              className={`h-full rounded-full ${row.color} transition-all duration-300`}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>

                {/* Recent Revenue & Buy Ledger */}
                <section className="rounded-xl bg-white dark:bg-[#1a1a1e] border border-zinc-200 dark:border-zinc-800 overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
                    <h2 className="text-sm font-semibold">Recent Purchases &amp; Subscriptions</h2>
                    <span className="text-xs text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
                      {transactions.length} records
                    </span>
                  </div>
                  {transactions.length === 0 ? (
                    <div className="p-8 text-center text-xs text-zinc-500 dark:text-zinc-400">
                      No purchases or subscriptions recorded yet. Gift sends and plan upgrades appear here immediately.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-zinc-200 dark:border-zinc-800 text-zinc-500 dark:text-zinc-400">
                            <th className="py-2.5 px-4 font-medium">Type</th>
                            <th className="py-2.5 px-4 font-medium">Item</th>
                            <th className="py-2.5 px-4 font-medium">Provider</th>
                            <th className="py-2.5 px-4 font-medium">Status</th>
                            <th className="py-2.5 px-4 font-medium text-right">Amount</th>
                            <th className="py-2.5 px-4 font-medium text-right">Time</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-zinc-200/70 dark:divide-zinc-800/70">
                          {transactions.slice(0, 15).map((tx) => (
                            <tr key={tx.id} className="hover:bg-zinc-50 dark:hover:bg-zinc-800/40">
                              <td className="py-2.5 px-4 capitalize font-medium">{tx.type}</td>
                              <td className="py-2.5 px-4 font-mono text-zinc-600 dark:text-zinc-300">{tx.itemId}</td>
                              <td className="py-2.5 px-4 capitalize text-zinc-500">{tx.provider}</td>
                              <td className="py-2.5 px-4 capitalize">
                                <span
                                  className={
                                    tx.status === 'completed'
                                      ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                                      : 'text-amber-600 dark:text-amber-400'
                                  }
                                >
                                  {tx.status}
                                </span>
                              </td>
                              <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold">
                                {formatInr(tx.amountInr)}
                              </td>
                              <td className="py-2.5 px-4 text-right font-mono tabular-nums text-zinc-500">
                                {formatDateTime(tx.createdAt)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              </>
            )}

            {/* TAB 2: USERS DIRECTORY & PRIVACY-GATED CHAT INSPECTION */}
            {tab === 'users' && (
              <>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h1 className="text-xl font-display font-semibold tracking-tight">
                      User Management &amp; Moderation
                    </h1>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                      Chat histories stay private on each user&apos;s device by default — click Inspect Chat only when auditing a safety case.
                    </p>
                  </div>
                  <div className="relative w-full sm:w-64">
                    <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search name, email, UID..."
                      aria-label="Search users"
                      className="w-full h-9 pl-9 pr-3 rounded-lg bg-white dark:bg-[#1a1a1e] border border-zinc-200 dark:border-zinc-700 text-xs focus:outline-none focus:border-rose-500"
                    />
                  </div>
                </div>

                {/* Interactive Segmented Filter Bar */}
                <div className="flex items-center gap-1 p-1 rounded-xl bg-zinc-200/70 dark:bg-[#1a1a1e] overflow-x-auto">
                  {(
                    [
                      { id: 'all', label: 'All' },
                      { id: 'active', label: 'Active' },
                      { id: 'inactive', label: 'Inactive' },
                      { id: 'subscribed', label: 'Subscribed' },
                      { id: 'flagged', label: 'Flagged' },
                      { id: 'blocked', label: 'Blocked' },
                      { id: 'admins', label: 'Super Admins' },
                      { id: 'deleted', label: 'Deleted' },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setUserFilter(f.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                        userFilter === f.id
                          ? 'bg-white dark:bg-[#2a2a30] text-zinc-900 dark:text-white shadow-xs'
                          : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                {/* Compact High-Density User Table */}
                <div className="rounded-xl bg-white dark:bg-[#1a1a1e] border border-zinc-200 dark:border-zinc-800 overflow-hidden">
                  {filteredUsers.length === 0 ? (
                    <div className="p-8 text-center text-xs text-zinc-500 dark:text-zinc-400">
                      No users match the selected filter.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-zinc-200 dark:border-zinc-800 text-zinc-500 dark:text-zinc-400">
                            <th className="py-3 px-4 font-medium">User</th>
                            <th className="py-3 px-3 font-medium">Status</th>
                            <th className="py-3 px-3 font-medium">Plan</th>
                            <th className="py-3 px-3 font-medium text-right">Coins / Spent</th>
                            <th className="py-3 px-3 font-medium text-right">Risk</th>
                            <th className="py-3 px-4 font-medium text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-zinc-200/70 dark:divide-zinc-800/70">
                          {filteredUsers.map((u) => {
                            const status = u.accountStatus || 'active';
                            const isSA = u.role === 'super_admin';
                            const isSelf = u.uid === currentUser.uid;
                            return (
                              <tr key={u.uid} className="hover:bg-zinc-50 dark:hover:bg-zinc-800/40">
                                <td className="py-3 px-4">
                                  <div className="font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-1.5">
                                    <span>{u.name}</span>
                                    {isSA && (
                                      <Crown className="w-3.5 h-3.5 text-amber-500 shrink-0" aria-label="Super Admin" />
                                    )}
                                  </div>
                                  <div className="text-[11px] text-zinc-500 dark:text-zinc-400 font-mono truncate max-w-[200px]">
                                    {u.email || u.uid}
                                  </div>
                                </td>
                                <td className="py-3 px-3">
                                  <span
                                    className={`font-medium capitalize ${
                                      status === 'blocked'
                                        ? 'text-rose-600 dark:text-rose-400'
                                        : status === 'deleted'
                                          ? 'text-zinc-400 line-through'
                                          : 'text-emerald-600 dark:text-emerald-400'
                                    }`}
                                  >
                                    {status}
                                  </span>
                                  <div className="text-[11px] text-zinc-400 font-mono tabular-nums">
                                    {formatDateTime(u.lastActiveAt || u.updatedAt)}
                                  </div>
                                </td>
                                <td className="py-3 px-3">
                                  <select
                                    aria-label={`Change plan for ${u.name}`}
                                    value={u.planTier}
                                    onChange={(e) =>
                                      void handleChangeUserPlan(u, e.target.value as PlanTier)
                                    }
                                    className="h-7 px-2 rounded-md bg-zinc-100 dark:bg-[#242429] border border-zinc-200 dark:border-zinc-700 text-xs font-medium uppercase cursor-pointer"
                                  >
                                    <option value="free">Free</option>
                                    <option value="trial">Trial</option>
                                    <option value="weekly">Weekly</option>
                                    <option value="plus">Plus</option>
                                    <option value="vip">VIP</option>
                                  </select>
                                </td>
                                <td className="py-3 px-3 text-right font-mono tabular-nums">
                                  <div>{isSA ? '∞' : u.coinBalance} coins</div>
                                  <div className="text-[11px] text-zinc-500">
                                    {formatInr(u.totalSpentInr || 0)}
                                  </div>
                                </td>
                                <td className="py-3 px-3 text-right font-mono tabular-nums">
                                  <span
                                    className={
                                      (u.riskScore || 0) >= 60
                                        ? 'text-rose-600 dark:text-rose-400 font-semibold'
                                        : (u.riskScore || 0) >= 20
                                          ? 'text-amber-600 dark:text-amber-400 font-medium'
                                          : 'text-zinc-500'
                                    }
                                  >
                                    {u.riskScore || 0}/100
                                  </span>
                                  <div className="text-[11px] text-zinc-400">
                                    {u.flagCount || 0} flags
                                  </div>
                                </td>
                                <td className="py-3 px-4">
                                  <div className="flex items-center justify-end gap-1.5">
                                    <button
                                      type="button"
                                      data-testid={`inspect-chat-${u.uid}`}
                                      onClick={() => openInspectorFor(u)}
                                      title="Privacy-Gated Chat Inspection"
                                      className="h-8 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                                    >
                                      <Eye className="w-3.5 h-3.5" />
                                      Chat
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => void handleGrantCoins(u, 500)}
                                      title="Grant +500 Coins"
                                      className="h-8 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-amber-600 dark:text-amber-400 inline-flex items-center cursor-pointer"
                                    >
                                      <Coins className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => void handleToggleCloudAuditSync(u)}
                                      title={
                                        u.chatCloudSyncEnabled
                                          ? 'Safety mirror ON (click to return to local-only)'
                                          : 'Local phone only (click to enable moderation mirror)'
                                      }
                                      className={`h-8 px-2 rounded-lg border text-xs inline-flex items-center cursor-pointer ${
                                        u.chatCloudSyncEnabled
                                          ? 'border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400'
                                          : 'border-zinc-200 dark:border-zinc-700 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                                      }`}
                                    >
                                      <MessageSquare className="w-3.5 h-3.5" />
                                    </button>
                                    {!isSelf && !isSA && (
                                      <>
                                        {status === 'blocked' ? (
                                          <button
                                            type="button"
                                            onClick={() => void handleUnblock(u)}
                                            className="h-8 px-2.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-500 whitespace-nowrap cursor-pointer"
                                          >
                                            Unblock
                                          </button>
                                        ) : (
                                          <button
                                            type="button"
                                            onClick={() => {
                                              setBlockTarget(u);
                                              setBlockReasonDraft('Creepy / abusive behavior violation');
                                            }}
                                            className="h-8 px-2.5 rounded-lg bg-rose-600 text-white text-xs font-medium hover:bg-rose-500 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                                          >
                                            <Ban className="w-3.5 h-3.5" />
                                            Block
                                          </button>
                                        )}
                                        <button
                                          type="button"
                                          onClick={() => void handleToggleSoftDelete(u)}
                                          title={status === 'deleted' ? 'Restore account' : 'Archive / soft-delete account'}
                                          className="h-8 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-500 hover:text-rose-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 inline-flex items-center cursor-pointer"
                                        >
                                          {status === 'deleted' ? (
                                            <RotateCcw className="w-3.5 h-3.5" />
                                          ) : (
                                            <Trash2 className="w-3.5 h-3.5" />
                                          )}
                                        </button>
                                      </>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </>
            )}

            {/* TAB 3: CREEPY USER DETECTION & SAFETY RADAR */}
            {tab === 'safety' && (
              <>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h1 className="text-xl font-display font-semibold tracking-tight">
                      Safety &amp; Creepy-User Radar
                    </h1>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                      Real-time detection for stalking, harassment, non-consensual aggression, and minor-safety violations.
                    </p>
                  </div>
                </div>

                {/* Automated Protection Controls */}
                <section className="p-5 rounded-xl bg-white dark:bg-[#1a1a1e] border border-zinc-200 dark:border-zinc-800 space-y-4">
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-semibold">Auto-Block High-Risk Users</div>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400">
                        Automatically suspend accounts whose cumulative risk score crosses the threshold (Super Admins exempt).
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={configDraft.autoBlockHighRisk}
                      onClick={() =>
                        setConfigDraft((prev) => ({
                          ...prev,
                          autoBlockHighRisk: !prev.autoBlockHighRisk,
                        }))
                      }
                      className={`w-11 h-6 rounded-full p-0.5 transition-colors flex items-center shrink-0 cursor-pointer ${
                        configDraft.autoBlockHighRisk
                          ? 'bg-rose-600 justify-end'
                          : 'bg-zinc-300 dark:bg-zinc-700 justify-start'
                      }`}
                    >
                      <span className="w-5 h-5 rounded-full bg-white shadow-xs" />
                    </button>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-zinc-200/70 dark:border-zinc-800">
                    <div className="text-xs text-zinc-600 dark:text-zinc-300">
                      Auto-Block Risk Threshold:{' '}
                      <span className="font-mono font-semibold tabular-nums text-rose-600 dark:text-rose-400">
                        {configDraft.autoBlockThreshold}/100
                      </span>
                    </div>
                    <div className="flex items-center gap-3">
                      <input
                        type="range"
                        min={40}
                        max={100}
                        step={5}
                        aria-label="Auto-block risk threshold"
                        value={configDraft.autoBlockThreshold}
                        onChange={(e) =>
                          setConfigDraft((prev) => ({
                            ...prev,
                            autoBlockThreshold: Number(e.target.value),
                          }))
                        }
                        className="w-40 accent-rose-600"
                      />
                      <button
                        type="button"
                        onClick={() => void handleSaveGlobalConfig()}
                        disabled={savingConfig}
                        className="h-8 px-3.5 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 text-xs font-semibold cursor-pointer whitespace-nowrap"
                      >
                        {savingConfig ? 'Saving...' : 'Save Policy'}
                      </button>
                    </div>
                  </div>
                </section>

                {/* Automated Safety Flags Feed */}
                <section className="rounded-xl bg-white dark:bg-[#1a1a1e] border border-zinc-200 dark:border-zinc-800 overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
                    <h2 className="text-sm font-semibold">Automated Creepy &amp; Abuse Flags</h2>
                    <span className="text-xs font-mono tabular-nums text-zinc-500">
                      {openFlagsCount} open · {safetyFlags.length} total
                    </span>
                  </div>
                  {safetyFlags.length === 0 ? (
                    <div className="p-8 text-center text-xs text-zinc-500 dark:text-zinc-400">
                      All clear — no creepy or abusive behavior flags detected yet.
                    </div>
                  ) : (
                    <div className="divide-y divide-zinc-200/70 dark:divide-zinc-800/70">
                      {safetyFlags.map((flag) => {
                        const targetUser = users.find((u) => u.uid === flag.uid);
                        return (
                          <div
                            key={flag.id}
                            className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                          >
                            <div className="space-y-1 min-w-0">
                              <div className="flex items-center gap-2 text-xs">
                                <AlertTriangle
                                  className={`w-3.5 h-3.5 shrink-0 ${
                                    flag.severity === 'critical' || flag.severity === 'high'
                                      ? 'text-rose-500'
                                      : 'text-amber-500'
                                  }`}
                                />
                                <span className="font-semibold">{flag.userName}</span>
                                <span className="text-zinc-400">·</span>
                                <span className="uppercase font-mono text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                                  {flag.severity} · +{flag.riskDelta} risk
                                </span>
                                <span className="text-zinc-400">·</span>
                                <span className="text-zinc-500 capitalize">
                                  {flag.category.replace('_', ' ')}
                                </span>
                              </div>
                              <p className="text-xs text-zinc-700 dark:text-zinc-300 bg-zinc-50 dark:bg-[#141417] px-3 py-2 rounded-lg border border-zinc-200/70 dark:border-zinc-800 break-words">
                                &ldquo;{flag.excerpt}&rdquo;
                              </p>
                              <div className="text-[11px] text-zinc-400 font-mono tabular-nums">
                                {formatDateTime(flag.createdAt)} · UID: {flag.uid}
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              {targetUser && targetUser.accountStatus !== 'blocked' && targetUser.role !== 'super_admin' && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setBlockTarget(targetUser);
                                    setBlockReasonDraft(`Safety Radar: ${flag.category.replace('_', ' ')}`);
                                  }}
                                  className="h-8 px-3 rounded-lg bg-rose-600 text-white text-xs font-medium hover:bg-rose-500 whitespace-nowrap cursor-pointer"
                                >
                                  Block User
                                </button>
                              )}
                              {flag.resolved ? (
                                <span className="text-xs text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1 font-medium">
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  Resolved
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => void handleResolveFlag(flag)}
                                  className="h-8 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium hover:bg-zinc-100 dark:hover:bg-zinc-800 whitespace-nowrap cursor-pointer"
                                >
                                  Dismiss
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>

                {/* User-Submitted Safety Reports */}
                {reports.length > 0 && (
                  <section className="rounded-xl bg-white dark:bg-[#1a1a1e] border border-zinc-200 dark:border-zinc-800 overflow-hidden">
                    <div className="px-5 py-3.5 border-b border-zinc-200 dark:border-zinc-800">
                      <h2 className="text-sm font-semibold">User Message Reports</h2>
                    </div>
                    <div className="divide-y divide-zinc-200/70 dark:divide-zinc-800/70">
                      {reports.map((rep) => (
                        <div key={rep.id} className="p-4 text-xs space-y-1">
                          <div className="flex items-center justify-between">
                            <span className="font-semibold capitalize">{rep.reason}</span>
                            <span className="font-mono text-zinc-400 tabular-nums">
                              {formatDateTime(rep.createdAt)}
                            </span>
                          </div>
                          <p className="text-zinc-600 dark:text-zinc-300">&ldquo;{rep.messageText}&rdquo;</p>
                          {rep.details && <p className="text-zinc-500">{rep.details}</p>}
                        </div>
                      ))}
                    </div>
                  </section>
                )}
              </>
            )}

            {/* TAB 4: AI AVATAR & GLOBAL PERSONA STUDIO */}
            {tab === 'avatar' && (
              <>
                <div>
                  <h1 className="text-xl font-display font-semibold tracking-tight">
                    AI Model Image &amp; Global Controls
                  </h1>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                    Change {configDraft.personaName}&apos;s profile photo live across Chat, Calls, Onboarding, and Navigation for all users.
                  </p>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                  {/* Left: Live Preview & Upload */}
                  <section className="lg:col-span-5 p-5 rounded-xl bg-white dark:bg-[#1a1a1e] border border-zinc-200 dark:border-zinc-800 space-y-4">
                    <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                      Live Companion Avatar Preview
                    </div>
                    <div className="flex items-center gap-4">
                      <img
                        src={configDraft.avatarUrl || TARA_AVATAR_URL}
                        alt={configDraft.personaName}
                        referrerPolicy="no-referrer"
                        className="w-20 h-20 rounded-full object-cover border-2 border-rose-500/40 shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="text-base font-display font-semibold truncate">
                          {configDraft.personaName}
                        </div>
                        <div className="text-xs text-emerald-600 dark:text-emerald-400">
                          Online · Active AI Model Image
                        </div>
                        <div className="mt-2.5 flex items-center gap-2">
                          <input
                            ref={fileInputRef}
                            type="file"
                            accept="image/*"
                            onChange={(e) => void handleAvatarFileUpload(e)}
                            className="hidden"
                          />
                          <button
                            type="button"
                            data-testid="admin-avatar-upload-btn"
                            onClick={() => fileInputRef.current?.click()}
                            className="h-9 px-3.5 rounded-lg bg-rose-600 text-white text-xs font-semibold hover:bg-rose-500 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                          >
                            <Upload className="w-3.5 h-3.5" />
                            Upload Photo
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setConfigDraft((prev) => ({ ...prev, avatarUrl: TARA_AVATAR_URL }))
                            }
                            className="h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer whitespace-nowrap"
                          >
                            Reset Default
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Built-In Curated Presets */}
                    <div className="space-y-2 pt-2 border-t border-zinc-200/70 dark:border-zinc-800">
                      <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                        Curated Presets (1-Click Switch)
                      </div>
                      <div className="grid grid-cols-4 gap-2">
                        {ISHITA_PHOTOS.map((photo) => {
                          const selected = configDraft.avatarUrl === photo.url;
                          return (
                            <button
                              key={photo.id}
                              type="button"
                              data-testid={`admin-preset-${photo.id}`}
                              onClick={() =>
                                setConfigDraft((prev) => ({ ...prev, avatarUrl: photo.url }))
                              }
                              className={`relative aspect-square rounded-xl overflow-hidden border-2 transition-transform cursor-pointer ${
                                selected
                                  ? 'border-rose-500 scale-[1.03]'
                                  : 'border-transparent opacity-80 hover:opacity-100'
                              }`}
                              title={photo.title}
                            >
                              <img
                                src={photo.url}
                                alt={photo.title}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Custom HTTPS Image URL */}
                    <div className="space-y-1.5 pt-2 border-t border-zinc-200/70 dark:border-zinc-800">
                      <label
                        htmlFor="admin-avatar-url"
                        className="block text-xs font-medium text-zinc-500 dark:text-zinc-400"
                      >
                        Or Paste Custom HTTPS Image URL
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          id="admin-avatar-url"
                          type="url"
                          value={customUrlInput}
                          onChange={(e) => setCustomUrlInput(e.target.value)}
                          placeholder="https://example.com/companion.jpg"
                          className="flex-1 h-9 px-3 rounded-lg bg-zinc-50 dark:bg-[#121215] border border-zinc-200 dark:border-zinc-700 text-xs focus:outline-none focus:border-rose-500"
                        />
                        <button
                          type="button"
                          onClick={handleApplyCustomUrl}
                          className="h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer whitespace-nowrap"
                        >
                          Use URL
                        </button>
                      </div>
                    </div>
                  </section>

                  {/* Right: Global Persona, Privacy & Announcement Controls */}
                  <section className="lg:col-span-7 p-5 rounded-xl bg-white dark:bg-[#1a1a1e] border border-zinc-200 dark:border-zinc-800 space-y-4">
                    <div className="space-y-1.5">
                      <label
                        htmlFor="admin-persona-name"
                        className="block text-xs font-medium text-zinc-500 dark:text-zinc-400"
                      >
                        AI Companion Display Name
                      </label>
                      <input
                        id="admin-persona-name"
                        type="text"
                        maxLength={40}
                        value={configDraft.personaName}
                        onChange={(e) =>
                          setConfigDraft((prev) => ({ ...prev, personaName: e.target.value }))
                        }
                        className="w-full h-10 px-3.5 rounded-lg bg-zinc-50 dark:bg-[#121215] border border-zinc-200 dark:border-zinc-700 text-sm focus:outline-none focus:border-rose-500"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="admin-banner"
                        className="block text-xs font-medium text-zinc-500 dark:text-zinc-400"
                      >
                        Global Announcement Banner (Optional)
                      </label>
                      <input
                        id="admin-banner"
                        type="text"
                        maxLength={240}
                        value={configDraft.announcementBanner}
                        onChange={(e) =>
                          setConfigDraft((prev) => ({
                            ...prev,
                            announcementBanner: e.target.value,
                          }))
                        }
                        placeholder="Leave empty for no banner..."
                        className="w-full h-10 px-3.5 rounded-lg bg-zinc-50 dark:bg-[#121215] border border-zinc-200 dark:border-zinc-700 text-sm focus:outline-none focus:border-rose-500"
                      />
                    </div>

                    <div className="divide-y divide-zinc-200/70 dark:divide-zinc-800 pt-1">
                      <div className="py-3 flex items-center justify-between gap-4">
                        <div>
                          <div className="text-sm font-medium">Local-First Phone Chat Privacy</div>
                          <div className="text-xs text-zinc-500 dark:text-zinc-400">
                            Store normal user chat histories on their device only; mirror to cloud solely when safety-flagged.
                          </div>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={configDraft.localFirstChatDefault}
                          onClick={() =>
                            setConfigDraft((prev) => ({
                              ...prev,
                              localFirstChatDefault: !prev.localFirstChatDefault,
                            }))
                          }
                          className={`w-11 h-6 rounded-full p-0.5 transition-colors flex items-center shrink-0 cursor-pointer ${
                            configDraft.localFirstChatDefault
                              ? 'bg-emerald-600 justify-end'
                              : 'bg-zinc-300 dark:bg-zinc-700 justify-start'
                          }`}
                        >
                          <span className="w-5 h-5 rounded-full bg-white shadow-xs" />
                        </button>
                      </div>

                      <div className="py-3 flex items-center justify-between gap-4">
                        <div>
                          <div className="text-sm font-medium">Maintenance Mode</div>
                          <div className="text-xs text-zinc-500 dark:text-zinc-400">
                            Pause chatting for regular users while Super Admins keep full unlimited access.
                          </div>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={configDraft.maintenanceMode}
                          onClick={() =>
                            setConfigDraft((prev) => ({
                              ...prev,
                              maintenanceMode: !prev.maintenanceMode,
                            }))
                          }
                          className={`w-11 h-6 rounded-full p-0.5 transition-colors flex items-center shrink-0 cursor-pointer ${
                            configDraft.maintenanceMode
                              ? 'bg-rose-600 justify-end'
                              : 'bg-zinc-300 dark:bg-zinc-700 justify-start'
                          }`}
                        >
                          <span className="w-5 h-5 rounded-full bg-white shadow-xs" />
                        </button>
                      </div>
                    </div>

                    <div className="pt-2 flex justify-end">
                      <button
                        type="button"
                        data-testid="admin-save-config-btn"
                        disabled={savingConfig}
                        onClick={() => void handleSaveGlobalConfig()}
                        className="h-10 px-5 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 text-xs font-semibold hover:opacity-90 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                      >
                        {savingConfig ? 'Publishing...' : 'Save & Apply Live'}
                      </button>
                    </div>
                  </section>
                </div>
              </>
            )}

            {/* TAB 4B: PAID PHOTO LIBRARY */}
            {tab === 'photos' && (
              <AdminPaidPhotosTab
                currentUser={currentUser}
                isFirebaseSynced={isFirebaseSynced}
                onShowNotice={onShowNotice}
              />
            )}

            {/* TAB 5: SYSTEM HEALTH & IMMUTABLE AUDIT LOG */}
            {tab === 'audit' && (
              <>
                <div>
                  <h1 className="text-xl font-display font-semibold tracking-tight">
                    LLM Key Pools &amp; Admin Audit Trail
                  </h1>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                    Server-side model pool status and immutable log of every moderation or chat-inspection action.
                  </p>
                </div>

                {/* 6-Key Pool Status Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
                  {[
                    { label: 'Gemini Default', ok: health?.hasGeminiDefault },
                    { label: 'Gemini Key 1', ok: health?.hasGeminiKey1 },
                    { label: 'Gemini Key 2', ok: health?.hasGeminiKey2 },
                    { label: 'Groq Key 1', ok: health?.hasGroqKey1 },
                    { label: 'Groq Key 2', ok: health?.hasGroqKey2 },
                    { label: 'OpenRouter', ok: health?.hasOpenRouter },
                    { label: 'Active Slots', count: health?.activeChatSlots ?? 0 },
                  ].map((item) => (
                    <div
                      key={item.label}
                      className="p-3.5 rounded-xl bg-white dark:bg-[#1a1a1e] border border-zinc-200 dark:border-zinc-800"
                    >
                      <div className="text-[11px] text-zinc-500 dark:text-zinc-400">{item.label}</div>
                      {'count' in item ? (
                        <div className="mt-1 text-lg font-mono font-semibold tabular-nums">
                          {item.count}
                        </div>
                      ) : (
                        <div
                          className={`mt-1 text-xs font-semibold ${
                            item.ok
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-zinc-400'
                          }`}
                        >
                          {item.ok ? 'Connected' : 'Not Configured'}
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                {/* Audit Trail Table */}
                <section className="rounded-xl bg-white dark:bg-[#1a1a1e] border border-zinc-200 dark:border-zinc-800 overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
                    <h2 className="text-sm font-semibold">Immutable Admin Audit Log</h2>
                    <span className="text-xs font-mono tabular-nums text-zinc-500">
                      {auditLogs.length} entries
                    </span>
                  </div>
                  {auditLogs.length === 0 ? (
                    <div className="p-8 text-center text-xs text-zinc-500 dark:text-zinc-400">
                      No admin actions logged yet.
                    </div>
                  ) : (
                    <div className="divide-y divide-zinc-200/70 dark:divide-zinc-800/70">
                      {auditLogs.slice(0, 30).map((entry) => (
                        <div
                          key={entry.id}
                          className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                        >
                          <div className="space-y-0.5 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-semibold">{entry.adminName}</span>
                              <span className="text-zinc-400">·</span>
                              <span className="font-mono text-[11px] uppercase text-rose-600 dark:text-rose-400">
                                {entry.action.replace('_', ' ')}
                              </span>
                              {entry.targetUid && (
                                <>
                                  <span className="text-zinc-400">·</span>
                                  <span className="font-mono text-[11px] text-zinc-500">
                                    {entry.targetUid}
                                  </span>
                                </>
                              )}
                            </div>
                            <p className="text-zinc-600 dark:text-zinc-300">{entry.reason}</p>
                          </div>
                          <span className="font-mono tabular-nums text-[11px] text-zinc-400 shrink-0">
                            {formatDateTime(entry.createdAt)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </>
            )}
          </div>
        </div>
      </div>

      {/* PRIVACY-GATED CHAT INSPECTOR MODAL */}
      {inspectTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Inspect chat history for ${inspectTarget.name}`}
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
        >
          <button
            type="button"
            aria-label="Close chat inspector"
            onClick={() => setInspectTarget(null)}
            className="fixed inset-0 bg-black/75"
          />
          <div className="relative z-10 w-full max-w-lg max-h-[82vh] flex flex-col rounded-2xl bg-white dark:bg-[#1c1c20] border border-zinc-200 dark:border-zinc-800 overflow-hidden">
            <div className="px-5 py-4 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-display font-semibold">
                  Chat Inspector · {inspectTarget.name}
                </h2>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  Privacy-first access — every inspection is recorded in the Admin Audit Log.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectTarget(null)}
                aria-label="Close inspector"
                className="min-h-[36px] min-w-[36px] rounded-lg flex items-center justify-center text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {!inspectUnlocked ? (
              <form onSubmit={handleUnlockChatInspection} className="p-5 space-y-4">
                <div className="p-3.5 rounded-xl bg-zinc-50 dark:bg-[#141417] border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-600 dark:text-zinc-300 leading-relaxed flex items-start gap-2.5">
                  <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                  <span>
                    User chats are normally hidden and stored on the user&apos;s own phone. Reveal messages only for genuine safety or creepy-user review.
                  </span>
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="inspect-audit-reason" className="block text-xs font-medium">
                    Audit Reason (Required)
                  </label>
                  <input
                    id="inspect-audit-reason"
                    data-testid="inspect-reason-input"
                    type="text"
                    required
                    minLength={4}
                    maxLength={240}
                    value={inspectReason}
                    onChange={(e) => setInspectReason(e.target.value)}
                    placeholder="e.g. Reviewing automated harassment flag #42"
                    className="w-full h-10 px-3 rounded-lg bg-zinc-50 dark:bg-[#121215] border border-zinc-200 dark:border-zinc-700 text-xs focus:outline-none focus:border-rose-500"
                  />
                </div>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setInspectTarget(null)}
                    className="h-9 px-3.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    data-testid="inspect-unlock-btn"
                    disabled={inspectBusy}
                    className="h-9 px-4 rounded-lg bg-rose-600 text-white text-xs font-semibold hover:bg-rose-500 cursor-pointer"
                  >
                    {inspectBusy ? 'Logging & Loading...' : 'Log Audit & Reveal Chat'}
                  </button>
                </div>
              </form>
            ) : (
              <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
                <div className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400 pb-1 border-b border-zinc-200/70 dark:border-zinc-800">
                  Source:{' '}
                  {inspectedSource === 'cloud_safety_mirror'
                    ? 'Cloud Safety / Synced Mirror'
                    : inspectedSource === 'local_phone_vault'
                      ? 'Local Device Phone Vault'
                      : 'Local-Only on User Phone (Not Synced to Cloud)'}
                </div>
                {inspectedMessages.length === 0 ? (
                  <p className="py-8 text-center text-xs text-zinc-500 dark:text-zinc-400">
                    This user&apos;s messages are stored exclusively on their local phone with zero safety-flag cloud mirror records. Toggle the chat-mirror icon on this user if active moderation review is needed.
                  </p>
                ) : (
                  inspectedMessages.map((m) => (
                    <div
                      key={m.id}
                      className={`p-3 rounded-xl text-xs ${
                        m.sender === 'user'
                          ? 'bg-rose-500/10 border border-rose-500/20 ml-6'
                          : 'bg-zinc-100 dark:bg-[#242429] mr-6'
                      }`}
                    >
                      <div className="flex items-center justify-between text-[10px] text-zinc-500 mb-1">
                        <span className="font-semibold uppercase">
                          {m.sender === 'user' ? inspectTarget.name : configDraft.personaName}
                        </span>
                        <span className="font-mono tabular-nums">{formatDateTime(m.createdAt)}</span>
                      </div>
                      <p className="text-zinc-900 dark:text-zinc-100 leading-relaxed">{m.text}</p>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* BLOCK USER MODAL */}
      {blockTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Block ${blockTarget.name}`}
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
        >
          <button
            type="button"
            aria-label="Close block modal"
            onClick={() => setBlockTarget(null)}
            className="fixed inset-0 bg-black/75"
          />
          <div className="relative z-10 w-full max-w-md rounded-2xl bg-white dark:bg-[#1c1c20] border border-zinc-200 dark:border-zinc-800 p-5 space-y-4">
            <h2 className="text-base font-display font-semibold">
              Block {blockTarget.name}?
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Blocking immediately locks their account from sending chat messages or placing voice calls until unblocked.
            </p>
            <div className="space-y-1.5">
              <label htmlFor="block-reason-input" className="block text-xs font-medium">
                Suspension Reason
              </label>
              <input
                id="block-reason-input"
                type="text"
                maxLength={220}
                value={blockReasonDraft}
                onChange={(e) => setBlockReasonDraft(e.target.value)}
                className="w-full h-10 px-3 rounded-lg bg-zinc-50 dark:bg-[#121215] border border-zinc-200 dark:border-zinc-700 text-xs focus:outline-none focus:border-rose-500"
              />
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setBlockTarget(null)}
                className="h-9 px-3.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmBlock()}
                className="h-9 px-4 rounded-lg bg-rose-600 text-white text-xs font-semibold hover:bg-rose-500 cursor-pointer"
              >
                Confirm Block
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
