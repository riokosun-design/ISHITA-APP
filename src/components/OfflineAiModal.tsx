import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  CheckCircle2,
  Download,
  HardDrive,
  Loader2,
  Play,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import {
  OFFLINE_GGUF_CATALOG,
  detectOfflineTierForDevice,
  type GgufModelSpec,
} from '../engine/offlineLocalAi';
import {
  cancelOfflineModelDownload,
  deleteOfflineModelFromApp,
  downloadOfflineModelInApp,
  getOfflineEngineSnapshot,
  loadOfflineModelIntoMemory,
  refreshCachedOfflineModels,
  setOfflineModeEnabled,
  subscribeOfflineEngine,
  type OfflineEngineSnapshot,
} from '../lib/localWllamaEngine';

interface OfflineAiModalProps {
  open: boolean;
  onClose: () => void;
  onOfflineReady?: (model: GgufModelSpec) => void;
}

const PHONE_RAM_OPTIONS = [
  { ram: 2, label: '2 GB', hint: 'Basic' },
  { ram: 4, label: '4 GB', hint: 'Normal' },
  { ram: 6, label: '6 GB', hint: 'Standard' },
  { ram: 8, label: '8 GB', hint: 'Fast' },
  { ram: 12, label: '12+ GB', hint: 'Flagship' },
] as const;

function detectDefaultRamGb(): number {
  if (typeof navigator === 'undefined') return 6;
  const mem = Number((navigator as Navigator & { deviceMemory?: number }).deviceMemory || 0);
  if (mem >= 10) return 12;
  if (mem >= 7) return 8;
  if (mem >= 5) return 6;
  if (mem >= 3) return 4;
  if (mem > 0) return 2;
  return 6;
}

function formatSizeMb(sizeMb: number): string {
  if (sizeMb >= 1000) return `${(sizeMb / 1024).toFixed(1)} GB`;
  return `${sizeMb} MB`;
}

function formatBytes(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  if (mb >= 1000) return `${(mb / 1024).toFixed(2)} GB`;
  return `${Math.round(mb)} MB`;
}

function formatSpeed(bytesPerSec: number): string {
  if (!bytesPerSec || bytesPerSec <= 0) return '';
  const mbps = bytesPerSec / (1024 * 1024);
  if (mbps >= 1) return `${mbps.toFixed(1)} MB/s`;
  return `${Math.max(1, Math.round(bytesPerSec / 1024))} KB/s`;
}

function formatEta(etaSeconds: number | null): string {
  if (etaSeconds === null || etaSeconds <= 0) return '';
  if (etaSeconds < 60) return `~${etaSeconds}s left`;
  const mins = Math.floor(etaSeconds / 60);
  const secs = etaSeconds % 60;
  return `~${mins}m ${secs}s left`;
}

