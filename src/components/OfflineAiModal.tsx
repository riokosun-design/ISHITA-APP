import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  CheckCircle2,
  Download,
  Loader2,
  Play,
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

export const OfflineAiModal: React.FC<OfflineAiModalProps> = ({
  open,
  onClose,
  onOfflineReady,
}) => {
  const [selectedRam, setSelectedRam] = useState<number>(() => detectDefaultRamGb());
  const [engine, setEngine] = useState<OfflineEngineSnapshot>(() => getOfflineEngineSnapshot());
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    const unsub = subscribeOfflineEngine(setEngine);
    return unsub;
  }, []);

  useEffect(() => {
    if (open) {
      void refreshCachedOfflineModels();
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
    const ok = await downloadOfflineModelInApp(model);
    if (ok) {
      const loaded = await loadOfflineModelIntoMemory(model);
      if (loaded && onOfflineReady) {
        onOfflineReady(model);
      }
    }
  };

  const handleUseInApp = async (model: GgufModelSpec) => {
    const ok = await loadOfflineModelIntoMemory(model);
    if (ok) {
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
                      100% Free · Runs Inside Ishita
                    </div>
                    <p className="text-emerald-800/80 dark:text-emerald-200/80 mt-0.5">
                      Saves safely inside this app (not Chrome downloads). Once done, chat with Ishita right here even with Wi-Fi &amp; mobile data OFF.
                    </p>
                  </div>
                </div>
              )}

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
                                · Saved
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
                          {formatSizeMb(model.sizeMb)}
                        </span>
                      </div>

                      {/* Real Byte-by-Byte In-App Download Progress */}
                      {isDownloadingThis && engine.downloading && (
                        <div className="mt-3 space-y-1.5">
                          <div className="h-2.5 w-full rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-rose-600 progress-shimmer transition-all duration-200"
                              style={{ width: `${Math.max(4, engine.downloading.percent)}%` }}
                            />
                          </div>
                          <div className="flex items-center justify-between text-[11px] text-zinc-600 dark:text-zinc-300 font-mono tabular-nums">
                            <span>
                              Saving inside app · {formatBytes(engine.downloading.loaded)} /{' '}
                              {formatBytes(engine.downloading.total)}
                            </span>
                            <span className="font-semibold text-rose-600 dark:text-rose-400">
                              {engine.downloading.percent}%
                            </span>
                          </div>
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
