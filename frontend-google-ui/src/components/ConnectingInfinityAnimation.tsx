import { useEffect, useRef } from 'react';

type ConnectingInfinityAnimationProps = {
  className?: string;
  width?: number;
  height?: number;
  active?: boolean;
  label?: string;
};

type ConnectingStatusCardProps = {
  title: string;
  subtitle?: string;
  active?: boolean;
  className?: string;
};

type InfinityLayer = {
  scaleX: number;
  scaleY: number;
  thickness: number;
  phaseOffset: number;
  speed: number;
  wobble: number;
  colorStart: string;
  colorMid: string;
  colorEnd: string;
  alpha: number;
  blur: number;
};

const INFINITY_LAYERS: InfinityLayer[] = [
  {
    scaleX: 0.41,
    scaleY: 0.44,
    thickness: 8.5,
    phaseOffset: 0.0,
    speed: 1.0,
    wobble: 0.035,
    colorStart: '#fb7185',
    colorMid: '#e879f9',
    colorEnd: '#a855f7',
    alpha: 0.34,
    blur: 14,
  },
  {
    scaleX: 0.40,
    scaleY: 0.42,
    thickness: 5.2,
    phaseOffset: 1.4,
    speed: 1.15,
    wobble: 0.025,
    colorStart: '#f43f5e',
    colorMid: '#d946ef',
    colorEnd: '#8b5cf6',
    alpha: 0.62,
    blur: 9,
  },
  {
    scaleX: 0.395,
    scaleY: 0.41,
    thickness: 2.2,
    phaseOffset: 2.7,
    speed: 1.35,
    wobble: 0.015,
    colorStart: '#ffe4e6',
    colorMid: '#f5d0fe',
    colorEnd: '#ddd6fe',
    alpha: 0.88,
    blur: 5,
  },
];

function lemniscatePoint(
  u: number,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  wobble: number,
  t: number,
  phase: number,
): [number, number] {
  const sinU = Math.sin(u);
  const cosU = Math.cos(u);
  const denom = 1 + sinU * sinU;
  const breath = 1 + wobble * Math.sin(3 * u + t * 1.6 + phase);
  const x = cx + ((rx * cosU) / denom) * breath;
  const y = cy + ((ry * sinU * cosU * 1.95) / denom) * breath;
  return [x, y];
}