export const OfflineAiModal: React.FC<OfflineAiModalProps> = ({
  open,
  onClose,
  onOfflineReady,
}) => {
  const [selectedRam, setSelectedRam] = useState<number>(() => detectDefaultRamGb());
  const [engine, setEngine] = useState<OfflineEngineSnapshot>(() => getOfflineEngineSnapshot());
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [justInstalledModel, setJustInstalledModel] = useState<GgufModelSpec | null>(null);

  useEffect(() => {
    const unsub = subscribeOfflineEngine(setEngine);
    return unsub;
  }, []);

  useEffect(() => {
    if (open) {
      void refreshCachedOfflineModels();
    } else {
      setJustInstalledModel(null);
    }
  }, [open]);

  const freeStorageForRam =
    selectedRam >= 12 ? 12 : selectedRam >= 8 ? 8 : selectedRam >= 6 ? 6 : selectedRam >= 4 ? 4 : 2;

  const deviceResult = useMemo(
    () =>
      detectOfflineTierForDevice({
        totalRamGb: selectedRam,
        freeStorageGb: freeStorageForRam,
        is64BitArm: true,
        androidApiLevel: 34,
      }),
    [selectedRam, freeStorageForRam],
  );

  // Put already-downloaded models first so user always sees their saved models right at the top
  const visibleModels = useMemo(() => {
    const cachedSet = new Set(engine.cachedUrls);
    const rec = deviceResult.recommendedModels;
    const min = deviceResult.minimumModels.filter((m) => !rec.some((r) => r.id === m.id));
    const savedExtras = OFFLINE_GGUF_CATALOG.filter(
      (m) => cachedSet.has(m.downloadUrl) && !rec.some((r) => r.id === m.id) && !min.some((x) => x.id === m.id),
    );
    return [...savedExtras, ...rec, ...min];
  }, [deviceResult, engine.cachedUrls]);

  const activeModel = useMemo(
    () => OFFLINE_GGUF_CATALOG.find((m) => m.id === engine.activeModelId) || null,
    [engine.activeModelId],
  );

  const handleDownloadInApp = async (model: GgufModelSpec) => {
    setJustInstalledModel(null);
    const ok = await downloadOfflineModelInApp(model);
    if (ok) {
      const loaded = await loadOfflineModelIntoMemory(model);
      if (loaded) {
        setJustInstalledModel(model);
        onOfflineReady?.(model);
      }
    }
  };

  const handleUseInApp = async (model: GgufModelSpec) => {
    const ok = await loadOfflineModelIntoMemory(model);
    if (ok) {
      setJustInstalledModel(model);
      onOfflineReady?.(model);
      onClose();
    }
  };

  const handleDelete = async (model: GgufModelSpec) => {
    setDeletingId(model.id);
    try {
      await deleteOfflineModelFromApp(model);
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Free Offline Chat"
          data-testid="offline-ai-modal"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <motion.button
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            type="button"
            aria-label="Close Offline Chat"
            onClick={onClose}
            className="fixed inset-0 bg-black/75"
          />

          <motion.div
            initial={{ opacity: 0, y: 36, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 28, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            className="relative z-10 w-full sm:max-w-lg max-h-[90dvh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#1e1e22] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 overflow-hidden pb-[env(safe-area-inset-bottom,0px)] gpu-layer"
          >
            <div className="sm:hidden w-10 h-1 rounded-full bg-zinc-300 dark:bg-zinc-700 mx-auto mt-3 shrink-0" />

            {/* Clean Header */}
            <div className="px-5 py-4 flex items-center justify-between border-b border-zinc-200/80 dark:border-zinc-800 shrink-0">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <WifiOff className="w-4 h-4 text-emerald-500 shrink-0" />
                  <h2 className="text-lg font-display font-semibold truncate">
                    Offline Chat
                  </h2>
                  <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                    FREE
                  </span>
                </div>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                  Downloads inside the app &amp; chats right here without internet
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close Offline Chat"
                className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer tap-bounce"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
              {/* Active Offline Mode Switch when a model is already saved */}
              {activeModel && engine.cachedUrls.includes(activeModel.downloadUrl) && (
                <div className="p-3.5 rounded-2xl border border-emerald-500/35 bg-emerald-500/10 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                      {engine.offlineModeEnabled ? (
                        <WifiOff className="w-3.5 h-3.5 shrink-0" />
                      ) : (
                        <Wifi className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span className="truncate">
                        {engine.offlineModeEnabled
                          ? `Offline Chat ON · ${activeModel.displayName}`
                          : `Online Cloud ON (${activeModel.displayName} ready)`}
                      </span>
                    </div>
                    <p className="text-[11px] text-emerald-800/80 dark:text-emerald-200/80 mt-0.5">
                      {engine.offlineModeEnabled
                        ? 'Ishita will reply inside the app using your phone — no data needed.'
                        : 'Switch ON to chat directly on your phone without internet.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    data-testid="toggle-offline-ai-mode"
                    onClick={() => setOfflineModeEnabled(!engine.offlineModeEnabled)}
                    className={`shrink-0 px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer tap-bounce transition-colors ${
                      engine.offlineModeEnabled
                        ? 'bg-emerald-600 text-white'
                        : 'bg-white dark:bg-[#232328] text-zinc-900 dark:text-zinc-100 border border-zinc-200 dark:border-zinc-700'
                    }`}
                  >
                    {engine.offlineModeEnabled ? 'ON' : 'Turn ON'}
                  </button>
                </div>
              )}

              {/* 100% Free Banner */}
              {!activeModel && (
                <div className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 flex items-start gap-2.5">
                  <Sparkles className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                  <div className="text-xs leading-relaxed">
                    <div className="font-semibold text-emerald-700 dark:text-emerald-300">
                      100% Free · Stored in Private OPFS Vault
                    </div>
                    <p className="text-emerald-800/80 dark:text-emerald-200/80 mt-0.5">
                      GGUF weights save persistently inside this app&apos;s OPFS storage (never Chrome downloads). Once saved, chat right here even with Wi-Fi &amp; mobile data OFF.
                    </p>
                  </div>
                </div>
              )}

              {/* OPFS Persistent Storage Status & Quota Bar */}
              <div
                data-testid="opfs-storage-bar"
                className="px-3.5 py-2.5 rounded-2xl bg-zinc-50 dark:bg-[#161619] border border-zinc-200/80 dark:border-zinc-800 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-zinc-700 dark:text-zinc-200">
                    <HardDrive className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                    <span>{engine.opfsSupported ? 'OPFS App Storage' : 'OPFS Unavailable'}</span>
                  </span>
                  {engine.opfsPersisted ? (
                    <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-semibold">
                      <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                      <span>Persistent</span>
                    </span>
                  ) : (
                    <span className="text-zinc-500 dark:text-zinc-400 font-medium">
                      Private Vault
                    </span>
                  )}
                </div>
                {engine.opfsQuotaBytes > 0 && (
                  <div className="h-1.5 w-full rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-emerald-500 transition-[width] duration-300 ease-out"
                      style={{
                        width: `${Math.min(100, Math.max(engine.opfsUsageBytes > 0 ? 3 : 0, Math.round((engine.opfsUsageBytes / engine.opfsQuotaBytes) * 100)))}%`,
                      }}
                    />
                  </div>
                )}
                <div className="flex items-center justify-between text-[10px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                  <span>{formatBytes(engine.opfsUsageBytes)} saved</span>
                  <span>
                    {engine.opfsFreeBytes !== null
                      ? `${formatBytes(engine.opfsFreeBytes)} free`
                      : `${engine.cachedUrls.length} model${engine.cachedUrls.length === 1 ? '' : 's'} cached`}
                  </span>
                </div>
              </div>

              {engine.lastError && (
                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-600 dark:text-rose-300">
                  {engine.lastError}
                </div>
              )}

              {/* Simple Phone RAM Selector */}
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-600 dark:text-zinc-300">
                  <Smartphone className="w-3.5 h-3.5 text-rose-500" />
                  <span>Select your phone RAM</span>
                </div>
                <div className="grid grid-cols-5 gap-1.5">
                  {PHONE_RAM_OPTIONS.map((opt) => {
                    const active = selectedRam === opt.ram;
                    return (
                      <button
                        key={opt.ram}
                        type="button"
                        data-testid={`ram-btn-${opt.ram}gb`}
                        onClick={() => setSelectedRam(opt.ram)}
                        className={`py-2 px-1 rounded-xl text-center transition-colors cursor-pointer border tap-bounce ${
                          active
                            ? 'bg-rose-600 border-rose-600 text-white'
                            : 'bg-zinc-50 dark:bg-[#161619] border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:border-rose-500/40'
                        }`}
                      >
                        <div className="text-xs font-semibold">{opt.label}</div>
                        <div
                          className={`text-[10px] mt-0.5 ${
                            active ? 'text-rose-100' : 'text-zinc-400'
                          }`}
                        >
                          {opt.hint}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Real In-App Models List */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-display font-semibold">
                    Ready for your phone
                  </h3>
                  <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    In-app download
                  </span>
                </div>

                {visibleModels.map((model, idx) => {
                  const isCached = engine.cachedUrls.includes(model.downloadUrl);
                  const isDownloadingThis = engine.downloading?.modelId === model.id;
                  const isLoadingThis = engine.loadingModelId === model.id;
                  const isActive = engine.activeModelId === model.id && engine.offlineModeEnabled && isCached;
                  const isRecommended = idx === 0 && !isCached;
                  const anyBusy =
                    Boolean(engine.downloading) ||
                    Boolean(engine.loadingModelId) ||
                    deletingId !== null;

                  return (
                    <div
                      key={model.id}
                      data-testid={`gguf-model-${model.id}`}
                      style={{ animationDelay: `${Math.min(idx * 40, 200)}ms` }}
                      className={`card-stagger p-4 rounded-2xl border transition-colors ${
                        isActive
                          ? 'border-emerald-500/60 bg-emerald-500/8'
                          : isRecommended
                            ? 'border-rose-500/45 bg-rose-50/40 dark:bg-rose-950/15'
                            : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-[#161619]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-display font-semibold text-zinc-900 dark:text-zinc-100">
                              {model.displayName}
                            </span>
                            {isActive ? (
                              <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                                · Active in App
                              </span>
                            ) : isCached ? (
                              <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                                · Saved in OPFS
                              </span>
                            ) : model.uiBadge ? (
                              <span className="text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                                · {model.uiBadge}
                              </span>
                            ) : null}
                          </div>
                          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1 leading-relaxed">
                            {model.notes}
                          </p>
                        </div>
                        <span className="shrink-0 text-xs font-mono font-semibold text-zinc-700 dark:text-zinc-200 bg-white dark:bg-[#232328] px-2.5 py-1 rounded-lg border border-zinc-200/80 dark:border-zinc-700/80">
                          {isCached && engine.modelSizesBytes[model.downloadUrl]
                            ? formatBytes(engine.modelSizesBytes[model.downloadUrl])
                            : formatSizeMb(model.sizeMb)}
                        </span>
                      </div>

                      {/* Real Native-Style In-App 0% -> 100% Download Animation */}
                      {isDownloadingThis && engine.downloading && (() => {
                        const pct = Math.max(0, Math.min(100, engine.downloading.percent));
                        const radius = 20;
                        const circumference = 2 * Math.PI * radius;
                        const dashOffset = circumference - (pct / 100) * circumference;
                        const isInstalling = engine.downloading.phase === 'installing';
                        const speedLabel = formatSpeed(engine.downloading.speedBytesPerSec);
                        const etaLabel = formatEta(engine.downloading.etaSeconds);
                        return (
                          <div className="mt-3 p-3 rounded-xl bg-white dark:bg-[#1e1e22] border border-rose-500/30 space-y-2.5 gpu-layer">
                            <div className="flex items-center gap-3">
                              <div className="relative w-12 h-12 shrink-0 flex items-center justify-center">
                                <svg className="w-12 h-12 -rotate-90" viewBox="0 0 48 48" aria-hidden="true">
                                  <circle
                                    cx="24"
                                    cy="24"
                                    r={radius}
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="4"
                                    className="text-zinc-200 dark:text-zinc-700"
                                  />
                                  <circle
                                    cx="24"
                                    cy="24"
                                    r={radius}
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="4"
                                    strokeLinecap="round"
                                    strokeDasharray={circumference}
                                    strokeDashoffset={dashOffset}
                                    className={`${isInstalling ? 'text-emerald-500' : 'text-rose-500'} transition-[stroke-dashoffset] duration-200 ease-out`}
                                  />
                                </svg>
                                <span
                                  data-testid={`download-pct-${model.id}`}
                                  className="absolute text-[11px] font-mono font-bold tabular-nums text-zinc-900 dark:text-zinc-100"
                                >
                                  {pct}%
                                </span>
                              </div>
                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                                    {isInstalling
                                      ? 'Fitting AI inside Ishita...'
                                      : 'Saving weights to OPFS...'}
                                  </span>
                                  {!isInstalling && speedLabel && (
                                    <span className="text-[10px] font-mono font-semibold text-rose-600 dark:text-rose-400 shrink-0 tabular-nums">
                                      {speedLabel}
                                    </span>
                                  )}
                                </div>
                                <div className="h-2 w-full rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
                                  <div
                                    className={`h-full rounded-full transition-[width] duration-200 ease-out progress-shimmer ${
                                      isInstalling ? 'bg-emerald-500' : 'bg-rose-600'
                                    }`}
                                    style={{ width: `${Math.max(3, pct)}%` }}
                                  />
                                </div>
                                <div className="flex items-center justify-between text-[10px] text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
                                  <span>
                                    {formatBytes(engine.downloading.loaded)} / {formatBytes(engine.downloading.total)}
                                  </span>
                                  <span>
                                    {isInstalling
                                      ? 'Almost ready'
                                      : etaLabel || 'Saved in app'}
                                  </span>
                                </div>
                              </div>
                            </div>
                          </div>
                        );
                      })()}

                      {justInstalledModel?.id === model.id && !isDownloadingThis && isActive && (
                        <div className="mt-3 px-3 py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/35 flex items-center gap-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                          <CheckCircle2 className="w-4 h-4 shrink-0" />
                          <span>Fitted inside Ishita! Ready to chat offline.</span>
                        </div>
                      )}

                      <div className="mt-3 flex items-center gap-2">
                        {isDownloadingThis ? (
                          <button
                            type="button"
                            onClick={cancelOfflineModelDownload}
                            className="flex-1 min-h-[42px] px-4 rounded-xl bg-zinc-200 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer tap-bounce"
                          >
                            <X className="w-4 h-4" />
                            <span>Cancel Download</span>
                          </button>
                        ) : isCached ? (
                          <>
                            <button
                              type="button"
                              disabled={anyBusy}
                              data-testid={`use-offline-${model.id}`}
                              onClick={() => void handleUseInApp(model)}
                              className={`flex-1 min-h-[42px] px-4 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer tap-bounce disabled:opacity-50 ${
                                isActive
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950'
                              }`}
                            >
                              {isLoadingThis ? (
                                <>
                                  <Loader2 className="w-4 h-4 animate-spin" />
                                  <span>Starting AI...</span>
                                </>
                              ) : isActive ? (
                                <>
                                  <CheckCircle2 className="w-4 h-4" />
                                  <span>Chatting Offline</span>
                                </>
                              ) : (
                                <>
                                  <Play className="w-4 h-4" />
                                  <span>Use Inside App</span>
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              disabled={anyBusy}
                              onClick={() => void handleDelete(model)}
                              aria-label={`Remove ${model.displayName}`}
                              className="min-h-[42px] min-w-[42px] px-3 rounded-xl bg-white dark:bg-[#232328] border border-zinc-200 dark:border-zinc-700 text-rose-500 inline-flex items-center justify-center hover:bg-rose-500/10 cursor-pointer tap-bounce disabled:opacity-50"
                            >
                              {deletingId === model.id ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                              ) : (
                                <Trash2 className="w-4 h-4" />
                              )}
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            disabled={anyBusy}
                            data-testid={`download-gguf-${model.id}`}
                            onClick={() => void handleDownloadInApp(model)}
                            className="flex-1 min-h-[42px] px-4 rounded-xl bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:opacity-90 cursor-pointer tap-bounce disabled:opacity-50"
                          >
                            {isLoadingThis ? (
                              <>
                                <Loader2 className="w-4 h-4 animate-spin" />
                                <span>Starting AI...</span>
                              </>
                            ) : (
                              <>
                                <Download className="w-4 h-4" />
                                <span>Download Inside App</span>
                              </>
                            )}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Simple Help Footer */}
              <div className="p-3.5 rounded-2xl bg-zinc-50 dark:bg-[#161619] border border-zinc-200/80 dark:border-zinc-800 text-[11px] text-zinc-500 dark:text-zinc-400 leading-relaxed space-y-1">
                <div className="font-semibold text-zinc-700 dark:text-zinc-200">
                  Best tip for smooth speed
                </div>
                <p>
                  • Use Wi-Fi for the one-time download — nothing opens in Chrome.
                  <br />• Start with the smallest model first for fastest offline replies.
                  <br />• You can switch back to Online Cloud chat anytime with one tap.
                </p>
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
