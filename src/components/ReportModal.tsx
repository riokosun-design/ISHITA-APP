import React, { useState } from 'react';
import { ShieldCheck, X } from 'lucide-react';
import type { ChatMessage } from '../types';

interface ReportModalProps {
  open: boolean;
  targetMessage: ChatMessage | null;
  onClose: () => void;
  onSubmitReport: (params: {
    messageId: string;
    messageText: string;
    reason: 'inappropriate' | 'harassment' | 'unsafe' | 'other';
    details: string;
  }) => Promise<void>;
}

export const ReportModal: React.FC<ReportModalProps> = ({
  open,
  targetMessage,
  onClose,
  onSubmitReport,
}) => {
  const [reason, setReason] = useState<'inappropriate' | 'harassment' | 'unsafe' | 'other'>(
    'inappropriate',
  );
  const [details, setDetails] = useState('');
  const [submitted, setSubmitted] = useState(false);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSubmitReport({
      messageId: targetMessage?.id || 'general_safety_feedback',
      messageText: targetMessage?.text || 'General safety control review',
      reason,
      details: details.trim(),
    });
    setSubmitted(true);
    setTimeout(() => {
      setSubmitted(false);
      setDetails('');
      onClose();
    }, 1100);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Safety and Report Controls"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <button
        type="button"
        aria-label="Close safety modal backdrop"
        onClick={onClose}
        className="fixed inset-0 bg-black/60 backdrop-blur-xs"
      />
      <div className="relative z-10 w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#212121] border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-display font-semibold">
            {targetMessage ? 'Report Message' : 'Safety & Guardrails'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close report dialog"
            className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-3.5 rounded-2xl bg-zinc-50 dark:bg-[#171717] border border-zinc-200/80 dark:border-zinc-800 flex items-start gap-3">
          <ShieldCheck className="w-5 h-5 text-emerald-500 shrink-0 mt-0.5" />
          <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
            Strict non-negotiable guardrails are always active on every conversation, blocking minor safety violations, self-harm encouragement, and illegal violence across all modes.
          </p>
        </div>

        {targetMessage && (
          <div className="p-3 rounded-xl bg-zinc-100 dark:bg-[#2a2a2a] text-xs text-zinc-700 dark:text-zinc-300">
            “{targetMessage.text}”
          </div>
        )}

        {submitted ? (
          <p className="text-sm font-medium text-emerald-600 dark:text-emerald-400 py-4 text-center">
            Report logged. Thank you for helping keep ISHITA safe.
          </p>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3.5">
            <div>
              <label
                htmlFor="report-reason"
                className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1.5"
              >
                Reason
              </label>
              <select
                id="report-reason"
                value={reason}
                onChange={(e) =>
                  setReason(e.target.value as 'inappropriate' | 'harassment' | 'unsafe' | 'other')
                }
                className="w-full h-10 px-3 rounded-xl bg-zinc-50 dark:bg-[#171717] border border-zinc-200 dark:border-zinc-700 text-sm text-zinc-900 dark:text-zinc-100"
              >
                <option value="inappropriate">Inappropriate or unwanted content</option>
                <option value="harassment">Harassment or disrespect</option>
                <option value="unsafe">Safety / self-harm / violence concern</option>
                <option value="other">Other feedback</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="report-details"
                className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1.5"
              >
                Optional notes
              </label>
              <textarea
                id="report-details"
                rows={3}
                value={details}
                onChange={(e) => setDetails(e.target.value)}
                maxLength={350}
                placeholder="Tell us what went wrong..."
                className="w-full p-3 rounded-xl bg-zinc-50 dark:bg-[#171717] border border-zinc-200 dark:border-zinc-700 text-sm text-zinc-900 dark:text-zinc-100 resize-none focus:outline-none focus:border-zinc-400"
              />
            </div>

            <button
              type="submit"
              className="w-full min-h-[44px] rounded-xl bg-rose-600 text-white text-sm font-semibold hover:bg-rose-500 transition-colors cursor-pointer"
            >
              Submit Report
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
