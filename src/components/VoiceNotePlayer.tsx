import React, { useEffect, useMemo, useRef } from 'react';
import { Check, CheckCheck, Loader2, Mic, Pause, Play } from 'lucide-react';
import {
  DEFAULT_WAVEFORM_BARS,
  computeDynamicWaveformFrame,
  formatVoiceTime,
  generateWaveformProfile,
} from '../engine/waveform';

export interface VoicePlaybackTelemetry {
  /** Normalized progress in [0, 1]. */
  progress: number;
  /** Elapsed playback seconds. */
  currentTimeSec: number;
  /** Total duration seconds. */
  durationSec: number;
  /** Live FFT frequency bins (0..255) when Web Audio AnalyserNode is attached. */
  frequencyBins: Uint8Array | null;
  /** Optional seek callback when backed by an HTMLAudioElement. */
  seekTo?: (ratio: number) => void;
}

interface VoiceNotePlayerProps {
  messageId: string;
  text: string;
  durationSec?: number;
  isUser: boolean;
  isPlaying: boolean;
  isLoading: boolean;
  timestamp: string;
  status?: 'sending' | 'sent' | 'delivered' | 'seen';
  onTogglePlay: () => void;
  getPlaybackTelemetry?: () => VoicePlaybackTelemetry | null;
}

