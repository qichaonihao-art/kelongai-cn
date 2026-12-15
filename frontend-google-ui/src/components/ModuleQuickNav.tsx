import { useEffect, useLayoutEffect, useRef } from 'react';
import {
  BarChart3,
  BookOpenText,
  Brain,
  CalendarRange,
  Download,
  Image,
  Mic2,
  Video,
  Wand2,
} from 'lucide-react';
import { cn } from '@/src/lib/utils';
import './module-quick-nav.css';

export type ModuleId =
  | 'voice'
  | 'creative'
  | 'image'
  | 'douyin'
  | 'collection'
  | 'learning'
  | 'feeding'
  | 'timeline'
  | 'video-library';

const MODULES: { id: ModuleId; label: string; icon: typeof Mic2; gradient: string }[] = [
  { id: 'voice', label: '声音克隆', icon: Mic2, gradient: 'from-indigo-500 to-violet-600' },
  { id: 'creative', label: '创意创作', icon: Wand2, gradient: 'from-emerald-500 to-teal-600' },
  { id: 'image', label: '图片生成', icon: Image, gradient: 'from-amber-500 to-orange-600' },
  { id: 'douyin', label: '视频解析', icon: Download, gradient: 'from-sky-500 to-blue-600' },
  { id: 'collection', label: '动态统计', icon: BarChart3, gradient: 'from-blue-600 to-indigo-700' },
  { id: 'learning', label: '模型学习', icon: Brain, gradient: 'from-fuchsia-500 to-purple-600' },
  { id: 'feeding', label: '创意文库', icon: BookOpenText, gradient: 'from-orange-500 to-rose-500' },
  { id: 'timeline', label: '团队轨迹', icon: CalendarRange, gradient: 'from-teal-500 to-emerald-600' },
  { id: 'video-library', label: '视频素材库', icon: Video, gradient: 'from-sky-500 to-cyan-600' },
];

// Cross-page continuity memory so the Glacier Liquid pill glides seamlessly across module unmounts/mounts
let lastNavSnapshot: { id: ModuleId; x: number; w: number; scrollLeft: number; ts: number } | null = null;

const STIFFNESS = 240;
const DAMPING = 28;
const STRETCH = 0.00016;
const GLOW_BOOST = 0.44;

interface ModuleQuickNavProps {
  current: ModuleId;
  onNavigate: (page: ModuleId) => void;
  className?: string;
}

