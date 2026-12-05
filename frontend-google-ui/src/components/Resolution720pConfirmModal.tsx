import { useEffect } from 'react';
import { AlertTriangle, X } from 'lucide-react';

interface Resolution720pConfirmModalProps {
  open: boolean;
  sceneLabel: string;
  detail?: string;
  onConfirm: () => void;
  onSwitchTo480p?: () => void;
  onCancel: () => void;
}

export default function Resolution720pConfirmModal({
  open,
  sceneLabel,
  detail,
  onConfirm,
  onSwitchTo480p,
  onCancel,
}: Resolution720pConfirmModalProps) {
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onCancel]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[95] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
      onClick={onCancel}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="确认使用 720P 分辨率"
        className="w-full max-w-md rounded-2xl border border-amber-200 bg-white p-5 shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-amber-100 text-amber-600">
              <AlertTriangle className="size-5" />
            </span>
            <div>
              <h3 className="text-base font-black text-slate-900">确认使用 720P 分辨率？</h3>
              <p className="mt-0.5 text-xs font-semibold text-amber-700">{sceneLabel}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="关闭确认窗口"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="mt-4 rounded-xl border border-amber-100 bg-amber-50/70 px-3.5 py-3 text-xs leading-6 text-slate-700">
          当前选择的是 <b className="font-black text-amber-700">720P</b> 分辨率。日常创作默认优先使用{' '}
          <b className="font-black text-slate-900">480P</b>（成本更低，需要高清可再放大），请确认本次确实需要使用 720P。
          {detail && <div className="mt-1.5 font-bold text-amber-800">{detail}</div>}
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50"
          >
            取消
          </button>
          {onSwitchTo480p && (
            <button
              type="button"
              onClick={onSwitchTo480p}
              className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-black text-emerald-700 hover:bg-emerald-100"
            >
              改回 480P
            </button>
          )}
          <button
            type="button"
            onClick={onConfirm}
            className="rounded-xl bg-amber-500 px-4 py-2 text-xs font-black text-white shadow-sm hover:bg-amber-600"
          >
            确认用 720P 开始
          </button>
        </div>
      </div>
    </div>
  );
}
