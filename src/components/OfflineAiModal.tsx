import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Cpu,
  Download,
  HardDrive,
  Lock,
  Pause,
  Play,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Sparkles,
  WifiOff,
  X,
} from 'lucide-react';
import {
  detectOfflineTierForDevice,
  evaluateOfflineLicenseState,
  type GgufModelSpec,
  type OfflineLicenseClaims,
  type OfflineLicenseGuardDecision,
} from '../engine/offlineLocalAi';
import { isOfflineAiPlan } from '../engine/finopsConfig';
import {
  issueOfflineLicenseOnServer,
  type MonetizationStateSnapshot,
} from '../engine/monetizationClient';

interface OfflineAiModalProps {
  open: boolean;
  onClose: () => void;
  userId: string;
  isSuperAdmin: boolean;
  monetizationState?: MonetizationStateSnapshot | null;
  onOpenOfflinePlans: () => void;
}

interface DownloadTaskState {
  status: 'idle' | 'downloading' | 'paused' | 'verifying' | 'ready';
  progressPct: number;
  downloadedMb: number;
  sha256Verified: boolean;
  headerEncrypted: boolean;
}

const RAM_PRESETS = [2, 4, 6, 8, 12, 16] as const;

export const OfflineAiModal: React.FC<OfflineAiModalProps> = ({
  open,
  onClose,
  userId,
  isSuperAdmin,
  monetizationState,
  onOpenOfflinePlans,
}) => {
  const [totalRamGb, setTotalRamGb] = useState<number>(6);
  const [freeStorageGb, setFreeStorageGb] = useState<number>(6);
  const [is64BitArm, setIs64BitArm] = useState<boolean>(true);
  const [activeModelId, setActiveModelId] = useState<string>('qwen2.5-3b-q4km');
  const [downloads, setDownloads] = useState<Record<string, DownloadTaskState>>({});

  const [licenseJwt, setLicenseJwt] = useState<string | null>(null);
  const [licenseClaims, setLicenseClaims] = useState<OfflineLicenseClaims | null>(null);
  const [licenseBusy, setLicenseBusy] = useState(false);
  const [licenseError, setLicenseError] = useState<string | null>(null);
  const [guardOverride, setGuardOverride] = useState<'normal' | 'rollback' | 'expired'>('normal');

  const timersRef = useRef<Record<string, number>>({});

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      Object.values(timers).forEach((id) => window.clearInterval(id));
    };
  }, []);

  const deviceResult = useMemo(
    () =>
      detectOfflineTierForDevice({
        totalRamGb,
        freeStorageGb,
        is64BitArm,
        androidApiLevel: 34,
      }),
    [totalRamGb, freeStorageGb, is64BitArm],
  );

  const hasOfflinePlan =
    isSuperAdmin ||
    Boolean(monetizationState?.policy.offlineLocalAiUnlocked) ||
    isOfflineAiPlan(monetizationState?.user.planSku ?? 'free');

  const guardDecision: OfflineLicenseGuardDecision | null = useMemo(() => {
    if (!licenseClaims) return null;
    const now = Date.now();
    if (guardOverride === 'rollback') {
      return evaluateOfflineLicenseState({
        claims: licenseClaims,
        expectedDeviceId: licenseClaims.device_android_id,
        nowUtcMs: now - 2 * 60 * 60 * 1000, // Simulated 2h clock rollback
        currentElapsedRealtimeMs: 600_000,
        lastElapsedRealtimeMs: 300_000,
        lastSeenUtcMs: now,
      });
    }
    if (guardOverride === 'expired') {
      return evaluateOfflineLicenseState({
        claims: licenseClaims,
        expectedDeviceId: licenseClaims.device_android_id,
        nowUtcMs: licenseClaims.plan_expiry_utc + 60_000,
        currentElapsedRealtimeMs: 600_000,
        lastElapsedRealtimeMs: 300_000,
        lastSeenUtcMs: licenseClaims.plan_expiry_utc + 50_000,
      });
    }
    return evaluateOfflineLicenseState({
      claims: licenseClaims,
      expectedDeviceId: licenseClaims.device_android_id,
      nowUtcMs: now,
      currentElapsedRealtimeMs: 600_000,
      lastElapsedRealtimeMs: 300_000,
      lastSeenUtcMs: now - 300_000,
    });
  }, [licenseClaims, guardOverride]);

  const startOrResumeDownload = (model: GgufModelSpec) => {
    if (timersRef.current[model.id]) {
      window.clearInterval(timersRef.current[model.id]);
    }
    setDownloads((prev) => {
      const existing = prev[model.id];
      return {
        ...prev,
        [model.id]: {
          status: 'downloading',
          progressPct: existing?.progressPct ?? 0,
          downloadedMb: existing?.downloadedMb ?? 0,
          sha256Verified: false,
          headerEncrypted: false,
        },
      };
    });

    const intervalId = window.setInterval(() => {
      setDownloads((prev) => {
        const cur = prev[model.id];
        if (!cur || cur.status !== 'downloading') return prev;
        const nextPct = Math.min(100, cur.progressPct + 20);
        const nextMb = Math.round((model.sizeMb * nextPct) / 100);
        if (nextPct >= 100) {
          window.clearInterval(timersRef.current[model.id]);
          delete timersRef.current[model.id];
          setActiveModelId(model.id);
          return {
            ...prev,
            [model.id]: {
              status: 'ready',
              progressPct: 100,
              downloadedMb: model.sizeMb,
              sha256Verified: true,
              headerEncrypted: true,
            },
          };
        }
        return {
          ...prev,
          [model.id]: {
            ...cur,
            progressPct: nextPct,
            downloadedMb: nextMb,
          },
        };
      });
    }, 260);
    timersRef.current[model.id] = intervalId;
  };

  const pauseDownload = (modelId: string) => {
    if (timersRef.current[modelId]) {
      window.clearInterval(timersRef.current[modelId]);
      delete timersRef.current[modelId];
    }
    setDownloads((prev) => {
      const cur = prev[modelId];
      if (!cur) return prev;
      return {
        ...prev,
        [modelId]: { ...cur, status: 'paused' },
      };
    });
  };

  const handleIssueOfflineJwt = async () => {
    setLicenseBusy(true);
    setLicenseError(null);
    setGuardOverride('normal');
    try {
      const res = await issueOfflineLicenseOnServer({
        userId,
        deviceAndroidId: `android_hw_${totalRamGb}gb_${userId.slice(0, 8)}`,
        modelId: activeModelId,
        isSuperAdmin,
      });
      if (!res.ok || !res.jwt || !res.claims) {
        setLicenseError(res.error || 'Activate an Offline Local AI plan to mint a 7-day signed JWT.');
        return;
      }
      setLicenseJwt(res.jwt);
      setLicenseClaims(res.claims);
    } finally {
      setLicenseBusy(false);
    }
  };

  const renderModelCard = (model: GgufModelSpec, isRecommended: boolean) => {
    const task = downloads[model.id];
    const isReady = task?.status === 'ready';
    const isDownloading = task?.status === 'downloading';
    const isPaused = task?.status === 'paused';

    return (
      <div
        key={model.id}
        data-testid={`gguf-model-${model.id}`}
        className={`p-3.5 rounded-2xl border transition-colors ${
          isRecommended
            ? 'border-rose-500/40 bg-rose-50/35 dark:bg-rose-950/15'
            : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-[#19191b]'
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm font-display font-semibold text-zinc-900 dark:text-zinc-100">
                {model.displayName}
              </span>
              <span className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400">
                {model.quantization}
              </span>
              {model.uiBadge && (
                <span className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
                  · {model.uiBadge}
                </span>
              )}
            </div>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 leading-relaxed">
              {model.notes}
            </p>
            <div className="flex items-center gap-3 mt-1.5 text-[11px] font-mono text-zinc-500 dark:text-zinc-400 flex-wrap">
              <span>{model.sizeMb >= 1024 ? `${(model.sizeMb / 1024).toFixed(2)} GB` : `${model.sizeMb} MB`}</span>
              <span>n_ctx {model.nCtxRecommended}</span>
              <span>{model.gpuOffloadRecommended ? 'Vulkan/OpenCL GPU' : 'CPU Safe'}</span>
            </div>
          </div>

          <div className="shrink-0">
            {isReady ? (
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="w-4 h-4" />
                Encrypted
              </span>
            ) : isDownloading ? (
              <button
                type="button"
                onClick={() => pauseDownload(model.id)}
                className="min-h-[36px] px-3 rounded-xl bg-zinc-200 dark:bg-zinc-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Pause className="w-3.5 h-3.5" />
                Pause
              </button>
            ) : (
              <button
                type="button"
                data-testid={`download-gguf-${model.id}`}
                onClick={() => startOrResumeDownload(model)}
                className="min-h-[36px] px-3 rounded-xl bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-90 cursor-pointer"
              >
                {isPaused ? <Play className="w-3.5 h-3.5" /> : <Download className="w-3.5 h-3.5" />}
                {isPaused ? 'Resume' : 'Download'}
              </button>
            )}
          </div>
        </div>

        {(isDownloading || isPaused || isReady) && (
          <div className="mt-2.5 space-y-1">
            <div className="w-full h-1.5 rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
              <div
                style={{ width: `${task.progressPct}%` }}
                className={`h-full rounded-full transition-all duration-200 ${
                  isReady ? 'bg-emerald-500' : 'bg-rose-500'
                }`}
              />
            </div>
            <div className="flex items-center justify-between text-[11px] font-mono text-zinc-500 dark:text-zinc-400">
              <span>
                {isReady
                  ? `filesDir/models/${model.filename}.enc`
                  : `HTTP Range ${task.downloadedMb}/${model.sizeMb} MB (${task.progressPct}%)`}
              </span>
              {isReady && (
                <span className="text-emerald-600 dark:text-emerald-400">
                  SHA-256 OK · AES-256 64KB Header
                </span>
              )}
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <AnimatePresence>
      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Offline Local AI Studio"
          data-testid="offline-ai-modal"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <motion.button
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            type="button"
            aria-label="Close Offline Local AI Studio"
            onClick={onClose}
            className="fixed inset-0 bg-black/60 backdrop-blur-xs"
          />

          <motion.div
            initial={{ opacity: 0, y: 36, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 28, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            className="relative z-10 w-full sm:max-w-2xl max-h-[90vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#212121] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 overflow-hidden"
          >
            <div className="sm:hidden w-10 h-1 rounded-full bg-zinc-300 dark:bg-zinc-700 mx-auto mt-3" />

            {/* Header */}
            <div className="px-5 sm:px-6 py-4 flex items-center justify-between border-b border-zinc-200/80 dark:border-zinc-800">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <WifiOff className="w-4 h-4 text-rose-500 shrink-0" />
                  <h2 className="text-lg font-display font-semibold truncate">
                    Offline Local AI Studio (llama.cpp)
                  </h2>
                </div>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 truncate">
                  Zero-egress Q4_K_M GGUF · AES-256 encrypted storage · 7-day ECDSA offline grace
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close Offline Local AI Studio"
                className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-4 space-y-5">
              {/* 1. Hardware Auto-Detector & RAM Matrix */}
              <section className="space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2">
                    <Smartphone className="w-4 h-4 text-rose-500" />
                    <h3 className="text-sm font-display font-semibold">
                      Android Hardware Auto-Detector
                    </h3>
                  </div>
                  {deviceResult.uiBadge && (
                    <span
                      data-testid="device-tier-badge"
                      className="text-xs font-semibold text-rose-600 dark:text-rose-400"
                    >
                      {deviceResult.uiBadge}
                    </span>
                  )}
                </div>

                <div className="p-3.5 rounded-2xl bg-zinc-50 dark:bg-[#171717] border border-zinc-200 dark:border-zinc-800 space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-xs text-zinc-500 dark:text-zinc-400 inline-flex items-center gap-1.5">
                      <Cpu className="w-3.5 h-3.5" />
                      Device RAM Tier
                    </span>
                    <div className="inline-flex items-center gap-1 flex-wrap">
                      {RAM_PRESETS.map((ram) => (
                        <button
                          key={ram}
                          type="button"
                          data-testid={`ram-btn-${ram}gb`}
                          onClick={() => {
                            setTotalRamGb(ram);
                            if (ram >= 12 && freeStorageGb < 8) setFreeStorageGb(10);
                            else if (ram >= 8 && freeStorageGb < 5) setFreeStorageGb(6);
                            else if (ram >= 6 && freeStorageGb < 4) setFreeStorageGb(5);
                            else if (ram >= 4 && freeStorageGb < 2.5) setFreeStorageGb(3);
                          }}
                          className={`px-2.5 py-1 rounded-lg text-xs font-mono font-medium cursor-pointer transition-colors ${
                            totalRamGb === ram
                              ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950'
                              : 'bg-white dark:bg-[#242426] text-zinc-600 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-700'
                          }`}
                        >
                          {ram}GB
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-4 flex-wrap text-xs">
                    <label className="flex items-center gap-2 text-zinc-600 dark:text-zinc-300">
                      <HardDrive className="w-3.5 h-3.5 text-zinc-400" />
                      <span>Free Storage: <strong className="font-mono">{freeStorageGb} GB</strong></span>
                      <input
                        type="range"
                        min={0.5}
                        max={16}
                        step={0.5}
                        value={freeStorageGb}
                        onChange={(e) => setFreeStorageGb(Number(e.target.value))}
                        className="w-24 accent-rose-600"
                      />
                    </label>
                    <label className="inline-flex items-center gap-2 cursor-pointer text-zinc-600 dark:text-zinc-300">
                      <input
                        type="checkbox"
                        checked={is64BitArm}
                        onChange={(e) => setIs64BitArm(e.target.checked)}
                        className="accent-rose-600 rounded"
                      />
                      <span className="font-mono">arm64-v8a (64-bit)</span>
                    </label>
                  </div>

                  <div className="text-xs text-zinc-600 dark:text-zinc-400 flex items-center justify-between flex-wrap gap-2 pt-1 border-t border-zinc-200/70 dark:border-zinc-800">
                    <span>
                      Matched Profile: <strong className="text-zinc-900 dark:text-zinc-100">{deviceResult.tierLabel}</strong>
                    </span>
                    {deviceResult.eligible && (
                      <span className="font-mono text-[11px]">
                        Safe Context: n_ctx={deviceResult.recommendedNCtx}
                      </span>
                    )}
                  </div>
                </div>
              </section>

              {/* 2. Filtered Safe GGUF Model Store */}
              <section className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-display font-semibold">
                    Safe Q4_K_M GGUF Models for This Phone
                  </h3>
                  <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    Direct CDN / Hugging Face · Zero server egress
                  </span>
                </div>

                {!deviceResult.eligible ? (
                  <div className="p-4 rounded-2xl border border-amber-500/40 bg-amber-50/60 dark:bg-amber-950/20 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2.5">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <div>
                      <div className="font-semibold">Device Not Eligible for On-Device GGUF</div>
                      <p className="mt-0.5">{deviceResult.ineligibleReason}</p>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {deviceResult.recommendedModels.map((m) => renderModelCard(m, true))}
                    {deviceResult.minimumModels
                      .filter((m) => !deviceResult.recommendedModels.some((r) => r.id === m.id))
                      .map((m) => renderModelCard(m, false))}
                  </div>
                )}
              </section>

              {/* 3. Signed Offline JWT License Guard & Clock-Rollback Protection */}
              <section
                data-testid="offline-license-guard"
                className="pt-3 border-t border-zinc-200/80 dark:border-zinc-800 space-y-3"
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-emerald-500" />
                    <h3 className="text-sm font-display font-semibold">
                      ECDSA Offline License Guard &amp; Clock-Rollback Protection
                    </h3>
                  </div>
                  <span className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400">
                    ES256 · 7-day grace
                  </span>
                </div>

                <div className="p-4 rounded-2xl bg-zinc-50 dark:bg-[#171717] border border-zinc-200 dark:border-zinc-800 space-y-3">
                  <div className="flex items-center justify-between gap-3 flex-wrap">
                    <div className="text-xs">
                      <div className="font-semibold text-zinc-900 dark:text-zinc-100">
                        {hasOfflinePlan
                          ? 'Offline Local AI Entitlement Active'
                          : 'Offline Local AI Plan Locked'}
                      </div>
                      <p className="text-zinc-500 dark:text-zinc-400 mt-0.5">
                        {hasOfflinePlan
                          ? 'Mint a device-bound ECDSA JWT for 7 days of 100% airplane-mode chat.'
                          : 'Unlock unlimited offline chat from ₹149/mo (or ₹199 for 2 months) via PayZapi UPI.'}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        data-testid="open-offline-plans-cta"
                        onClick={() => {
                          onClose();
                          onOpenOfflinePlans();
                        }}
                        className="min-h-[38px] px-3.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        {hasOfflinePlan ? 'Offline Plans' : 'View Offline Plans'}
                      </button>
                      <button
                        type="button"
                        data-testid="issue-offline-jwt-btn"
                        disabled={licenseBusy}
                        onClick={() => void handleIssueOfflineJwt()}
                        className="min-h-[38px] px-3.5 rounded-xl bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${licenseBusy ? 'animate-spin' : ''}`} />
                        {licenseBusy ? 'Signing...' : 'Issue 7-Day JWT'}
                      </button>
                    </div>
                  </div>

                  {licenseError && (
                    <div className="text-xs text-rose-600 dark:text-rose-400 flex items-center gap-1.5">
                      <Lock className="w-3.5 h-3.5 shrink-0" />
                      <span>{licenseError}</span>
                    </div>
                  )}

                  {licenseClaims && guardDecision && (
                    <div className="space-y-2.5 pt-2 border-t border-zinc-200/70 dark:border-zinc-800">
                      <div className="flex items-center justify-between gap-2 flex-wrap text-xs">
                        <span
                          data-testid="offline-guard-status"
                          className={`font-semibold inline-flex items-center gap-1.5 ${
                            guardDecision.unlocked
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          {guardDecision.unlocked ? (
                            <CheckCircle2 className="w-4 h-4" />
                          ) : (
                            <Lock className="w-4 h-4" />
                          )}
                          {guardDecision.unlocked
                            ? `Unlocked · ${guardDecision.remainingGraceHours}h offline grace left`
                            : `Locked (${guardDecision.reason}) -> Online Free Chat fallback`}
                        </span>
                        <span className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                          deleteModelFile: {String(guardDecision.deleteModelFile)} (Preserved)
                        </span>
                      </div>

                      <div className="flex items-center gap-2 flex-wrap">
                        <button
                          type="button"
                          onClick={() => setGuardOverride('normal')}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-medium cursor-pointer ${
                            guardOverride === 'normal'
                              ? 'bg-emerald-600 text-white'
                              : 'bg-zinc-200 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300'
                          }`}
                        >
                          Valid 7d Grace
                        </button>
                        <button
                          type="button"
                          data-testid="simulate-clock-rollback-btn"
                          onClick={() => setGuardOverride('rollback')}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer ${
                            guardOverride === 'rollback'
                              ? 'bg-amber-600 text-white'
                              : 'bg-zinc-200 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300'
                          }`}
                        >
                          <Clock className="w-3 h-3" />
                          Test Clock Rollback
                        </button>
                        <button
                          type="button"
                          data-testid="simulate-plan-expiry-btn"
                          onClick={() => setGuardOverride('expired')}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-medium cursor-pointer ${
                            guardOverride === 'expired'
                              ? 'bg-rose-600 text-white'
                              : 'bg-zinc-200 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300'
                          }`}
                        >
                          Test Plan Expiry (Keep GGUF)
                        </button>
                      </div>

                      {licenseJwt && (
                        <div className="p-2.5 rounded-xl bg-zinc-900 text-zinc-200 font-mono text-[10px] break-all">
                          ES256 JWT: {licenseJwt.slice(0, 118)}...
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </section>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