export default function ConnectingInfinityAnimation({
  className = '',
  width = 104,
  height = 52,
  active = true,
  label = 'Connecting',
}: ConnectingInfinityAnimationProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    let rafId = 0;
    const startTime = performance.now();
    const speedFactor = active ? 1.0 : 0.48;

    const drawFrame = (now: number) => {
      const t = ((now - startTime) / 1000) * speedFactor;
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, width, height);

      const cx = width * 0.5;
      const cy = height * 0.5;

      // Soft warm rose-violet ambient glow behind the infinity ribbon
      const glowLeft = ctx.createRadialGradient(cx - width * 0.18, cy, 1, cx - width * 0.18, cy, width * 0.34);
      glowLeft.addColorStop(0, active ? 'rgba(244, 63, 94, 0.28)' : 'rgba(244, 63, 94, 0.18)');
      glowLeft.addColorStop(1, 'rgba(10, 12, 24, 0)');
      ctx.fillStyle = glowLeft;
      ctx.fillRect(0, 0, width, height);

      const glowRight = ctx.createRadialGradient(cx + width * 0.18, cy, 1, cx + width * 0.18, cy, width * 0.34);
      glowRight.addColorStop(0, active ? 'rgba(168, 85, 247, 0.30)' : 'rgba(168, 85, 247, 0.18)');
      glowRight.addColorStop(1, 'rgba(10, 12, 24, 0)');
      ctx.fillStyle = glowRight;
      ctx.fillRect(0, 0, width, height);

      ctx.globalCompositeOperation = 'lighter';

      const steps = 96;

      // 1. Multi-layered silky neon infinity ribbon
      for (const layer of INFINITY_LAYERS) {
        const rx = width * layer.scaleX;
        const ry = height * layer.scaleY;

        const grad = ctx.createLinearGradient(cx - rx, cy - ry * 0.4, cx + rx, cy + ry * 0.4);
        grad.addColorStop(0, layer.colorStart);
        grad.addColorStop(0.5, layer.colorMid);
        grad.addColorStop(1, layer.colorEnd);

        ctx.save();
        ctx.beginPath();
        for (let i = 0; i <= steps; i++) {
          const u = (i / steps) * Math.PI * 2;
          const [x, y] = lemniscatePoint(u, cx, cy, rx, ry, layer.wobble, t * layer.speed, layer.phaseOffset);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.strokeStyle = grad;
        ctx.lineWidth = layer.thickness * (height / 54);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.globalAlpha = active ? layer.alpha : layer.alpha * 0.78;
        ctx.shadowColor = layer.colorMid;
        ctx.shadowBlur = layer.blur;
        ctx.stroke();
        ctx.restore();
      }

      // 2. Two luminous energy comets chasing each other around the ∞ loop
      const rxCore = width * 0.40;
      const ryCore = height * 0.42;
      const cometTailSteps = 22;
      for (const offset of [0, Math.PI]) {
        const headU = t * 2.15 + offset;
        for (let s = 0; s < cometTailSteps; s++) {
          const frac = 1 - s / cometTailSteps;
          const u1 = headU - s * 0.055;
          const u2 = headU - (s + 1) * 0.055;
          const [x1, y1] = lemniscatePoint(u1, cx, cy, rxCore, ryCore, 0.015, t * 1.2, 2.7);
          const [x2, y2] = lemniscatePoint(u2, cx, cy, rxCore, ryCore, 0.015, t * 1.2, 2.7);
          ctx.save();
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.strokeStyle = offset === 0 ? '#ffe4e6' : '#f3e8ff';
          ctx.lineWidth = (1.1 + frac * 2.6) * (height / 54);
          ctx.lineCap = 'round';
          ctx.globalAlpha = frac * frac * (active ? 0.92 : 0.6);
          ctx.shadowColor = offset === 0 ? '#fb7185' : '#c084fc';
          ctx.shadowBlur = 10 * frac;
          ctx.stroke();
          ctx.restore();
        }
      }

      ctx.restore();

      if (!reducedMotion) {
        rafId = window.requestAnimationFrame(drawFrame);
      }
    };

    rafId = window.requestAnimationFrame(drawFrame);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [width, height, active]);

  return (
    <canvas
      ref={canvasRef}
      style={{ width, height }}
      className={`block shrink-0 ${className}`}
      aria-label={label}
    />
  );
}

export function ConnectingStatusCard({
  title,
  subtitle,
  active = true,
  className = '',
}: ConnectingStatusCardProps) {
  return (
    <div
      role="status"
      className={`relative inline-flex items-center gap-3 overflow-hidden rounded-2xl border border-fuchsia-400/25 bg-[radial-gradient(ellipse_at_24%_50%,#21102e_0%,#111226_58%,#090b16_100%)] px-3.5 py-2 shadow-[inset_0_1px_0_rgba(255,255,255,0.10),0_10px_28px_-12px_rgba(192,38,211,0.52)] ${className}`}
    >
      <ConnectingInfinityAnimation width={92} height={46} active={active} label={title} />
      <div className="min-w-0 pr-1">
        <div className="flex items-center gap-1.5">
          <span className="relative flex size-2 shrink-0">
            {active && (
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-fuchsia-400 opacity-75 motion-reduce:animate-none" />
            )}
            <span className={`relative inline-flex size-2 rounded-full ${active ? 'bg-fuchsia-400 shadow-[0_0_8px_#e879f9]' : 'bg-rose-300/75'}`} />
          </span>
          <span className="whitespace-nowrap text-xs font-semibold tracking-wide text-slate-50">
            {title}
          </span>
        </div>
        {subtitle && (
          <p className="mt-0.5 whitespace-nowrap font-mono text-[10px] tracking-wider text-fuchsia-200/70">
            {subtitle}
          </p>
        )}
      </div>
    </div>
  );
}
