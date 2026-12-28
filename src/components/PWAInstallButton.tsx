import React, { useState } from 'react';
import { Bell, Download, CheckCircle2, Smartphone } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePushAndPwa';

interface PWAInstallButtonProps {
  compact?: boolean;
  className?: string;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  compact = false,
  className = '',
}) => {
  const { canInstall, isInstalled, promptInstall } = usePWAInstall();
  const [hintOpen, setHintOpen] = useState(false);

  if (isInstalled) {
    if (compact) return null;
    return (
      <div
        data-testid="pwa-installed-badge"
        className={`inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs font-medium text-emerald-700 dark:text-emerald-300 ${className}`}
      >
        <CheckCircle2 className="w-4 h-4 shrink-0" />
        <span>Installed as App</span>
      </div>
    );
  }

  const handleInstall = async () => {
    const res = await promptInstall();
    if (res === 'unavailable') {
      setHintOpen((prev) => !prev);
    }
  };

  if (compact) {
    if (!canInstall) return null;
    return (
      <button
        type="button"
        onClick={() => void handleInstall()}
        data-testid="pwa-install-btn"
        className={`w-full min-h-[42px] px-3 py-2 rounded-xl flex items-center justify-between text-sm font-medium text-rose-600 dark:text-rose-400 bg-rose-500/8 hover:bg-rose-500/15 border border-rose-500/20 transition-colors cursor-pointer ${className}`}
      >
        <span className="flex items-center gap-2.5">
          <Download className="w-4 h-4 shrink-0" />
          <span>Install App</span>
        </span>
        <span className="text-[11px] font-semibold">PWA</span>
      </button>
    );
  }

  return (
    <div className={`space-y-2 ${className}`}>
      <button
        type="button"
        onClick={() => void handleInstall()}
        data-testid="pwa-install-btn"
        className="w-full min-h-[56px] px-4 py-3 rounded-2xl bg-white dark:bg-[#242427] border border-zinc-200/80 dark:border-zinc-800 flex items-center justify-between hover:bg-zinc-100/80 dark:hover:bg-zinc-800/80 transition-colors cursor-pointer"
      >
        <span className="flex items-center gap-3.5">
          <Smartphone className="w-4 h-4 text-rose-500 shrink-0" />
          <span className="text-left">
            <span className="block text-sm font-medium">Install Rimi AI on Home Screen</span>
            <span className="block text-xs text-zinc-500 dark:text-zinc-400">
              {canInstall
                ? 'One tap install for instant full-screen app & push alerts'
                : 'Add to Home Screen via browser menu for WhatsApp-like alerts'}
            </span>
          </span>
        </span>
        <span className="px-3 py-1.5 rounded-xl bg-rose-600 text-white text-xs font-semibold shrink-0 inline-flex items-center gap-1.5">
          <Download className="w-3.5 h-3.5" />
          <span>{canInstall ? 'Install' : 'How'}</span>
        </span>
      </button>

      {hintOpen && !canInstall && (
        <div className="px-4 py-3 rounded-xl bg-zinc-100 dark:bg-[#1e1e22] border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-600 dark:text-zinc-300 flex items-start gap-2.5">
          <Bell className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
          <span>
            Tap your browser&apos;s menu (⋮ on Chrome Android or Share → Add to Home Screen on iOS)
            to install Rimi AI on your device.
          </span>
        </div>
      )}
    </div>
  );
};
