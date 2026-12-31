/**
 * Keeps the root chat layout sized strictly to the visible viewport above the
 * soft keyboard on mobile web/PWA and on OEM Android ROMs where window.innerHeight
 * fails to shrink during IME presentation.
 *
 * When Capacitor MainActivity.java already pads contentView by `ime.bottom`,
 * `window.innerHeight` equals `visualViewport.height`, so this helper returns `null`
 * (CSS `100%`) and avoids any double-shrinking or gap.
 */

export interface ViewportMetricsInput {
  innerHeight: number;
  visualViewportHeight: number;
  visualViewportOffsetTop?: number;
  keyboardDeltaThresholdPx?: number;
}

export interface ViewportLayoutDecision {
  /** Exact visible height in px when keyboard shrinks visualViewport, or null to use CSS `100%`. */
  heightPx: number | null;
  /** True when the browser shifted the visual viewport downward (header risk) and should reset scroll. */
  shouldResetScroll: boolean;
}

export function computeViewportLayout(input: ViewportMetricsInput): ViewportLayoutDecision {
  const innerH = Number.isFinite(input.innerHeight) ? input.innerHeight : 0;
  const visualH = Number.isFinite(input.visualViewportHeight) ? input.visualViewportHeight : innerH;
  const offsetTop = Number.isFinite(input.visualViewportOffsetTop)
    ? Number(input.visualViewportOffsetTop)
    : 0;
  const threshold = input.keyboardDeltaThresholdPx ?? 60;

  if (innerH <= 0 || visualH <= 0) {
    return { heightPx: null, shouldResetScroll: false };
  }

  const delta = innerH - visualH;
  if (delta > threshold) {
    return {
      heightPx: Math.max(240, Math.round(visualH)),
      shouldResetScroll: offsetTop > 1,
    };
  }

  return {
    heightPx: null,
    shouldResetScroll: offsetTop > 1,
  };
}

export function installViewportHeightSync(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {};
  }

  const root = document.documentElement;
  const vv = window.visualViewport;
  let rafId = 0;

  const apply = () => {
    rafId = 0;
    const decision = computeViewportLayout({
      innerHeight: window.innerHeight,
      visualViewportHeight: vv?.height ?? window.innerHeight,
      visualViewportOffsetTop: vv?.offsetTop ?? 0,
    });

    if (decision.heightPx !== null) {
      root.style.setProperty('--app-height', `${decision.heightPx}px`);
    } else {
      root.style.setProperty('--app-height', '100%');
    }

    if (decision.shouldResetScroll) {
      window.scrollTo(0, 0);
    }
  };

  const scheduleApply = () => {
    if (rafId) return;
    rafId = window.requestAnimationFrame(apply);
  };

  apply();
  window.addEventListener('resize', scheduleApply, { passive: true });
  window.addEventListener('orientationchange', scheduleApply, { passive: true });
  vv?.addEventListener('resize', scheduleApply, { passive: true });
  vv?.addEventListener('scroll', scheduleApply, { passive: true });

  return () => {
    if (rafId) window.cancelAnimationFrame(rafId);
    window.removeEventListener('resize', scheduleApply);
    window.removeEventListener('orientationchange', scheduleApply);
    vv?.removeEventListener('resize', scheduleApply);
    vv?.removeEventListener('scroll', scheduleApply);
    root.style.removeProperty('--app-height');
  };
}
