import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import type { CompanionPhoto } from '../data/catalog';

interface PhotoViewerModalProps {
  open: boolean;
  photos: CompanionPhoto[];
  initialIndex: number;
  onClose: () => void;
}

const MIN_ZOOM = 0.6;
const MAX_ZOOM = 4;

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

/**
 * Clean gesture-native fullscreen photo viewer.
 * Supports natural 2-finger pinch-to-zoom, double-tap/double-click zoom,
 * mouse-wheel/trackpad zoom, and 1-finger drag pan — zero cluttered zoom buttons/sliders.
 */
export const PhotoViewerModal: React.FC<PhotoViewerModalProps> = ({
  open,
  photos,
  initialIndex,
  onClose,
}) => {
  const [index, setIndex] = useState(initialIndex);
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [isInteracting, setIsInteracting] = useState(false);

  const dragStartRef = useRef<{ x: number; y: number; origX: number; origY: number } | null>(null);
  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStartRef = useRef<{ dist: number; scale: number } | null>(null);
  const lastTapRef = useRef<number>(0);

  const currentPhoto = photos[index] || photos[0] || null;

  const resetTransform = useCallback(() => {
    setScale(1);
    setOffset({ x: 0, y: 0 });
  }, []);

  useEffect(() => {
    if (open) {
      setIndex(clamp(initialIndex, 0, Math.max(0, photos.length - 1)));
      resetTransform();
    }
  }, [open, initialIndex, photos.length, resetTransform]);

  const applyZoom = useCallback((updater: number | ((prev: number) => number)) => {
    setScale((prevScale) => {
      const raw = typeof updater === 'function' ? updater(prevScale) : updater;
      const nextScale = Number(clamp(raw, MIN_ZOOM, MAX_ZOOM).toFixed(2));
      if (nextScale <= 1) {
        setOffset({ x: 0, y: 0 });
      } else {
        setOffset((prev) => {
          const bound = (nextScale - 1) * 280;
          return {
            x: clamp(prev.x, -bound, bound),
            y: clamp(prev.y, -bound, bound),
          };
        });
      }
      return nextScale;
    });
  }, []);

  const goPrev = useCallback(() => {
    if (photos.length <= 1) return;
    setIndex((i) => (i - 1 + photos.length) % photos.length);
    resetTransform();
  }, [photos.length, resetTransform]);

  const goNext = useCallback(() => {
    if (photos.length <= 1) return;
    setIndex((i) => (i + 1) % photos.length);
    resetTransform();
  }, [photos.length, resetTransform]);

  // Keyboard shortcuts: Escape, Left/Right, +/-/0
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        goPrev();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        goNext();
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        applyZoom((prev) => prev + 0.4);
      } else if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        applyZoom((prev) => prev - 0.4);
      } else if (e.key === '0') {
        e.preventDefault();
        resetTransform();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose, goPrev, goNext, applyZoom, resetTransform]);

  // Mouse wheel & trackpad pinch zoom
  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.22 : -0.22;
    applyZoom((prev) => prev + delta);
  };

  // Native 2-finger touch pinch-to-zoom + 1-finger pan + double-tap toggle
  const handlePointerDown = (e: React.PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (activePointersRef.current.size === 2) {
      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      pinchStartRef.current = { dist: Math.max(1, dist), scale };
      dragStartRef.current = null;
      setIsInteracting(true);
      return;
    }

    // Double-tap / double-click to quickly toggle zoom
    const now = Date.now();
    if (now - lastTapRef.current < 280) {
      lastTapRef.current = 0;
      if (scale > 1.15) {
        resetTransform();
      } else {
        applyZoom(2.2);
      }
      return;
    }
    lastTapRef.current = now;

    if (scale > 1) {
      setIsInteracting(true);
      dragStartRef.current = {
        x: e.clientX,
        y: e.clientY,
        origX: offset.x,
        origY: offset.y,
      };
    }
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!activePointersRef.current.has(e.pointerId)) return;
    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (activePointersRef.current.size === 2 && pinchStartRef.current) {
      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const ratio = dist / pinchStartRef.current.dist;
      applyZoom(pinchStartRef.current.scale * ratio);
      return;
    }

    if (dragStartRef.current && scale > 1) {
      const dx = e.clientX - dragStartRef.current.x;
      const dy = e.clientY - dragStartRef.current.y;
      const bound = (scale - 1) * 320;
      setOffset({
        x: clamp(dragStartRef.current.origX + dx, -bound, bound),
        y: clamp(dragStartRef.current.origY + dy, -bound, bound),
      });
    }
  };

  const handlePointerUpOrCancel = (e: React.PointerEvent) => {
    activePointersRef.current.delete(e.pointerId);
    if (activePointersRef.current.size < 2) {
      pinchStartRef.current = null;
    }
    if (activePointersRef.current.size === 0) {
      dragStartRef.current = null;
      setIsInteracting(false);
      // Elastic snap back to 100% if pinched below 100%
      if (scale < 0.98) {
        resetTransform();
      }
    }
  };

  return (
    <AnimatePresence>
      {open && currentPhoto && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label={`Photo viewer: ${currentPhoto.title}`}
          data-testid="photo-viewer-modal"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-[70] flex flex-col bg-black/95 text-white select-none"
        >
          {/* Minimal Top Bar */}
          <div className="relative z-20 shrink-0 px-3 sm:px-5 py-3 flex items-center justify-between bg-gradient-to-b from-black/80 to-transparent">
            <div className="min-w-0 pr-3">
              <div className="text-sm sm:text-base font-display font-semibold truncate">
                {currentPhoto.title}
              </div>
              <div className="text-xs text-zinc-300 flex items-center gap-2 truncate">
                <span className="truncate">{currentPhoto.subtitle}</span>
                {photos.length > 1 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums shrink-0">
                      {index + 1} / {photos.length}
                    </span>
                  </>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close photo viewer"
              className="min-h-[44px] min-w-[44px] rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white transition-colors cursor-pointer shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Pure Gesture Pinch-to-Zoom & Pan Stage */}
          <div
            onWheel={handleWheel}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUpOrCancel}
            onPointerCancel={handlePointerUpOrCancel}
            style={{ touchAction: 'none' }}
            className={`relative flex-1 min-h-0 flex items-center justify-center overflow-hidden ${
              scale > 1 ? (isInteracting ? 'cursor-grabbing' : 'cursor-grab') : 'cursor-zoom-in'
            }`}
          >
            {photos.length > 1 && (
              <>
                <button
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={goPrev}
                  aria-label="Previous photo"
                  className="absolute left-2 sm:left-5 z-20 min-h-[44px] min-w-[44px] rounded-full bg-black/50 hover:bg-black/80 border border-white/15 flex items-center justify-center text-white transition-colors cursor-pointer"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={goNext}
                  aria-label="Next photo"
                  className="absolute right-2 sm:right-5 z-20 min-h-[44px] min-w-[44px] rounded-full bg-black/50 hover:bg-black/80 border border-white/15 flex items-center justify-center text-white transition-colors cursor-pointer"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              </>
            )}

            <img
              key={currentPhoto.id}
              data-testid="photo-viewer-img"
              data-zoom={Math.round(scale * 100)}
              src={currentPhoto.url}
              alt={currentPhoto.title}
              referrerPolicy="no-referrer"
              draggable={false}
              style={{
                transform: `translate3d(${offset.x}px, ${offset.y}px, 0) scale(${scale})`,
                transition: isInteracting ? 'none' : 'transform 180ms cubic-bezier(0.16, 1, 0.3, 1)',
              }}
              className="max-w-[92vw] max-h-[76vh] rounded-2xl object-contain shadow-2xl will-change-transform select-none"
            />
          </div>

          {/* Clean Thumbnail Strip Only (No separate zoom buttons/slider) */}
          {photos.length > 1 && (
            <div className="relative z-20 shrink-0 px-4 pb-5 pt-2 bg-gradient-to-t from-black/85 to-transparent">
              <div className="flex items-center justify-center gap-2 overflow-x-auto">
                {photos.map((photo, idx) => {
                  const active = idx === index;
                  return (
                    <button
                      key={photo.id}
                      type="button"
                      onClick={() => {
                        setIndex(idx);
                        resetTransform();
                      }}
                      aria-label={`View ${photo.title}`}
                      className={`relative w-12 h-12 rounded-xl overflow-hidden shrink-0 transition-all cursor-pointer ${
                        active
                          ? 'ring-2 ring-rose-500 scale-105 opacity-100'
                          : 'opacity-55 hover:opacity-90'
                      }`}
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
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
};
