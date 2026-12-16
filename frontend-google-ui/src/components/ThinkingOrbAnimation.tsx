import { useEffect, useRef } from 'react';

type ThinkingOrbAnimationProps = {
  className?: string;
  width?: number;
  height?: number;
  label?: string;
};

type RibbonLayer = {
  baseRadius: number;
  ringThickness: number;
  speed: number;
  phase: number;
  a2: number;
  a3: number;
  a4: number;
  innerPhaseShift: number;
  angleOffset: number;
  colors: [string, string, string];
  fillAlpha: number;
  strokeAlpha: number;
  blur: number;
};

const RIBBON_LAYERS: RibbonLayer[] = [
  {
    baseRadius: 0.34,
    ringThickness: 0.13,
    speed: 0.72,
    phase: 0.2,
    a2: 0.13,
    a3: 0.085,
    a4: 0.035,
    innerPhaseShift: 0.55,
    angleOffset: 0.0,
    colors: ['#3b82f6', '#8b5cf6', '#d946ef'],
    fillAlpha: 0.32,
    strokeAlpha: 0.58,
    blur: 14,
  },
  {
    baseRadius: 0.32,
    ringThickness: 0.11,
    speed: -0.58,
    phase: 2.1,
    a2: 0.11,
    a3: 0.095,
    a4: 0.04,
    innerPhaseShift: -0.62,
    angleOffset: 1.05,
    colors: ['#38bdf8', '#818cf8', '#c084fc'],
    fillAlpha: 0.36,
    strokeAlpha: 0.78,
    blur: 10,
  },
  {
    baseRadius: 0.30,
    ringThickness: 0.085,
    speed: 0.94,
    phase: 4.0,
    a2: 0.10,
    a3: 0.08,
    a4: 0.045,
    innerPhaseShift: 0.48,
    angleOffset: 2.25,
    colors: ['#67e8f9', '#a5b4fc', '#f0abfc'],
    fillAlpha: 0.28,
    strokeAlpha: 0.92,
    blur: 6,
  },
];

function computeLoopPoints(
  cx: number,
  cy: number,
  minDim: number,
  t: number,
  layer: RibbonLayer,
  radiusScale: number,
  phaseOffset: number,
  segments: number,
): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  const baseR = minDim * layer.baseRadius * radiusScale;
  const spin = t * layer.speed * 0.45 + layer.angleOffset;
  const p = t * layer.speed + layer.phase + phaseOffset;

  for (let i = 0; i < segments; i++) {
    const theta = (i / segments) * Math.PI * 2;
    const wave =
      1 +
      layer.a2 * Math.sin(2 * theta + p * 1.15) +
      layer.a3 * Math.cos(3 * theta - p * 0.85) +
      layer.a4 * Math.sin(4 * theta + p * 1.45);
    const r = baseR * wave;
    // Slight perspective ellipticity for fluid 3D ribbon feel
    const rx = r * (1.14 + 0.04 * Math.sin(p * 0.7));
    const ry = r * (0.94 + 0.04 * Math.cos(p * 0.6));
    const angle = theta + spin;
    pts.push([cx + Math.cos(angle) * rx, cy + Math.sin(angle) * ry]);
  }
  return pts;
}

function traceClosedSpline(ctx: CanvasRenderingContext2D, pts: Array<[number, number]>, reverse = false) {
  const n = pts.length;
  if (n < 3) return;
  const get = (idx: number) => pts[((reverse ? n - 1 - idx : idx) % n + n) % n];
  const p0 = get(n - 1);
  const p1 = get(0);
  ctx.moveTo((p0[0] + p1[0]) * 0.5, (p0[1] + p1[1]) * 0.5);
  for (let i = 0; i < n; i++) {
    const curr = get(i);
    const next = get(i + 1);
    const midX = (curr[0] + next[0]) * 0.5;
    const midY = (curr[1] + next[1]) * 0.5;
    ctx.quadraticCurveTo(curr[0], curr[1], midX, midY);
  }
  ctx.closePath();
}

export default function ThinkingOrbAnimation({
  className = '',
  width = 148,
  height = 88,
  label = 'Thinking',
}: ThinkingOrbAnimationProps) {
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

    const drawFrame = (now: number) => {
      const t = (now - startTime) / 1000;
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, width, height);

      const cx = width * 0.5;
      const cy = height * 0.5;
      const minDim = Math.min(width, height);

      // Soft central ambient aurora glow
      const ambient = ctx.createRadialGradient(cx, cy, minDim * 0.04, cx, cy, minDim * 0.62);
      ambient.addColorStop(0, 'rgba(139, 92, 246, 0.24)');
      ambient.addColorStop(0.55, 'rgba(56, 189, 248, 0.10)');
      ambient.addColorStop(1, 'rgba(11, 15, 29, 0)');
      ctx.fillStyle = ambient;
      ctx.fillRect(0, 0, width, height);

      ctx.globalCompositeOperation = 'lighter';

      for (const layer of RIBBON_LAYERS) {
        const outerPts = computeLoopPoints(cx, cy, minDim, t, layer, 1.0, 0, 56);
        const innerPts = computeLoopPoints(
          cx,
          cy,
          minDim,
          t,
          layer,
          1 - layer.ringThickness / layer.baseRadius,
          layer.innerPhaseShift,
          56,
        );

        const gradAngle = t * layer.speed * 0.5 + layer.angleOffset;
        const gx = Math.cos(gradAngle) * minDim * 0.45;
        const gy = Math.sin(gradAngle) * minDim * 0.45;
        const grad = ctx.createLinearGradient(cx - gx, cy - gy, cx + gx, cy + gy);
        grad.addColorStop(0, layer.colors[0]);
        grad.addColorStop(0.5, layer.colors[1]);
        grad.addColorStop(1, layer.colors[2]);

        // Translucent silky ribbon fill between outer and inner morphing curves
        ctx.save();
        ctx.beginPath();
        traceClosedSpline(ctx, outerPts, false);
        traceClosedSpline(ctx, innerPts, true);
        ctx.globalAlpha = layer.fillAlpha;
        ctx.fillStyle = grad;
        ctx.shadowColor = layer.colors[1];
        ctx.shadowBlur = layer.blur;
        ctx.fill('evenodd');
        ctx.restore();

        // Crisp luminous specular edge along the outer contour
        ctx.save();
        ctx.beginPath();
        traceClosedSpline(ctx, outerPts, false);
        ctx.globalAlpha = layer.strokeAlpha;
        ctx.strokeStyle = grad;
        ctx.lineWidth = 1.4;
        ctx.shadowColor = layer.colors[0];
        ctx.shadowBlur = layer.blur * 0.85;
        ctx.stroke();
        ctx.restore();

        // Subtle inner rim highlight
        ctx.save();
        ctx.beginPath();
        traceClosedSpline(ctx, innerPts, false);
        ctx.globalAlpha = layer.strokeAlpha * 0.45;
        ctx.strokeStyle = grad;
        ctx.lineWidth = 0.9;
        ctx.stroke();
        ctx.restore();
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
  }, [width, height]);

  return (
    <div
      className={`relative flex shrink-0 flex-col items-center justify-center overflow-hidden rounded-xl border border-indigo-400/25 bg-[radial-gradient(circle_at_50%_42%,#171d36_0%,#0c1020_72%,#080b16_100%)] shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_6px_18px_-8px_rgba(37,99,235,0.45)] ${className}`}
      style={{ width, height }}
      aria-label={label}
    >
      <canvas
        ref={canvasRef}
        style={{ width, height }}
        className="block"
      />
    </div>
  );
}
