import React, { useRef, useState } from 'react';
import { Download, Trash2, Upload, X } from 'lucide-react';
import {
  buildMemoryExportBundle,
  parseAndValidateMemoryImport,
} from '../engine/adminLogic';
import type { MemoryItem } from '../types';

interface MemoriesModalProps {
  open: boolean;
  onClose: () => void;
  memories: MemoryItem[];
  personaName: string;
  onAddMemory: (summary: string, type: 'fact' | 'emotion') => Promise<void>;
  onDeleteMemory: (id: string) => Promise<void>;
  onImportMemories: (items: Array<Omit<MemoryItem, 'id' | 'uid'>>) => Promise<void>;
}

export const MemoriesModal: React.FC<MemoriesModalProps> = ({
  open,
  onClose,
  memories,
  personaName,
  onAddMemory,
  onDeleteMemory,
  onImportMemories,
}) => {
  const [filter, setFilter] = useState<'all' | 'fact' | 'gift' | 'emotion'>('all');
  const [draft, setDraft] = useState('');
  const [transferMsg, setTransferMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [importing, setImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  if (!open) return null;

  const filtered =
    filter === 'all' ? memories : memories.filter((m) => m.type === filter);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = draft.trim();
    if (!cleaned) return;
    await onAddMemory(cleaned, 'fact');
    setDraft('');
  };

  const handleExport = () => {
    const bundle = buildMemoryExportBundle(memories, personaName);
    const json = JSON.stringify(bundle, null, 2);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const dateStamp = new Date().toISOString().slice(0, 10);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ishita-memories-${dateStamp}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setTransferMsg({
      kind: 'ok',
      text: `Exported ${bundle.count} ${bundle.count === 1 ? 'memory' : 'memories'} to JSON.`,
    });
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setImporting(true);
    setTransferMsg(null);
    try {
      const rawText = await file.text();
      const parsed = parseAndValidateMemoryImport(rawText, memories);
      if (!parsed.ok) {
        setTransferMsg({ kind: 'err', text: parsed.error });
        return;
      }
      if (parsed.items.length > 0) {
        await onImportMemories(parsed.items);
      }
      const skipNote =
        parsed.skippedDuplicates > 0 ? ` (${parsed.skippedDuplicates} duplicates skipped)` : '';
      setTransferMsg({
        kind: 'ok',
        text:
          parsed.items.length > 0
            ? `Imported ${parsed.items.length} ${parsed.items.length === 1 ? 'memory' : 'memories'}${skipNote}.`
            : `All ${parsed.skippedDuplicates} memories were already saved.`,
      });
    } catch {
      setTransferMsg({ kind: 'err', text: 'Could not read the selected JSON file.' });
    } finally {
      setImporting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Core Memories Vault"
      data-testid="memories-modal"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <button
        type="button"
        aria-label="Close memories backdrop"
        onClick={onClose}
        className="fixed inset-0 bg-black/60 backdrop-blur-xs"
      />
      <div className="relative z-10 w-full sm:max-w-lg max-h-[85vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#212121] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 overflow-hidden">
        <div className="sm:hidden w-10 h-1 rounded-full bg-zinc-300 dark:bg-zinc-700 mx-auto mt-3" />

        <div className="px-5 py-4 flex items-center justify-between border-b border-zinc-200/80 dark:border-zinc-800">
          <div>
            <h2 className="text-lg font-display font-semibold">Memories Vault</h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              Things {personaName} remembers — backup or restore anytime
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close memories vault"
            className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Interactive Filter Tabs + Export / Import Backup Actions */}
        <div className="px-5 pt-3.5 pb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-zinc-100 dark:bg-[#171717]">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'fact', label: 'Facts' },
                { id: 'gift', label: 'Gifts' },
                { id: 'emotion', label: 'Moments' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setFilter(t.id)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  filter === t.id
                    ? 'bg-white dark:bg-[#2a2a2a] text-zinc-900 dark:text-zinc-100 shadow-xs'
                    : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              data-testid="memories-import-input"
              onChange={(e) => void handleImportFile(e)}
              className="hidden"
            />
            <button
              type="button"
              data-testid="memories-export-btn"
              onClick={handleExport}
              className="h-8 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-[#1a1a1a] hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs font-medium text-zinc-700 dark:text-zinc-200 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-rose-500" />
              <span>Export</span>
            </button>
            <button
              type="button"
              disabled={importing}
              data-testid="memories-import-btn"
              onClick={() => fileInputRef.current?.click()}
              className="h-8 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-[#1a1a1a] hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs font-medium text-zinc-700 dark:text-zinc-200 inline-flex items-center gap-1.5 disabled:opacity-50 transition-colors cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5 text-emerald-500" />
              <span>{importing ? 'Importing...' : 'Import'}</span>
            </button>
          </div>
        </div>

        {transferMsg && (
          <div
            role="status"
            data-testid="memories-transfer-status"
            className={`mx-5 mt-1 px-3 py-2 rounded-xl text-xs font-medium border ${
              transferMsg.kind === 'ok'
                ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-700 dark:text-emerald-300'
                : 'bg-rose-500/10 border-rose-500/25 text-rose-700 dark:text-rose-300'
            }`}
          >
            {transferMsg.text}
          </div>
        )}

        <div className="flex-1 overflow-y-auto px-5 py-3 space-y-2.5">
          {filtered.length === 0 ? (
            <p className="text-sm text-zinc-500 dark:text-zinc-400 py-8 text-center">
              No saved memories in this category yet.
            </p>
          ) : (
            filtered.map((mem) => (
              <div
                key={mem.id}
                className="flex items-start justify-between gap-3 p-3.5 rounded-2xl bg-zinc-50 dark:bg-[#1a1a1a] border border-zinc-200/70 dark:border-zinc-800"
              >
                <div className="min-w-0">
                  <div className="text-[11px] text-zinc-500 dark:text-zinc-400 capitalize">
                    {mem.type} · Importance {mem.importanceScore}/10
                  </div>
                  <p className="text-sm text-zinc-900 dark:text-zinc-100 mt-1 leading-relaxed">
                    {mem.summary}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void onDeleteMemory(mem.id)}
                  aria-label={`Delete memory: ${mem.summary.slice(0, 30)}`}
                  className="min-h-[36px] min-w-[36px] rounded-lg flex items-center justify-center text-zinc-400 hover:text-rose-500 hover:bg-zinc-200/60 dark:hover:bg-zinc-800 shrink-0 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))
          )}
        </div>

        {/* Add Core Memory manually */}
        <form
          onSubmit={handleAdd}
          className="px-5 py-3.5 border-t border-zinc-200/80 dark:border-zinc-800 flex items-center gap-2"
        >
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            maxLength={220}
            placeholder={`Tell ${personaName} something to always remember...`}
            aria-label="Add core memory"
            className="flex-1 h-10 px-3.5 rounded-xl bg-zinc-100 dark:bg-[#171717] border border-zinc-200 dark:border-zinc-700 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-zinc-400"
          />
          <button
            type="submit"
            disabled={!draft.trim()}
            className="h-10 px-4 rounded-xl bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 text-xs font-semibold disabled:opacity-40 cursor-pointer whitespace-nowrap"
          >
            Save
          </button>
        </form>
      </div>
    </div>
  );
};