export const VoiceNotePlayer: React.FC<VoiceNotePlayerProps> = React.memo(
  ({
    messageId,
    text,
    durationSec,
    isUser,
    isPlaying,
    isLoading,
    timestamp,
    status,
    onTogglePlay,
    getPlaybackTelemetry,
  }) => {
    const estimatedTotalSec = Math.max(
      2,
      Math.round(durationSec || Math.max(3, Math.min(20, text.split(/\s+/).length * 0.45))),
    );

    const baseBars = useMemo(
      () => generateWaveformProfile(`${messageId}:${text}`, DEFAULT_WAVEFORM_BARS),
      [messageId, text],
    );

    const barRefs = useRef<Array<HTMLSpanElement | null>>([]);
    const timeLabelRef = useRef<HTMLSpanElement | null>(null);
    const trackRef = useRef<HTMLDivElement | null>(null);
    const playheadDotRef = useRef<HTMLSpanElement | null>(null);

    // Zero-re-render 60fps animation loop directly driving bar scaleY, played tint, and live timer
    useEffect(() => {
      const resetBarsToIdle = () => {
        for (let i = 0; i < baseBars.length; i++) {
          const bar = barRefs.current[i];
          if (!bar) continue;
          bar.style.transform = `scaleY(${baseBars[i].toFixed(3)})`;
          bar.dataset.played = 'false';
        }
        if (playheadDotRef.current) {
          playheadDotRef.current.style.opacity = '0';
          playheadDotRef.current.style.left = '0%';
        }
        if (timeLabelRef.current) {
          timeLabelRef.current.textContent = formatVoiceTime(estimatedTotalSec);
        }
      };

      if (!isPlaying && !isLoading) {
        resetBarsToIdle();
        return;
      }

      const prefersReducedMotion =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

      let rafId = 0;
      const startedPerf = performance.now();

      const tick = (now: number) => {
        const elapsedSec = (now - startedPerf) / 1000;
        const telemetry = getPlaybackTelemetry?.();

        const totalSec = telemetry?.durationSec && telemetry.durationSec > 0
          ? telemetry.durationSec
          : estimatedTotalSec;
        const currentSec = telemetry
          ? telemetry.currentTimeSec
          : Math.min(totalSec, elapsedSec);
        const progress = isLoading
          ? 0
          : telemetry
            ? Math.max(0, Math.min(1, telemetry.progress))
            : Math.max(0, Math.min(1, elapsedSec / Math.max(1, totalSec)));

        const heights = prefersReducedMotion
          ? baseBars
          : computeDynamicWaveformFrame({
              baseBars,
              progress,
              timeSec: elapsedSec,
              frequencyBins: telemetry?.frequencyBins ?? null,
              isLoading,
            });

        const playedThreshold = progress * baseBars.length;

        for (let i = 0; i < baseBars.length; i++) {
          const bar = barRefs.current[i];
          if (!bar) continue;
          bar.style.transform = `scaleY(${heights[i].toFixed(3)})`;
          bar.dataset.played = !isLoading && i <= playedThreshold ? 'true' : 'false';
        }

        if (playheadDotRef.current) {
          playheadDotRef.current.style.opacity = isLoading ? '0' : '1';
          playheadDotRef.current.style.left = `${(progress * 100).toFixed(2)}%`;
        }

        if (timeLabelRef.current) {
          timeLabelRef.current.textContent = isLoading
            ? '0:00'
            : `${formatVoiceTime(currentSec)} / ${formatVoiceTime(totalSec)}`;
        }

        rafId = requestAnimationFrame(tick);
      };

      rafId = requestAnimationFrame(tick);
      return () => {
        cancelAnimationFrame(rafId);
        resetBarsToIdle();
      };
    }, [isPlaying, isLoading, baseBars, estimatedTotalSec, getPlaybackTelemetry]);

    const handleSeekClick = (e: React.MouseEvent<HTMLDivElement>) => {
      e.stopPropagation();
      if (!isPlaying || isLoading) {
        onTogglePlay();
        return;
      }
      const track = trackRef.current;
      const telemetry = getPlaybackTelemetry?.();
      if (!track || !telemetry?.seekTo) return;
      const rect = track.getBoundingClientRect();
      if (rect.width <= 0) return;
      const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      telemetry.seekTo(ratio);
    };

    return (
      <div
        data-testid="voice-note-player"
        data-playing={isPlaying ? 'true' : 'false'}
        className="w-[248px] sm:w-[272px] max-w-full py-0.5 select-none"
      >
        {/* Top Row: Play/Pause Orb + Dynamic Waveform Scrubber */}
        <div className="flex items-center gap-2.5">
          <div className="relative shrink-0">
            {isPlaying && !isLoading && (
              <span
                aria-hidden="true"
                className={`voice-ring-pulse pointer-events-none absolute -inset-1 rounded-full ${
                  isUser ? 'bg-white/30' : 'bg-rose-500/30 dark:bg-rose-400/25'
                }`}
              />
            )}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onTogglePlay();
              }}
              aria-label={
                isLoading
                  ? 'Loading voice note'
                  : isPlaying
                    ? 'Pause voice note'
                    : 'Play voice note'
              }
              data-testid="voice-note-toggle"
              className={`relative w-10 h-10 rounded-full flex items-center justify-center shrink-0 active:scale-95 transition-transform cursor-pointer shadow-xs ${
                isUser
                  ? 'bg-white text-[#881337] hover:bg-rose-50'
                  : 'bg-rose-500 text-white hover:bg-rose-400'
              }`}
            >
              {isLoading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : isPlaying ? (
                <Pause className="w-4 h-4 fill-current" />
              ) : (
                <Play className="w-4 h-4 fill-current ml-0.5" />
              )}
            </button>
          </div>

          <div className="flex-1 min-w-0">
            {/* Animated Audio Waveform Track */}
            <div
              ref={trackRef}
              role="slider"
              tabIndex={0}
              aria-label="Voice note waveform"
              aria-valuemin={0}
              aria-valuemax={estimatedTotalSec}
              aria-valuenow={isPlaying ? Math.round(estimatedTotalSec / 2) : 0}
              onClick={handleSeekClick}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  e.stopPropagation();
                  onTogglePlay();
                }
              }}
              data-testid="voice-waveform"
              data-playing={isPlaying ? 'true' : 'false'}
              className="relative h-8 flex items-center justify-between gap-[2.5px] cursor-pointer px-0.5"
            >
              {baseBars.map((height, idx) => (
                <span
                  key={idx}
                  ref={(el) => {
                    barRefs.current[idx] = el;
                  }}
                  data-testid="waveform-bar"
                  data-played="false"
                  style={{
                    transform: `scaleY(${height.toFixed(3)})`,
                  }}
                  className={`block flex-1 h-7 rounded-full origin-center will-change-transform transition-colors duration-100 ${
                    isUser
                      ? 'bg-white/35 data-[played=true]:bg-white'
                      : 'bg-zinc-400/45 dark:bg-zinc-600/80 data-[played=true]:bg-rose-500 dark:data-[played=true]:bg-rose-400'
                  }`}
                />
              ))}

              {/* Active Playhead Indicator Dot */}
              <span
                ref={playheadDotRef}
                aria-hidden="true"
                style={{ opacity: 0, left: '0%' }}
                className={`pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2.5 h-2.5 rounded-full shadow-xs transition-opacity duration-150 ${
                  isUser
                    ? 'bg-white ring-2 ring-[#881337]/60'
                    : 'bg-rose-600 dark:bg-rose-400 ring-2 ring-white dark:ring-[#262629]'
                }`}
              />
            </div>

            {/* Duration + Live Status + Timestamp Row */}
            <div
              className={`mt-0.5 flex items-center justify-between gap-2 text-[10.5px] font-mono tabular-nums ${
                isUser ? 'text-rose-200/85' : 'text-zinc-500 dark:text-zinc-400'
              }`}
            >
              <span className="inline-flex items-center gap-1 min-w-0">
                <Mic
                  className={`w-3 h-3 shrink-0 ${
                    isPlaying
                      ? isUser
                        ? 'text-white'
                        : 'text-rose-500 dark:text-rose-400'
                      : 'opacity-75'
                  }`}
                />
                <span ref={timeLabelRef} data-testid="voice-note-timer">
                  {formatVoiceTime(estimatedTotalSec)}
                </span>
              </span>

              <span className="inline-flex items-center gap-1 shrink-0">
                <span>{timestamp}</span>
                {isUser && (
                  <span
                    data-testid="msg-tick"
                    data-tick-status={status}
                    aria-label={
                      status === 'seen'
                        ? 'Seen'
                        : status === 'delivered'
                          ? 'Delivered'
                          : 'Sent'
                    }
                    className="inline-flex items-center"
                  >
                    {status === 'seen' ? (
                      <CheckCheck className="w-3.5 h-3.5 text-sky-400" />
                    ) : status === 'delivered' ? (
                      <CheckCheck className="w-3.5 h-3.5 text-rose-200/75" />
                    ) : (
                      <Check className="w-3.5 h-3.5 text-rose-200/75" />
                    )}
                  </span>
                )}
              </span>
            </div>
          </div>
        </div>

        {/* Clean Transcript Preview */}
        {text ? (
          <p
            className={`mt-2 pt-1.5 border-t text-xs leading-snug line-clamp-2 ${
              isUser
                ? 'border-white/15 text-rose-50/90'
                : 'border-zinc-200/80 dark:border-zinc-700/70 text-zinc-700 dark:text-zinc-300'
            }`}
          >
            {text}
          </p>
        ) : null}
      </div>
    );
  },
);
