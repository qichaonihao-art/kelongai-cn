import { useId } from 'react';

type ConnectingInfinityAnimationProps = {
  className?: string;
  width?: number;
  height?: number;
  active?: boolean;
  tone?: 'vivid' | 'cool';
  label?: string;
};

const INFINITY_PATH =
  'M 50 25 C 62 7, 86 7, 86 25 C 86 43, 62 43, 50 25 C 38 7, 14 7, 14 25 C 14 43, 38 43, 50 25 Z';

export default function ConnectingInfinityAnimation({
  className = '',
  width = 30,
  height = 16,
  active = true,
  tone = 'vivid',
  label,
}: ConnectingInfinityAnimationProps) {
  const uid = useId().replace(/:/g, '');
  const gradId = `conn-grad-${uid}`;
  const coreGradId = `conn-core-${uid}`;
  const glowId = `conn-glow-${uid}`;

  const colors =
    tone === 'cool'
      ? ['#38bdf8', '#818cf8', '#c084fc']
      : ['#f43f5e', '#d946ef', '#8b5cf6'];

  const duration = active ? '2.2s' : '5.2s';
  const durationReverse = active ? '3.1s' : '7.4s';

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center ${className}`}
      style={{ width, height }}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <style>{`
        @keyframes agyConnFlow {
          from { stroke-dashoffset: 224; }
          to { stroke-dashoffset: 0; }
        }
        @keyframes agyConnFlowAlt {
          from { stroke-dashoffset: 0; }
          to { stroke-dashoffset: 224; }
        }
        @media (prefers-reduced-motion: reduce) {
          .agy-conn-flow, .agy-conn-flow-alt {
            animation: none !important;
          }
        }
      `}</style>
      <svg
        viewBox="0 0 100 50"
        width={width}
        height={height}
        fill="none"
        className="overflow-visible"
      >
        <defs>
          <linearGradient id={gradId} x1="8%" y1="15%" x2="92%" y2="85%">
            <stop offset="0%" stopColor={colors[0]} />
            <stop offset="52%" stopColor={colors[1]} />
            <stop offset="100%" stopColor={colors[2]} />
          </linearGradient>
          <linearGradient id={coreGradId} x1="0%" y1="50%" x2="100%" y2="50%">
            <stop offset="0%" stopColor="#fff1f2" />
            <stop offset="50%" stopColor={colors[1]} />
            <stop offset="100%" stopColor="#e0e7ff" />
          </linearGradient>
          <filter id={glowId} x="-25%" y="-35%" width="150%" height="170%">
            <feGaussianBlur stdDeviation="2.6" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Soft continuous ambient infinity track */}
        <path
          d={INFINITY_PATH}
          stroke={`url(#${gradId})`}
          strokeWidth="7.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity={active ? 0.24 : 0.16}
        />

        {/* Primary glowing energy ribbon racing along the infinity loop */}
        <path
          d={INFINITY_PATH}
          pathLength={224}
          stroke={`url(#${gradId})`}
          strokeWidth="6.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeDasharray="78 146"
          filter={`url(#${glowId})`}
          className="agy-conn-flow"
          style={{
            animation: `agyConnFlow ${duration} linear infinite`,
            opacity: active ? 0.95 : 0.65,
          }}
        />

        {/* Secondary counter-phase luminous specular filament */}
        <path
          d={INFINITY_PATH}
          pathLength={224}
          stroke={`url(#${coreGradId})`}
          strokeWidth="3.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeDasharray="44 180"
          className="agy-conn-flow-alt"
          style={{
            animation: `agyConnFlowAlt ${durationReverse} linear infinite`,
            opacity: active ? 0.9 : 0.5,
          }}
        />
      </svg>
    </span>
  );
}
