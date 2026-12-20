import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Smartphone,
  Sparkles,
  WifiOff,
  X,
} from 'lucide-react';
import {
  detectOfflineTierForDevice,
  type GgufModelSpec,
} from '../engine/offlineLocalAi';
import type { MonetizationStateSnapshot } from '../engine/monetizationClient';

interface OfflineAiModalProps {
  open: boolean;
  onClose: () => void;
  userId: string;
  isSuperAdmin: boolean;
  monetizationState?: MonetizationStateSnapshot | null;
  onOpenOfflinePlans: () => void;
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

function formatSize(sizeMb: number): string {
  if (sizeMb >= 1000) return `${(sizeMb / 1024).toFixed(1)} GB`;
  return `${sizeMb} MB`;
}

export const OfflineAiModal: React.FC<OfflineAiModalProps> = ({
  open,
  onClose,
}) => {
  const [selectedRam, setSelectedRam] = useState<number>(() => detectDefaultRamGb());
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [startedIds, setStartedIds] = useState<Record<string, boolean>>({});

  const freeStorageForRam = selectedRam >= 12 ? 12 : selectedRam >= 8 ? 8 : selectedRam >= 6 ? 6 : selectedRam >= 4 ? 4 : 2;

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

  const visibleModels = useMemo(() => {
    const rec = deviceResult.recommendedModels;
    const min = deviceResult.minimumModels.filter((m) => !rec.some((r) => r.id === m.id));
    return [...rec, ...min];
  }, [deviceResult]);

  const handleCopyLink = async (model: GgufModelSpec) => {
    try {
      await navigator.clipboard.writeText(model.downloadUrl);
      setCopiedId(model.id);
      window.setTimeout(() => setCopiedId((cur) => (cur === model.id ? null : cur)), 2000);
    } catch {
      // ignore clipboard errors on restricted webviews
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
            transition={{ duration: 0.18 }}
            type="button"
            aria-label="Close Offline Chat"
            onClick={onClose}
            className="fixed inset-0 bg-black/60 backdrop-blur-xs"
          />

          <motion.div
            initial={{ opacity: 0, y: 36, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 28, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            className="relative z-10 w-full sm:max-w-lg max-h-[90dvh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#1e1e22] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 overflow-hidden pb-[env(safe-area-inset-bottom,0px)]"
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
                  Download once on Wi-Fi, chat without internet — ₹0 right now
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close Offline Chat"
                className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
              {/* 100% Free Banner */}
              <div className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 flex items-start gap-2.5">
                <Sparkles className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                <div className="text-xs leading-relaxed">
                  <div className="font-semibold text-emerald-700 dark:text-emerald-300">
                    100% Free — No Payment Needed
                  </div>
                  <p className="text-emerald-800/80 dark:text-emerald-200/80 mt-0.5">
                    Pick your phone RAM below and tap <strong>Download</strong> to get the real file directly from Hugging Face.
                  </p>
                </div>
              </div>

              {/* Simple Phone Selector */}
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
                        className={`py-2 px-1 rounded-xl text-center transition-all cursor-pointer border ${
                          active
                            ? 'bg-rose-600 border-rose-600 text-white shadow-sm'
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

              {/* Real Downloadable Models List */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-display font-semibold">
                    Best options for your phone
                  </h3>
                  <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    Direct safe links
                  </span>
                </div>

                {visibleModels.map((model, idx) => {
                  const isRecommended = idx === 0;
                  const copied = copiedId === model.id;
                  const started = Boolean(startedIds[model.id]);
                  return (
                    <div
                      key={model.id}
                      data-testid={`gguf-model-${model.id}`}
                      className={`p-4 rounded-2xl border transition-colors ${
                        isRecommended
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
                            {model.uiBadge && (
                              <span className="text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                                · {model.uiBadge}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1 leading-relaxed">
                            {model.notes}
                          </p>
                        </div>
                        <span className="shrink-0 text-xs font-mono font-semibold text-zinc-700 dark:text-zinc-200 bg-white dark:bg-[#232328] px-2.5 py-1 rounded-lg border border-zinc-200/80 dark:border-zinc-700/80">
                          {formatSize(model.sizeMb)}
                        </span>
                      </div>

                      <div className="mt-3 flex items-center gap-2">
                        <a
                          href={model.downloadUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          download={model.filename}
                          data-testid={`download-gguf-${model.id}`}
                          onClick={() =>
                            setStartedIds((prev) => ({ ...prev, [model.id]: true }))
                          }
                          className="flex-1 min-h-[42px] px-4 rounded-xl bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:opacity-90 active:scale-[0.98] transition-all"
                        >
                          <Download className="w-4 h-4" />
                          <span>{started ? 'Download Again' : 'Download Free'}</span>
                          <ExternalLink className="w-3 h-3 opacity-70" />
                        </a>
                        <button
                          type="button"
                          onClick={() => void handleCopyLink(model)}
                          aria-label={`Copy download link for ${model.displayName}`}
                          className="min-h-[42px] px-3 rounded-xl bg-white dark:bg-[#232328] border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-200 inline-flex items-center gap-1.5 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                        >
                          {copied ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-500" />
                              <span className="text-emerald-600 dark:text-emerald-400">Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              <span>Copy</span>
                            </>
                          )}
                        </button>
                      </div>

                      {started && (
                        <div className="mt-2 flex items-center gap-1.5 text-[11px] text-emerald-600 dark:text-emerald-400">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          <span>Download link opened in your browser / download manager.</span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Simple Help Footer */}
              <div className="p-3.5 rounded-2xl bg-zinc-50 dark:bg-[#161619] border border-zinc-200/80 dark:border-zinc-800 text-[11px] text-zinc-500 dark:text-zinc-400 leading-relaxed space-y-1">
                <div className="font-semibold text-zinc-700 dark:text-zinc-200">
                  Tip for downloading
                </div>
                <p>
                  • Use Wi-Fi for bigger files so your mobile data stays safe.
                  <br />• All links open official public files from <strong>huggingface.co</strong> — completely free and safe.
                  <br />• Want zero setup? Keep chatting normally online anytime with Ishita for free!
                </p>
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