export default function ModuleQuickNav({ current, onNavigate, className }: ModuleQuickNavProps) {
  const navRef = useRef<HTMLElement>(null);
  const pillRef = useRef<HTMLDivElement>(null);
  const glowRef = useRef<HTMLDivElement>(null);
  const sheenRef = useRef<HTMLDivElement>(null);

  const stateRef = useRef({
    x: 0,
    y: 0,
    w: 0,
    h: 0,
    vx: 0,
    vw: 0,
    tx: 0,
    ty: 0,
    tw: 0,
    th: 0,
    glowX: 0,
    raf: 0,
    lastTime: 0,
  });

  const renderPill = (vx: number) => {
    const pill = pillRef.current;
    const glow = glowRef.current;
    const sheen = sheenRef.current;
    const s = stateRef.current;
    if (!pill) return;

    const speed = Math.min(Math.abs(vx), 900);
    const sx = 1 + speed * STRETCH;
    const sy = 1 - speed * (STRETCH * 0.42);

    pill.style.opacity = '1';
    pill.style.top = '0px';
    pill.style.width = `${s.w.toFixed(2)}px`;
    pill.style.height = `${s.h.toFixed(2)}px`;
    pill.style.transform = `translate3d(${s.x.toFixed(2)}px, ${s.y.toFixed(2)}px, 0) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`;

    if (glow) {
      glow.style.top = '0px';
      glow.style.width = `${(s.w + speed * 0.025).toFixed(2)}px`;
      glow.style.height = `${Math.max(0, s.h - 2).toFixed(2)}px`;
      glow.style.transform = `translate3d(${s.glowX.toFixed(2)}px, ${(s.y + 1).toFixed(2)}px, 0)`;
      glow.style.opacity = (0.34 + (speed / 900) * GLOW_BOOST).toFixed(3);
    }

    if (sheen) {
      const sheenOpacity = Math.min(speed / 520, 0.85);
      const dir = vx >= 0 ? 1 : -1;
      sheen.style.opacity = sheenOpacity.toFixed(3);
      sheen.style.transform = `translate3d(${(dir * Math.min(speed * 0.04, 24)).toFixed(1)}px, 0, 0)`;
    }
  };

  const stopAnim = () => {
    if (stateRef.current.raf) {
      cancelAnimationFrame(stateRef.current.raf);
      stateRef.current.raf = 0;
    }
  };

  const startGlide = (fromX: number, fromW: number, toX: number, toY: number, toW: number, toH: number) => {
    const s = stateRef.current;
    stopAnim();
    s.x = s.glowX = fromX;
    s.y = s.ty = toY;
    s.w = fromW;
    s.h = s.th = toH;
    s.tx = toX;
    s.tw = toW;
    s.vx = 0;
    s.vw = 0;
    renderPill(0);

    s.lastTime = performance.now();
    const step = (now: number) => {
      const dt = Math.min((now - s.lastTime) / 1000, 0.032);
      s.lastTime = now;

      const ax = STIFFNESS * (s.tx - s.x) - DAMPING * s.vx;
      s.vx += ax * dt;
      s.x += s.vx * dt;

      const aw = STIFFNESS * 1.08 * (s.tw - s.w) - DAMPING * 1.05 * s.vw;
      s.vw += aw * dt;
      s.w += s.vw * dt;

      s.glowX += (s.x - s.glowX) * Math.min(1, dt * 11);
      renderPill(s.vx);

      const settled =
        Math.abs(s.tx - s.x) < 0.15 &&
        Math.abs(s.vx) < 0.5 &&
        Math.abs(s.tw - s.w) < 0.15 &&
        Math.abs(s.vw) < 0.5 &&
        Math.abs(s.x - s.glowX) < 0.3;

      if (settled) {
        s.x = s.tx;
        s.w = s.tw;
        s.glowX = s.tx;
        s.vx = 0;
        s.vw = 0;
        renderPill(0);
        s.raf = 0;
        lastNavSnapshot = null;
      } else {
        s.raf = requestAnimationFrame(step);
      }
    };
    s.raf = requestAnimationFrame(step);
  };

  useLayoutEffect(() => {
    const nav = navRef.current;
    if (!nav) return;

    const activeBtn = nav.querySelector<HTMLElement>(':scope > button[aria-current="page"]');
    if (!activeBtn) return;

    const targetX = activeBtn.offsetLeft;
    const targetY = activeBtn.offsetTop;
    const targetW = activeBtn.offsetWidth;
    const targetH = activeBtn.offsetHeight;
    if (targetW <= 0 || targetH <= 0) return;

    nav.setAttribute('data-fluid-ready', 'true');

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const snap = lastNavSnapshot;
    const isFreshCrossNav =
      snap !== null &&
      snap.id !== current &&
      Date.now() - snap.ts < 2000 &&
      !prefersReduced;

    if (isFreshCrossNav && snap) {
      nav.scrollLeft = snap.scrollLeft;
      startGlide(snap.x, snap.w, targetX, targetY, targetW, targetH);
    } else {
      stopAnim();
      const s = stateRef.current;
      s.x = s.tx = s.glowX = targetX;
      s.y = s.ty = targetY;
      s.w = s.tw = targetW;
      s.h = s.th = targetH;
      s.vx = s.vw = 0;
      renderPill(0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current]);

  useEffect(() => {
    const nav = navRef.current;
    if (!nav) return;

    let firstObserve = true;
    const resnap = () => {
      const activeBtn = nav.querySelector<HTMLElement>(':scope > button[aria-current="page"]');
      if (!activeBtn || activeBtn.offsetWidth <= 0) return;
      const s = stateRef.current;
      const nx = activeBtn.offsetLeft;
      const ny = activeBtn.offsetTop;
      const nw = activeBtn.offsetWidth;
      const nh = activeBtn.offsetHeight;

      // Never cancel an active cross-page glide; just update its target coordinates
      if (s.raf) {
        s.tx = nx;
        s.ty = s.y = ny;
        s.tw = nw;
        s.th = s.h = nh;
        lastNavSnapshot = { id: current, x: nx, w: nw, scrollLeft: nav.scrollLeft, ts: Date.now() };
        return;
      }

      s.x = s.tx = s.glowX = nx;
      s.y = s.ty = ny;
      s.w = s.tw = nw;
      s.h = s.th = nh;
      s.vx = s.vw = 0;
      renderPill(0);
      lastNavSnapshot = { id: current, x: s.x, w: s.w, scrollLeft: nav.scrollLeft, ts: Date.now() };
    };

    const ro = new ResizeObserver(() => {
      if (firstObserve) {
        firstObserve = false;
        return;
      }
      resnap();
    });
    ro.observe(nav);
    window.addEventListener('resize', resnap);

    return () => {
      ro.disconnect();
      window.removeEventListener('resize', resnap);
      stopAnim();
    };
  }, [current]);

  const handleSelect = (id: ModuleId) => {
    const nav = navRef.current;
    if (nav) {
      const currentBtn = nav.querySelector<HTMLElement>(':scope > button[aria-current="page"]');
      if (currentBtn) {
        lastNavSnapshot = {
          id: current,
          x: currentBtn.offsetLeft,
          w: currentBtn.offsetWidth,
          scrollLeft: nav.scrollLeft,
          ts: Date.now(),
        };
      }
    }
    onNavigate(id);
  };

  return (
    <nav
      ref={navRef}
      aria-label="模块快捷切换"
      className={cn(
        'glacier-quick-nav inline-flex h-9 max-w-full min-w-0 items-center gap-0.5 overflow-x-auto rounded-full border border-slate-200/90 bg-slate-100/85 p-1 shadow-[inset_0_1px_1px_rgba(15,23,42,0.03)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
        className,
      )}
    >
      <div ref={glowRef} className="glacier-quick-nav-glow" aria-hidden="true" />
      <div ref={pillRef} className="glacier-quick-nav-pill" aria-hidden="true">
        <div ref={sheenRef} className="glacier-quick-nav-sheen" />
      </div>
      {MODULES.map((m) => {
        const Icon = m.icon;
        const isActive = m.id === current;
        return (
          <button
            key={m.id}
            type="button"
            onClick={() => {
              if (!isActive) handleSelect(m.id);
            }}
            aria-current={isActive ? 'page' : undefined}
            aria-label={m.label}
            title={m.label}
            className={cn(
              'group inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full px-2 text-xs transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1565be]/40',
              isActive
                ? 'cursor-default bg-white pr-2.5 font-semibold text-slate-950 shadow-[0_1px_2px_rgba(15,23,42,0.08),0_0_0_1px_rgba(15,23,42,0.04)]'
                : 'cursor-pointer font-medium text-slate-600 hover:bg-white/75 hover:text-slate-950 lg:pr-2.5',
            )}
          >
            <span
              className={cn(
                'flex size-5 shrink-0 items-center justify-center rounded-full transition-colors duration-200',
                isActive
                  ? `bg-gradient-to-br text-white shadow-2xs ${m.gradient}`
                  : 'text-slate-400 group-hover:text-slate-700',
              )}
            >
              <Icon className="size-3" strokeWidth={2.1} />
            </span>
            <span
              className={cn(
                'whitespace-nowrap leading-none',
                isActive ? 'inline text-slate-950' : 'hidden lg:inline',
              )}
            >
              {m.label}
            </span>
          </button>
        );
      })}
    </nav>
  );
}
