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
 * - Tier 1 is ALWAYS a single clean row: HomeBackButton + ModuleQuickNav.
 * - Tier 2 is rendered only when a module has sub-module navigation or module-level actions,
 *   eliminating random 1-row/2-row wrapping across different screen widths and modules.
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
      <div className="glacier-topbar-primary">
        <HomeBackButton onClick={onBack} />
        {onNavigate && <ModuleQuickNav current={current} onNavigate={onNavigate} className="glacier-nav" />}
      </div>
      {hasSubBar && (
        <div className="glacier-topbar-sub">
          <div className="glacier-topbar-sub-left">{subLeft}</div>
          {subRight && <div className="glacier-topbar-sub-right">{subRight}</div>}
        </div>
      )}
    </header>
  );
}
