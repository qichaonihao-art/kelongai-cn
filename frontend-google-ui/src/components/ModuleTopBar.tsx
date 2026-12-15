import type { ReactNode } from 'react';
import HomeBackButton from '@/src/components/HomeBackButton';
import ModuleQuickNav, { type ModuleId } from '@/src/components/ModuleQuickNav';
import './module-top-bar.css';

interface ModuleTopBarProps {
  current: ModuleId;
  onBack: () => void;
  onNavigate?: (page: ModuleId) => void;
  /** Left side of Tier 2 sub-bar (e.g. sub-module tabs or primary module actions) */
  subLeft?: ReactNode;
  /** Right side of Tier 2 sub-bar (e.g. status pill or secondary actions) */
  subRight?: ReactNode;
  className?: string;
}

/**
 * Unified Glacier Blue 2.0 two-tier header for all 9 modules:
 * - Uses a 2-column grid (HomeBackButton | Navigation) so Tier 2 aligns pixel-perfectly
 *   with the left edge of ModuleQuickNav on desktop, never wrapping Tier 1.
 */
export default function ModuleTopBar({
  current,
  onBack,
  onNavigate,
  subLeft,
  subRight,
  className = '',
}: ModuleTopBarProps) {
  const hasSubBar = Boolean(subLeft || subRight);

  return (
    <header className={`glacier-topbar ${className}`.trim()}>
      <div className="glacier-topbar-grid">
        <div className="glacier-topbar-home">
          <HomeBackButton onClick={onBack} />
        </div>
        <div className="glacier-topbar-nav">
          {onNavigate && <ModuleQuickNav current={current} onNavigate={onNavigate} className="glacier-nav" />}
        </div>
        {hasSubBar && (
          <div className="glacier-topbar-sub-row">
            <div className="glacier-topbar-sub-left">{subLeft}</div>
            {subRight && <div className="glacier-topbar-sub-right">{subRight}</div>}
          </div>
        )}
      </div>
    </header>
  );
}
