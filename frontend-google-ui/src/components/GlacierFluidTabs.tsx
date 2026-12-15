import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import './glacier-fluid-tabs.css';

interface GlacierFluidTabsProps {
  /** Current active value (used as trigger dependency to animate to the active button) */
  activeKey: string;
  className?: string;
  role?: string;
  'aria-label'?: string;
  children: ReactNode;
}

// Glacier Liquid (冰川液态) spring physics parameters
const STIFFNESS = 240;
const DAMPING = 28;
const STRETCH = 0.00016;
const GLOW_BOOST = 0.42;

/**
 * Wraps an existing segmented tab/button group and renders a smooth
 * Glacier Liquid sliding indicator behind whichever child button has
 * `data-fluid-active="true"` (or `aria-pressed="true"`).
 * Zero layout shift: preserves exact child button sizes, spacing, and click targets.
 */
export default function GlacierFluidTabs({
  activeKey,
  className = '',
  role,
  'aria-label': ariaLabel,
  children,
}: GlacierFluidTabsProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const pillRef = useRef<HTMLDivElement>(null);
  const glowRef = useRef<HTMLDivElement>(null);
  const sheenRef = useRef<HTMLDivElement>(null);

  const stateRef = useRef({
    initialized: false,
    x: 0,
    y: 0,
    w: 0,
    h: 0,
    vx: 0,
    vy: 0,
    vw: 0,
    vh: 0,
    tx: 0,
    ty: 0,
    tw: 0,
    th: 0,
    glowX: 0,
    glowY: 0,
    raf: 0,
    lastTime: 0,
  });

  const renderVisuals = (vx: number) => {
    const pill = pillRef.current;
    const glow = glowRef.current;
    const sheen = sheenRef.current;
    const s = stateRef.current;
    if (!pill) return;

    const speed = Math.min(Math.abs(vx), 900);
    const sx = 1 + speed * STRETCH;
    const sy = 1 - speed * (STRETCH * 0.42);

    pill.style.opacity = '1';
    pill.style.width = `${s.w.toFixed(2)}px`;
    pill.style.height = `${s.h.toFixed(2)}px`;
    pill.style.transform = `translate3d(${s.x.toFixed(2)}px, ${s.y.toFixed(2)}px, 0) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`;

    if (glow) {
      glow.style.width = `${(s.w + speed * 0.025).toFixed(2)}px`;
      glow.style.height = `${Math.max(0, s.h - 4).toFixed(2)}px`;
      glow.style.transform = `translate3d(${s.glowX.toFixed(2)}px, ${(s.glowY + 2).toFixed(2)}px, 0)`;
      glow.style.opacity = (0.36 + (speed / 900) * GLOW_BOOST).toFixed(3);
    }

    if (sheen) {
      const sheenOpacity = Math.min(speed / 520, 0.85);
      const dir = vx >= 0 ? 1 : -1;
      sheen.style.opacity = sheenOpacity.toFixed(3);
      sheen.style.transform = `translate3d(${(dir * Math.min(speed * 0.04, 24)).toFixed(1)}px, 0, 0)`;
    }
  };

  const findActiveButton = () => {
    const track = trackRef.current;
    if (!track) return null;
    return (
      track.querySelector<HTMLElement>(':scope > button[data-fluid-active="true"]') ||
      track.querySelector<HTMLElement>(':scope > button[aria-pressed="true"]')
    );
  };

  const syncToTarget = (animate: boolean) => {
    const track = trackRef.current;
    const target = findActiveButton();
    const s = stateRef.current;

    if (!track || !target) {
      if (pillRef.current) pillRef.current.style.opacity = '0';
      if (glowRef.current) glowRef.current.style.opacity = '0';
      track?.removeAttribute('data-fluid-ready');
      return;
    }

    const tx = target.offsetLeft;
    const ty = target.offsetTop;
    const tw = target.offsetWidth;
    const th = target.offsetHeight;
    if (tw <= 0 || th <= 0) return;

    track.setAttribute('data-fluid-ready', 'true');

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (!animate || !s.initialized || prefersReduced) {
      if (s.raf) {
        cancelAnimationFrame(s.raf);
        s.raf = 0;
      }
      s.initialized = true;
      s.x = s.tx = s.glowX = tx;
      s.y = s.ty = s.glowY = ty;
      s.w = s.tw = tw;
      s.h = s.th = th;
      s.vx = s.vy = s.vw = s.vh = 0;
      renderVisuals(0);
      return;
    }

    s.tx = tx;
    s.ty = ty;
    s.tw = tw;
    s.th = th;

    if (!s.raf) {
      s.lastTime = performance.now();
      const step = (now: number) => {
        const dt = Math.min((now - s.lastTime) / 1000, 0.032);
        s.lastTime = now;

        const ax = STIFFNESS * (s.tx - s.x) - DAMPING * s.vx;
        s.vx += ax * dt;
        s.x += s.vx * dt;

        const ay = STIFFNESS * (s.ty - s.y) - DAMPING * s.vy;
        s.vy += ay * dt;
        s.y += s.vy * dt;

        const aw = STIFFNESS * 1.08 * (s.tw - s.w) - DAMPING * 1.05 * s.vw;
        s.vw += aw * dt;
        s.w += s.vw * dt;

        const ah = STIFFNESS * 1.08 * (s.th - s.h) - DAMPING * 1.05 * s.vh;
        s.vh += ah * dt;
        s.h += s.vh * dt;

        const follow = Math.min(1, dt * 11);
        s.glowX += (s.x - s.glowX) * follow;
        s.glowY += (s.y - s.glowY) * follow;

        renderVisuals(s.vx);

        const settled =
          Math.abs(s.tx - s.x) < 0.15 &&
          Math.abs(s.vx) < 0.5 &&
          Math.abs(s.ty - s.y) < 0.15 &&
          Math.abs(s.vy) < 0.5 &&
          Math.abs(s.tw - s.w) < 0.15 &&
          Math.abs(s.vw) < 0.5 &&
          Math.abs(s.th - s.h) < 0.15 &&
          Math.abs(s.x - s.glowX) < 0.3;

        if (settled) {
          s.x = s.tx;
          s.y = s.ty;
          s.w = s.tw;
          s.h = s.th;
          s.glowX = s.tx;
          s.glowY = s.ty;
          s.vx = s.vy = s.vw = s.vh = 0;
          renderVisuals(0);
          s.raf = 0;
        } else {
          s.raf = requestAnimationFrame(step);
        }
      };
      s.raf = requestAnimationFrame(step);
    }
  };

  useLayoutEffect(() => {
    syncToTarget(stateRef.current.initialized);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeKey]);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;

    let firstObserve = true;
    const onGeometryChange = () => {
      const s = stateRef.current;
      if (s.raf) {
        // Keep current glide alive and just refresh target coordinates
        const target = findActiveButton();
        if (target && target.offsetWidth > 0 && target.offsetHeight > 0) {
          s.tx = target.offsetLeft;
          s.ty = target.offsetTop;
          s.tw = target.offsetWidth;
          s.th = target.offsetHeight;
        }
        return;
      }
      syncToTarget(false);
    };

    const ro = new ResizeObserver(() => {
      if (firstObserve) {
        firstObserve = false;
        return;
      }
      onGeometryChange();
    });
    ro.observe(track);
    track.querySelectorAll(':scope > button').forEach((btn) => ro.observe(btn));

    window.addEventListener('resize', onGeometryChange);

    return () => {
      ro.disconnect();
      window.removeEventListener('resize', onGeometryChange);
      if (stateRef.current.raf) {
        cancelAnimationFrame(stateRef.current.raf);
        stateRef.current.raf = 0;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div
      ref={trackRef}
      role={role}
      aria-label={ariaLabel}
      className={`glacier-fluid-track ${className}`.trim()}
    >
      <div ref={glowRef} className="glacier-fluid-glow" aria-hidden="true" />
      <div ref={pillRef} className="glacier-fluid-pill" aria-hidden="true">
        <div ref={sheenRef} className="glacier-fluid-sheen" />
      </div>
      {children}
    </div>
  );
}
