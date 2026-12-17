import { useEffect, useRef } from 'react';

type Label = 'Learning' | 'Monitoring';
const { sin, cos, PI } = Math;
const turn = 2 * PI;
const segments = 144;
const stops = [[0, 70, .94], [.09, 52, .79], [.38, 45, .47], [.72, 60, .24], [.95, 58, .62], [1, 85, .92]];

function draw(ctx: CanvasRenderingContext2D, learning: boolean, width: number, height: number, ms: number) {
  const t = ms * (learning ? .00086 : .00068);
  const radius = learning ? 94 : 30;
  ctx.clearRect(-width / 2, -height / 2, width, height);

  function glow(x: number, y: number, rx: number, ry: number, color: string) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(rx, ry);
    const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    gradient.addColorStop(0, color);
    gradient.addColorStop(1, color.slice(0, 7) + '00');
    ctx.fillStyle = gradient;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  }

  glow(-15, 0, width * .38, radius * 1.4, '#46cfff42');
  glow(15, 0, width * .38, radius * 1.42, learning ? '#a175ff40' : '#5486ff36');
  glow(0, radius * 1.14, radius * 1.36, radius * .2, '#1b57d340');

  for (const side of [-1, 1]) {
    ctx.save();
    ctx.scale(side, 1);
    const span = width * .49;
    const wave = ctx.createLinearGradient(0, 0, span, 0);
    wave.addColorStop(0, '#257fff00');
    wave.addColorStop(.39, learning && side === 1 ? '#8144ef45' : '#087de248');
    wave.addColorStop(1, '#259ffa00');
    ctx.strokeStyle = wave;
    ctx.lineWidth = .65;
    for (let j = 0; j < 10; j++) {
      ctx.beginPath();
      for (let x = 0; x < span; x += 3) {
        const s = x / span;
        const y = .24 * sin(s * 10 + t * 1.4 + side + j * .18) + .36 * cos(s * 6 - t + side) + .03 * j - .13;
        ctx.lineTo(x, y * radius);
      }
      ctx.stroke();
    }
    for (let i = 0; i < (learning ? 25 : 5); i++) {
      const phase = (i * .618 + t * .074) % 1;
      const x = radius * 1.45 + phase * (span - radius * 1.45);
      const y = radius * (.72 * sin(i * 24.44) + .09 * sin(t + i));
      ctx.fillStyle = `rgba(44,124,241,${.45 * sin(PI * phase) ** 2})`;
      ctx.beginPath();
      ctx.arc(x, y, .45 + i % 4 * .22, 0, turn);
      ctx.fill();
    }
    ctx.restore();
  }

  // Each cross-section runs from one edge to the other. Interpolate the
  // fine threads between those edges instead of resampling the entire surface.
  function section(u: number) {
    const twist = 2 * u - t + .52 * sin(3 * u + t * .64);
    const r = 1 + .15 * cos(3 * u + t) + .085 * sin(2 * u - t * 1.27);
    const z = .48 * sin(2 * u + t);
    const x = r * cos(u);
    const y = r * sin(u) * .78 + z * .56;
    const dx = .37 * cos(twist) * cos(u);
    const dy = .37 * cos(twist) * sin(u) * .78 + .43 * sin(twist) * .56;
    return { x, y, dx, dy, z, u };
  }

  ctx.save();
  ctx.scale(radius * (learning ? 1.5 : 1.83), radius * .89);
  ctx.rotate(.13 * sin(t));
  const ring = Array.from({ length: segments }, (_, i) => section(turn * i / segments));
  for (const p of [...ring].sort((a, b) => a.z - b.z)) {
    const { u, x, y, dx, dy, z } = p;
    const hue = (learning ? 238 : 199) + (learning ? 44 : 14) * cos(u - .5 * t) + 10 * sin(u * 2 + t);
    const shine = (.5 + .5 * cos(3 * u - 1.7 * t)) ** 6;
    const gradient = ctx.createLinearGradient(x - dx, y - dy, x + dx, y + dy);
    for (const [f, light, alpha] of stops) {
      gradient.addColorStop(f, `hsla(${hue + f * 14},96%,${light + shine * 14 + z * 9}%,${alpha})`);
    }
    const next = section(u + 1.12 * turn / segments);
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.moveTo(x - dx, y - dy);
    ctx.lineTo(next.x - next.dx, next.y - next.dy);
    ctx.lineTo(next.x + next.dx, next.y + next.dy);
    ctx.lineTo(x + dx, y + dy);
    ctx.fill();
  }
  for (let j = 0; j <= 54; j++) {
    const v = j / 27 - 1;
    ctx.beginPath();
    for (const p of ring) ctx.lineTo(p.x + v * p.dx, p.y + v * p.dy);
    ctx.closePath();
    ctx.strokeStyle = Math.abs(v) === 1 ? '#ffffffc9' : j % 4 === 0 ? '#ffffff36' : '#246aff13';
    ctx.lineWidth = (Math.abs(v) === 1 ? 1 : .4) / radius;
    ctx.stroke();
  }
  for (let j = 0; j < 3; j++) {
    const u = t * 1.3 + j * turn / 3;
    const v = j % 2 ? 1 : -1;
    const head = section(u);
    let p = head;
    for (let i = 1; i <= 15; i++) {
      const next = section(u - i * .03);
      ctx.strokeStyle = `rgba(255,255,255,${1 - i * .063})`;
      ctx.lineWidth = 1.45 / radius;
      ctx.beginPath();
      ctx.moveTo(p.x + v * p.dx, p.y + v * p.dy);
      ctx.lineTo(next.x + v * next.dx, next.y + v * next.dy);
      ctx.stroke();
      p = next;
    }
    glow(head.x + v * head.dx, head.y + v * head.dy, .17, .21, '#ffffffeb');
  }
  ctx.restore();
  glow(0, 0, learning ? 116 : 72, learning ? 48 : 19, '#f8fcffff');
  glow(0, 0, learning ? 93 : 63, learning ? 32 : 16, '#f5fbffea');
}

export default function GlacierRibbon({ label, pulse = 0 }: { label: Label; pulse?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const learning = label === 'Learning';
  const width = learning ? 600 : 204;
  const height = learning ? 294 : 86;

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    ctx.setTransform(2, 0, 0, 2, width, height);
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let visible = false;
    let frame = 0;
    let previous = -Infinity;
    function tick(time: number) {
      if (time - previous >= 30) {
        draw(ctx!, learning, width, height, time);
        previous = time;
      }
      if (!motion.matches) frame = requestAnimationFrame(tick);
    }
    function sync() {
      cancelAnimationFrame(frame);
      previous = -Infinity;
      if (visible && !document.hidden) frame = requestAnimationFrame(tick);
    }
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      sync();
    });
    observer.observe(canvas);
    document.addEventListener('visibilitychange', sync);
    motion.addEventListener('change', sync);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      document.removeEventListener('visibilitychange', sync);
      motion.removeEventListener('change', sync);
    };
  }, [learning, width, height]);

  return (
    <div className="glacier-ribbon" aria-hidden="true">
      <canvas ref={ref} width={width * 2} height={height * 2} />
      <span key={pulse} className={pulse ? 'ribbon-learned' : undefined}>
        {label}
        {pulse > 0 && <strong className="ribbon-increment">+1</strong>}
      </span>
    </div>
  );
}
