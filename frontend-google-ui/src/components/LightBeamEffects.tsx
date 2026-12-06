import React, { useEffect, useState } from 'react';
import { motion, useScroll, useSpring, useTransform } from 'motion/react';

export interface BorderBeamProps {
  /** Primary bright color of the light beam */
  colorFrom?: string;
  /** Secondary trailing color of the light beam */
  colorTo?: string;
  /** Border thickness in px (default 1.5) */
  borderWidth?: number;
  /** Full rotation duration in seconds (default 3.6) */
  duration?: number;
  /** 'hover' stays paused until parent .group is hovered; 'always' runs while mounted */
  trigger?: 'hover' | 'always';
  /** Controls visibility when trigger='always' */
  active?: boolean;
  /** Extra classes */
  className?: string;
}

/**
 * Lightweight 60fps GPU-composited border light beam.
 * Uses CSS mask-composite + transform rotation (zero layout thrash, Safari/Chrome safe).
 * Parent element MUST have `relative` and a border-radius (e.g. `rounded-2xl`).
 * For `trigger="hover"`, parent MUST also have the `group` class.
 */
export const BorderBeam: React.FC<BorderBeamProps> = ({
  colorFrom = '#6366f1',
  colorTo = '#38bdf8',
  borderWidth = 1.5,
  duration = 3.6,
  trigger = 'hover',
  active = true,
  className = '',
}) => {
  if (trigger === 'always' && !active) {
    return null;
  }

  const gradient = `conic-gradient(from 0deg, transparent 0deg, transparent 250deg, ${colorTo} 305deg, ${colorFrom} 342deg, transparent 360deg)`;

  return (
    <span
      aria-hidden="true"
      className={`light-border-beam-mask ${trigger === 'hover' ? 'light-border-beam-hover' : ''} ${className}`}
      style={
        {
          '--beam-border-width': `${borderWidth}px`,
          '--beam-duration': `${duration}s`,
        } as React.CSSProperties
      }
    >
      <span
        className="light-border-beam-spinner"
        style={{ background: gradient }}
      />
    </span>
  );
};

export interface EnergyBeamBarProps {
  active: boolean;
  colorFrom?: string;
  colorTo?: string;
  className?: string;
}

/**
 * Slim horizontal flowing light beam bar for active AI processing cards.
 * Renders nothing when inactive (zero idle DOM/GPU cost).
 */
export const EnergyBeamBar: React.FC<EnergyBeamBarProps> = ({
  active,
  colorFrom = '#f59e0b',
  colorTo = '#ea580c',
  className = '',
}) => {
  if (!active) return null;

  return (
    <div
      aria-hidden="true"
      className={`ai-energy-beam-track h-[2.5px] w-full bg-slate-200/60 overflow-hidden ${className}`}
    >
      <div
        className="ai-energy-beam-pulse"
        style={{
          background: `linear-gradient(90deg, transparent 0%, ${colorFrom} 45%, ${colorTo} 75%, transparent 100%)`,
          boxShadow: `0 0 10px ${colorFrom}88`,
        }}
      />
    </div>
  );
};

export interface TracingBeamSpineProps {
  /** Ref to the scrollable timeline container */
  containerRef: React.RefObject<HTMLElement | null>;
  /** Beam head / tail accent color */
  color?: string;
  /** Soft upper trail color */
  trailColor?: string;
  /** Positioning className (aligned to the static spine line) */
  className?: string;
}

/**
 * Scroll-linked vertical Tracing Beam for timeline spines.
 * Uses framer-motion useScroll + useSpring on GPU scaleY/y transforms.
 */
export const TracingBeamSpine: React.FC<TracingBeamSpineProps> = ({
  containerRef,
  color = '#EA580C',
  trailColor = '#FDBA74',
  className = '',
}) => {
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReducedMotion(mq.matches);
    const handler = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener?.('change', handler);
    return () => mq.removeEventListener?.('change', handler);
  }, []);

  const { scrollYProgress } = useScroll({
    target: containerRef,
    offset: ['start 28%', 'end 78%'],
  });

  const smoothProgress = useSpring(scrollYProgress, {
    stiffness: 180,
    damping: 28,
    mass: 0.35,
  });

  const headTop = useTransform(smoothProgress, (v) => `${Math.max(0, Math.min(100, v * 100))}%`);
  const headOpacity = useTransform(smoothProgress, [0, 0.03, 0.98, 1], [0.25, 1, 1, 0.85]);

  if (reducedMotion) return null;

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none absolute top-0 bottom-0 w-[2px] ${className}`}
    >
      {/* Flowing vertical light trail */}
      <motion.div
        className="h-full w-full origin-top rounded-full"
        style={{
          scaleY: smoothProgress,
          background: `linear-gradient(180deg, transparent 0%, ${trailColor} 22%, ${color} 100%)`,
          boxShadow: `0 0 8px ${color}40`,
        }}
      />
      {/* Crisp glowing beam head */}
      <motion.div
        className="absolute left-1/2 -translate-x-1/2 -translate-y-1/2 w-2.5 h-2.5 rounded-full"
        style={{
          top: headTop,
          opacity: headOpacity,
          backgroundColor: color,
          boxShadow: `0 0 0 3px ${color}24, 0 0 12px 2px ${color}66`,
        }}
      />
    </div>
  );
};
