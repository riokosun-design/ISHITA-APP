import React from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import type { ReactionBurst } from '../engine/reactionParticles';

interface ReactionParticleBurstProps {
  bursts: ReactionBurst[];
}

export const ReactionParticleBurst: React.FC<ReactionParticleBurstProps> = React.memo(
  ({ bursts }) => {
    const prefersReducedMotion = useReducedMotion();

    if (bursts.length === 0) return null;

    return (
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-0 z-30 overflow-visible select-none"
      >
        <AnimatePresence>
          {bursts.map((burst) =>
            prefersReducedMotion ? (
              <motion.span
                key={burst.id}
                data-testid="reaction-particle-burst"
                data-emoji={burst.emoji}
                initial={{ opacity: 0, scale: 0.85, x: '-50%', y: -6 }}
                animate={{ opacity: [0, 0.95, 0], scale: [0.85, 1.08, 1.0], x: '-50%', y: -14 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.55, ease: 'easeOut' }}
                className="absolute left-0 top-0 text-base leading-none"
              >
                {burst.emoji}
              </motion.span>
            ) : (
              <div
                key={burst.id}
                data-testid="reaction-particle-burst"
                data-emoji={burst.emoji}
                className="absolute left-0 top-0"
              >
                {burst.particles.map((p) =>
                  p.kind === 'emoji' ? (
                    <motion.span
                      key={p.id}
                      data-testid="reaction-particle-item"
                      initial={{
                        opacity: 0,
                        x: p.startX,
                        y: -2,
                        scale: 0.45,
                        rotate: 0,
                      }}
                      animate={{
                        opacity: [0, 1, 0.92, 0],
                        x: [p.startX, p.swayX, p.endX],
                        y: [-2, Math.round(p.endY * 0.58), p.endY],
                        scale: [0.45, p.peakScale, p.peakScale * 0.88, 0.58],
                        rotate: [0, Math.round(p.rotateDeg * 0.5), p.rotateDeg],
                      }}
                      exit={{ opacity: 0 }}
                      transition={{
                        duration: p.durationMs / 1000,
                        delay: p.delayMs / 1000,
                        ease: [0.16, 1, 0.3, 1],
                        times: [0, 0.24, 0.72, 1],
                      }}
                      style={{ fontSize: `${p.sizePx}px` }}
                      className="absolute left-0 top-0 -translate-x-1/2 leading-none will-change-transform drop-shadow-xs"
                    >
                      {p.emoji}
                    </motion.span>
                  ) : (
                    <motion.span
                      key={p.id}
                      data-testid="reaction-particle-spark"
                      initial={{
                        opacity: 0,
                        x: p.startX,
                        y: -2,
                        scale: 0.3,
                        rotate: 0,
                      }}
                      animate={{
                        opacity: [0, 0.95, 0],
                        x: [p.startX, p.swayX, p.endX],
                        y: [-2, Math.round(p.endY * 0.62), p.endY],
                        scale: [0.3, p.peakScale, 0.2],
                        rotate: [0, p.rotateDeg],
                      }}
                      exit={{ opacity: 0 }}
                      transition={{
                        duration: p.durationMs / 1000,
                        delay: p.delayMs / 1000,
                        ease: [0.16, 1, 0.3, 1],
                        times: [0, 0.32, 1],
                      }}
                      style={{
                        width: `${p.sizePx}px`,
                        height: `${p.sizePx}px`,
                        backgroundColor: p.color,
                      }}
                      className="absolute left-0 top-0 -translate-x-1/2 rounded-full will-change-transform"
                    />
                  ),
                )}
              </div>
            ),
          )}
        </AnimatePresence>
      </div>
    );
  },
);
