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

interface ModuleQuickNavProps {
  current: ModuleId;
  onNavigate: (page: ModuleId) => void;
  className?: string;
}

export default function ModuleQuickNav({ current, onNavigate, className }: ModuleQuickNavProps) {
  return (
    <nav
      aria-label="模块快捷切换"
      className={cn(
        'inline-flex h-9 max-w-full min-w-0 items-center gap-0.5 overflow-x-auto rounded-full border border-slate-200/90 bg-slate-100/85 p-1 shadow-[inset_0_1px_1px_rgba(15,23,42,0.03)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
        className,
      )}
    >
      {MODULES.map((m) => {
        const Icon = m.icon;
        const isActive = m.id === current;
        return (
          <button
            key={m.id}
            type="button"
            onClick={() => {
              if (!isActive) onNavigate(m.id);
            }}
            aria-current={isActive ? 'page' : undefined}
            aria-label={m.label}
            title={m.label}
            className={cn(
              'group inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full px-2 text-xs transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20',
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
