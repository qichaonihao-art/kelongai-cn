import { useEffect, useLayoutEffect, useRef } from 'react';
import { Video, FileText, Scissors, AudioLines, FileAudio } from 'lucide-react';
import './glacier-fluid-tabs.css';
import './module-top-bar.css';

export type CreativeSubMode = 'video' | 'clip' | 'copy' | 'voice-transfer' | 'copy-transfer';

// Cross-subpage continuity memory for fluid glide between creative sub-tools
let lastSubSnapshot: { id: CreativeSubMode; x: number; w: number; scrollLeft: number; ts: number } | null = null;

const STIFFNESS = 240;
const DAMPING = 28;
const STRETCH = 0.00014;
const GLOW_BOOST = 0.34;

interface CreativeSubNavProps {
  current: CreativeSubMode;
  onSwitchVideo: () => void;
  onSwitchClip: () => void;
  onSwitchCopy: () => void;
  onSwitchVoiceTransfer?: () => void;
  onSwitchCopyTransfer?: () => void;
}

export default function CreativeSubNav({
  current,
  onSwitchVideo,
  onSwitchClip,
  onSwitchCopy,
  onSwitchVoiceTransfer,
  onSwitchCopyTransfer,
}: CreativeSubNavProps) {
  const trackRef = useRef<HTMLDivElement>(null);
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
    pill.style.width = `${s.w.toFixed(2)}px`;
    pill.style.height = `${s.h.toFixed(2)}px`;
    pill.style.transform = `translate3d(${s.x.toFixed(2)}px, ${s.y.toFixed(2)}px, 0) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`;

    if (glow) {
      glow.style.width = `${(s.w + speed * 0.02).toFixed(2)}px`;
      glow.style.height = `${Math.max(0, s.h - 2).toFixed(2)}px`;
      glow.style.transform = `translate3d(${s.glowX.toFixed(2)}px, ${(s.y + 1).toFixed(2)}px, 0)`;
      glow.style.opacity = (0.3 + (speed / 900) * GLOW_BOOST).toFixed(3);
    }

    if (sheen) {
      const sheenOpacity = Math.min(speed / 560, 0.75);
      const dir = vx >= 0 ? 1 : -1;
      sheen.style.opacity = sheenOpacity.toFixed(3);
      sheen.style.transform = `translate3d(${(dir * Math.min(speed * 0.04, 20)).toFixed(1)}px, 0, 0)`;
    }
  };

  const stopAnim = () => {
    if (stateRef.current.raf) {
      cancelAnimationFrame(stateRef.current.raf);
      stateRef.current.raf = 0;
    }
  };

  useLayoutEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    const activeBtn = track.querySelector<HTMLElement>(':scope > button[data-fluid-active="true"]');
    if (!activeBtn || activeBtn.offsetWidth <= 0 || activeBtn.offsetHeight <= 0) return;

    track.setAttribute('data-fluid-ready', 'true');
    const tx = activeBtn.offsetLeft;
    const ty = activeBtn.offsetTop;
    const tw = activeBtn.offsetWidth;
    const th = activeBtn.offsetHeight;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const snap = lastSubSnapshot;
    const isFreshCross = snap !== null && snap.id !== current && Date.now() - snap.ts < 2000 && !prefersReduced;

    const s = stateRef.current;
    stopAnim();

    if (isFreshCross && snap) {
      track.scrollLeft = snap.scrollLeft;
      s.x = s.glowX = snap.x;
      s.y = s.ty = ty;
      s.w = snap.w;
      s.h = s.th = th;
      s.tx = tx;
      s.tw = tw;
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
          lastSubSnapshot = null;
        } else {
          s.raf = requestAnimationFrame(step);
        }
      };
      s.raf = requestAnimationFrame(step);
    } else {
      s.x = s.tx = s.glowX = tx;
      s.y = s.ty = ty;
      s.w = s.tw = tw;
      s.h = s.th = th;
      s.vx = 0;
      s.vw = 0;
      renderPill(0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current]);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    let firstObserve = true;
    const resnap = () => {
      const activeBtn = track.querySelector<HTMLElement>(':scope > button[data-fluid-active="true"]');
      if (!activeBtn || activeBtn.offsetWidth <= 0) return;
      const s = stateRef.current;
      if (s.raf) {
        s.tx = activeBtn.offsetLeft;
        s.ty = s.y = activeBtn.offsetTop;
        s.tw = activeBtn.offsetWidth;
        s.th = s.h = activeBtn.offsetHeight;
        return;
      }
      s.x = s.tx = s.glowX = activeBtn.offsetLeft;
      s.y = s.ty = activeBtn.offsetTop;
      s.w = s.tw = activeBtn.offsetWidth;
      s.h = s.th = activeBtn.offsetHeight;
      renderPill(0);
    };

    const ro = new ResizeObserver(() => {
      if (firstObserve) {
        firstObserve = false;
        return;
      }
      resnap();
    });
    ro.observe(track);
    window.addEventListener('resize', resnap);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', resnap);
      stopAnim();
    };
  }, [current]);

  const items = [
    { id: 'video' as const, label: '视频创作', icon: Video, onClick: onSwitchVideo },
    { id: 'clip' as const, label: '镜头截取', icon: Scissors, onClick: onSwitchClip },
    { id: 'copy' as const, label: '文案创作', icon: FileText, onClick: onSwitchCopy },
    { id: 'voice-transfer' as const, label: '音色转移', icon: AudioLines, onClick: onSwitchVoiceTransfer ?? (() => {}) },
    { id: 'copy-transfer' as const, label: '文案转移', icon: FileAudio, onClick: onSwitchCopyTransfer ?? (() => {}) },
  ];

  const handleSelect = (item: (typeof items)[number]) => {
    const track = trackRef.current;
    if (track) {
      const activeBtn = track.querySelector<HTMLElement>(':scope > button[data-fluid-active="true"]');
      if (activeBtn) {
        lastSubSnapshot = {
          id: current,
          x: activeBtn.offsetLeft,
          w: activeBtn.offsetWidth,
          scrollLeft: track.scrollLeft,
          ts: Date.now(),
        };
      }
    }
    item.onClick();
  };

  return (
    <div
      ref={trackRef}
      role="navigation"
      aria-label="创意创作子功能"
      className="glacier-fluid-track glacier-sub-nav"
    >
      <div ref={glowRef} className="glacier-fluid-glow" aria-hidden="true" />
      <div ref={pillRef} className="glacier-fluid-pill" aria-hidden="true">
        <div ref={sheenRef} className="glacier-fluid-sheen" />
      </div>
      {items.map((item) => {
        const Icon = item.icon;
        const isActive = item.id === current;
        return (
          <button
            key={item.id}
            type="button"
            aria-current={isActive ? 'page' : undefined}
            data-fluid-active={isActive ? 'true' : undefined}
            onClick={() => {
              if (!isActive) handleSelect(item);
            }}
          >
            <Icon className="size-3.5" strokeWidth={2} />
            <span className="whitespace-nowrap leading-none">{item.label}</span>
          </button>
        );
      })}
    </div>
  );
}
