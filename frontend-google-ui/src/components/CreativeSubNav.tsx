import { Video, FileText, Scissors, AudioLines, FileAudio } from 'lucide-react';
import { cn } from '@/src/lib/utils';

export type CreativeSubMode = 'video' | 'clip' | 'copy' | 'voice-transfer' | 'copy-transfer';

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
  const items = [
    { id: 'video' as const, label: '视频创作', icon: Video, onClick: onSwitchVideo },
    { id: 'clip' as const, label: '镜头截取', icon: Scissors, onClick: onSwitchClip },
    { id: 'copy' as const, label: '文案创作', icon: FileText, onClick: onSwitchCopy },
    { id: 'voice-transfer' as const, label: '音色转移', icon: AudioLines, onClick: onSwitchVoiceTransfer },
    { id: 'copy-transfer' as const, label: '文案转移', icon: FileAudio, onClick: onSwitchCopyTransfer },
  ];

  return (
    <nav
      aria-label="创意创作子功能"
      className="workbench-ice-subnav inline-flex h-9 max-w-full shrink-0 items-center gap-0.5 overflow-x-auto rounded-full border border-slate-200/90 bg-slate-100/85 p-1 shadow-[inset_0_1px_1px_rgba(15,23,42,0.03)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {items.map((item) => {
        const Icon = item.icon;
        const isActive = item.id === current;
        return (
          <button
            key={item.id}
            type="button"
            aria-current={isActive ? 'page' : undefined}
            disabled={!isActive && !item.onClick}
            onClick={() => {
              if (!isActive) item.onClick?.();
            }}
            className={cn(
              'inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-xs transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20',
              isActive
                ? 'cursor-default bg-white font-semibold text-slate-950 shadow-[0_1px_2px_rgba(15,23,42,0.08),0_0_0_1px_rgba(15,23,42,0.04)]'
                : 'cursor-pointer font-medium text-slate-600 hover:bg-white/75 hover:text-slate-950',
            )}
          >
            <Icon className="size-3.5" strokeWidth={2} aria-hidden="true" />
            <span className="whitespace-nowrap leading-none">{item.label}</span>
          </button>
        );
      })}
    </nav>
  );
}
