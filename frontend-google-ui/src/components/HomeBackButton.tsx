import { House } from 'lucide-react';

interface HomeBackButtonProps {
  onClick: () => void;
}

export default function HomeBackButton({ onClick }: HomeBackButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      title="返回主页"
      aria-label="返回主页"
      className="group inline-flex h-9 shrink-0 cursor-pointer items-center gap-2 rounded-full border border-slate-200/90 bg-white pl-1.5 pr-3.5 text-xs font-semibold text-slate-700 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-all duration-200 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20"
    >
      <span className="flex size-6 items-center justify-center rounded-full bg-slate-900 text-white transition-transform duration-200 group-hover:scale-105">
        <House className="size-3.5" strokeWidth={2.1} />
      </span>
      <span className="whitespace-nowrap">返回主页</span>
    </button>
  );
}
