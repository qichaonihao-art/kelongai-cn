import { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  ArrowDownUp,
  Calendar,
  Compass,
  Lightbulb,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { cn } from '@/src/lib/utils';
import ModuleQuickNav, { type ModuleId } from '@/src/components/ModuleQuickNav';
import HomeBackButton from '@/src/components/HomeBackButton';

interface TeamTimelinePageProps {
  onBack: () => void;
  onNavigate: (page: ModuleId) => void;
}

interface TimelineRecord {
  id: string;
  date: string;
  title: string;
  content: string;
  challenge: string;
  createdAt: string;
  updatedAt: string;
}

interface TimelineDraft {
  date: string;
  title: string;
  content: string;
  challenge: string;
}

const EMPTY_DRAFT: TimelineDraft = { date: '', title: '', content: '', challenge: '' };

function formatDate(value: string) {
  const [year, month] = value.split('-');
  return month ? `${year}年${Number(month)}月` : value;
}

function formatMonthOnly(value: string) {
  const [, month] = value.split('-');
  return month ? `${String(Number(month)).padStart(2, '0')}月` : value;
}

function getYear(value: string) {
  return value.slice(0, 4);
}

function highlightTeamPhrase(value: string) {
  return value.split('天塌了').map((part, index, parts) => (
    <span key={`${part}-${index}`}>
      {part}
      {index < parts.length - 1 && (
        <span className="rounded bg-orange-50 px-1 font-bold text-[#EA580C]">天塌了</span>
      )}
    </span>
  ));
}

async function requestTimeline<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
  });
  const json = await response.json().catch(() => null);
  if (!response.ok) throw new Error(json?.error || '时间线操作失败');
  return json as T;
}

function sortRecords(records: TimelineRecord[], order: 'asc' | 'desc' = 'desc') {
  return [...records].sort((a, b) => {
    const cmp = a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt);
    return order === 'desc' ? -cmp : cmp;
  });
}

export default function TeamTimelinePage({ onBack, onNavigate }: TeamTimelinePageProps) {
  const [records, setRecords] = useState<TimelineRecord[]>([]);
  const [selectedYear, setSelectedYear] = useState<string>('all');
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc');
  const [isLoading, setIsLoading] = useState(true);
  const [pageError, setPageError] = useState('');
  const [editorError, setEditorError] = useState('');
  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<TimelineDraft>(EMPTY_DRAFT);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const loadTimeline = useCallback(async () => {
    setIsLoading(true);
    setPageError('');
    try {
      const result = await requestTimeline<{ records: TimelineRecord[] }>('/api/team-timeline');
      setRecords(sortRecords(result.records || [], 'asc'));
    } catch (cause) {
      setPageError(cause instanceof Error ? cause.message : '读取时间线失败');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTimeline();
  }, [loadTimeline]);

  useEffect(() => {
    if (!isEditorOpen) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !isSaving && !isDeleting) {
        setIsEditorOpen(false);
        setEditingId(null);
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isEditorOpen, isSaving, isDeleting]);

  const yearStats = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of records) {
      const y = getYear(item.date);
      if (/^\d{4}$/.test(y)) map.set(y, (map.get(y) || 0) + 1);
    }
    return [...map.entries()]
      .sort((a, b) => (sortOrder === 'desc' ? b[0].localeCompare(a[0]) : a[0].localeCompare(b[0])))
      .map(([year, count]) => ({ year, count }));
  }, [records, sortOrder]);

  useEffect(() => {
    if (selectedYear !== 'all' && !yearStats.some((item) => item.year === selectedYear)) {
      setSelectedYear('all');
    }
  }, [selectedYear, yearStats]);

  const visibleRecords = useMemo(() => {
    const filtered = selectedYear === 'all' ? records : records.filter((item) => getYear(item.date) === selectedYear);
    return sortRecords(filtered, sortOrder);
  }, [records, selectedYear, sortOrder]);

  const groupedByYear = useMemo(() => {
    const groups: { year: string; items: TimelineRecord[] }[] = [];
    for (const item of visibleRecords) {
      const year = /^\d{4}$/.test(getYear(item.date)) ? getYear(item.date) : '其他';
      const last = groups[groups.length - 1];
      if (last && last.year === year) {
        last.items.push(item);
      } else {
        groups.push({ year, items: [item] });
      }
    }
    return groups;
  }, [visibleRecords]);

  const dateSpanLabel = useMemo(() => {
    if (records.length === 0) return '';
    const asc = sortRecords(records, 'asc');
    const first = formatDate(asc[0].date);
    const last = formatDate(asc[asc.length - 1].date);
    return first === last ? first : `${first} — ${last}`;
  }, [records]);

  function openCreate() {
    setEditingId(null);
    const defaultYear = selectedYear !== 'all' ? selectedYear : String(new Date().getFullYear());
    const defaultMonth = String(new Date().getMonth() + 1).padStart(2, '0');
    setDraft({ ...EMPTY_DRAFT, date: `${defaultYear}-${defaultMonth}` });
    setEditorError('');
    setIsEditorOpen(true);
  }

  function openEdit(record: TimelineRecord) {
    setEditingId(record.id);
    setDraft({ date: record.date, title: record.title, content: record.content, challenge: record.challenge });
    setEditorError('');
    setIsEditorOpen(true);
  }

  function closeEditor() {
    if (isSaving || isDeleting) return;
    setIsEditorOpen(false);
    setEditingId(null);
    setEditorError('');
  }

  async function saveRecord() {
    if (!draft.date || !draft.title.trim()) {
      setEditorError('请先填写事件时间和事件名称');
      return;
    }
    setIsSaving(true);
    setEditorError('');
    try {
      const path = editingId ? `/api/team-timeline/${encodeURIComponent(editingId)}` : '/api/team-timeline';
      const result = await requestTimeline<{ records: TimelineRecord[] }>(path, {
        method: editingId ? 'PUT' : 'POST',
        body: JSON.stringify(draft),
      });
      setRecords(sortRecords(result.records || [], 'asc'));
      setIsEditorOpen(false);
      setEditingId(null);
    } catch (cause) {
      setEditorError(cause instanceof Error ? cause.message : '保存失败');
    } finally {
      setIsSaving(false);
    }
  }

  async function deleteRecord(record: TimelineRecord): Promise<boolean> {
    if (!window.confirm(`确定删除“${record.title}”吗？`)) return false;
    setIsDeleting(true);
    setEditorError('');
    try {
      const result = await requestTimeline<{ records: TimelineRecord[] }>(
        `/api/team-timeline/${encodeURIComponent(record.id)}`,
        { method: 'DELETE' },
      );
      setRecords(sortRecords(result.records || [], 'asc'));
      return true;
    } catch (cause) {
      setEditorError(cause instanceof Error ? cause.message : '删除失败');
      return false;
    } finally {
      setIsDeleting(false);
    }
  }

  async function deleteEditingRecord() {
    const record = records.find((item) => item.id === editingId);
    if (!record) return;
    const deleted = await deleteRecord(record);
    if (deleted) {
      setIsEditorOpen(false);
      setEditingId(null);
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#f7f8fa] text-slate-900">
      {/* Unified Sticky Top Navigation */}
      <header className="sticky top-0 z-30 flex min-h-14 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-black/[0.06] bg-white/85 px-4 py-2 backdrop-blur-md md:px-6">
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <HomeBackButton onClick={onBack} />
          <ModuleQuickNav current="timeline" onNavigate={onNavigate} />
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSortOrder((prev) => (prev === 'desc' ? 'asc' : 'desc'))}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-600 transition-colors hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C]/30"
          >
            <ArrowDownUp className="size-3.5" />
            <span>{sortOrder === 'desc' ? '最新在前' : '最早在前'}</span>
          </button>
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-xl bg-[#EA580C] px-3.5 text-xs font-semibold text-white shadow-2xs transition-colors hover:bg-[#C2410C] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C]/40"
          >
            <Plus className="size-3.5" strokeWidth={2.5} />
            新增轨迹
          </button>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[68rem] flex-1 px-4 pb-24 pt-8 md:px-6">
        {/* Swiss Editorial Hero Header */}
        <section className="border-b border-slate-200/80 pb-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <div className="inline-flex items-center gap-2 text-xs font-semibold tracking-wider text-[#EA580C]">
                <Compass className="size-3.5" />
                <span>团队轨迹 · MILESTONES</span>
              </div>
              <h1 className="mt-2 text-2xl font-bold tracking-[-0.03em] text-slate-950 sm:text-3xl">
                时间是一条河，经过的地方都会留下痕迹
              </h1>
              <p className="mt-1.5 text-sm text-slate-500">
                记录团队每一年的关键选择、踩过的坑与阶段突破，随时回看复盘。
              </p>
            </div>

            {records.length > 0 && (
              <div className="flex shrink-0 items-center gap-4 rounded-2xl border border-black/[0.06] bg-white px-4 py-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
                <div>
                  <div className="text-[11px] font-medium text-slate-400">记录节点</div>
                  <div className="font-mono text-lg font-bold text-slate-900 tabular-nums">{records.length}</div>
                </div>
                <span className="h-7 w-px bg-slate-200/80" />
                <div>
                  <div className="text-[11px] font-medium text-slate-400">时间跨度</div>
                  <div className="font-mono text-xs font-semibold text-slate-700 tabular-nums">{dateSpanLabel}</div>
                </div>
              </div>
            )}
          </div>

          {/* Mobile / Tablet Year Filter Chips */}
          {yearStats.length > 1 && (
            <div className="mt-5 flex flex-wrap items-center gap-1.5 lg:hidden" role="group" aria-label="按年份筛选轨迹">
              <button
                type="button"
                aria-pressed={selectedYear === 'all'}
                onClick={() => setSelectedYear('all')}
                className={cn(
                  'h-8 cursor-pointer rounded-full border px-3 text-xs font-semibold transition-colors',
                  selectedYear === 'all'
                    ? 'border-[#EA580C] bg-[#EA580C] text-white'
                    : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300',
                )}
              >
                全部 ({records.length})
              </button>
              {yearStats.map(({ year, count }) => (
                <button
                  key={year}
                  type="button"
                  aria-pressed={selectedYear === year}
                  onClick={() => setSelectedYear(year)}
                  className={cn(
                    'h-8 cursor-pointer rounded-full border px-3 font-mono text-xs font-semibold tabular-nums transition-colors',
                    selectedYear === year
                      ? 'border-[#EA580C] bg-[#EA580C] text-white'
                      : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300',
                  )}
                >
                  {year}年 ({count})
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Page Error Banner */}
        {pageError && (
          <div
            role="alert"
            className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50/90 px-4 py-3 text-sm font-medium text-red-700"
          >
            <div className="flex items-center gap-2">
              <AlertCircle className="size-4 shrink-0" />
              <span>{pageError}</span>
            </div>
            <button
              type="button"
              onClick={() => void loadTimeline()}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-red-700 ring-1 ring-red-200 transition-colors hover:bg-red-50"
            >
              <RefreshCw className="size-3.5" />
              重新读取
            </button>
          </div>
        )}

        {/* Main Content Grid: Sticky Year Index (Left) + Vertical Timeline (Right) */}
        <div className="mt-8 grid items-start gap-8 lg:grid-cols-[176px_minmax(0,1fr)]">
          {/* Desktop Sticky Year Navigation */}
          <aside className="sticky top-20 hidden lg:block">
            <div className="rounded-2xl border border-black/[0.06] bg-white p-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
              <div className="px-2.5 pb-2 text-[11px] font-semibold tracking-wider text-slate-400">年份目录</div>
              <nav className="space-y-1" aria-label="年份筛选">
                <button
                  type="button"
                  aria-pressed={selectedYear === 'all'}
                  onClick={() => setSelectedYear('all')}
                  className={cn(
                    'flex w-full cursor-pointer items-center justify-between rounded-xl px-2.5 py-2 text-xs font-semibold transition-colors',
                    selectedYear === 'all'
                      ? 'bg-orange-50 text-[#EA580C]'
                      : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900',
                  )}
                >
                  <span>全部年份</span>
                  <span className="font-mono text-[11px] opacity-75 tabular-nums">{records.length}</span>
                </button>
                {yearStats.map(({ year, count }) => {
                  const active = selectedYear === year;
                  return (
                    <button
                      key={year}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setSelectedYear(year)}
                      className={cn(
                        'flex w-full cursor-pointer items-center justify-between rounded-xl px-2.5 py-2 font-mono text-xs font-semibold tabular-nums transition-colors',
                        active
                          ? 'bg-orange-50 text-[#EA580C]'
                          : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900',
                      )}
                    >
                      <span>{year} 年</span>
                      <span className="text-[11px] opacity-75">{count}</span>
                    </button>
                  );
                })}
              </nav>
            </div>
          </aside>

          {/* Vertical Editorial Timeline Column */}
          <div className="min-w-0">
            {isLoading ? (
              <div className="flex flex-col items-center justify-center rounded-[22px] border border-black/[0.06] bg-white py-20 text-center shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
                <RefreshCw className="size-6 animate-spin text-[#EA580C] motion-reduce:animate-none" />
                <p className="mt-3 text-sm font-medium text-slate-500">正在读取团队时间线…</p>
              </div>
            ) : visibleRecords.length === 0 ? (
              <div className="rounded-[22px] border border-dashed border-slate-300 bg-white/80 px-6 py-16 text-center">
                <span className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-orange-50 text-[#EA580C]">
                  <Sparkles className="size-5" />
                </span>
                <h2 className="mt-4 text-base font-bold text-slate-900">
                  {selectedYear === 'all' ? '还没有写下团队轨迹' : `${selectedYear}年还没有记录`}
                </h2>
                <p className="mx-auto mt-1.5 max-w-sm text-xs leading-6 text-slate-500">
                  把团队的关键选择、踩过的坑和突破时刻留在这里，供随时复盘。
                </p>
                <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={openCreate}
                    className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-xl bg-[#EA580C] px-5 text-xs font-semibold text-white transition-colors hover:bg-[#C2410C]"
                  >
                    <Plus className="size-4" />
                    记录第一个重要时刻
                  </button>
                  {selectedYear !== 'all' && (
                    <button
                      type="button"
                      onClick={() => setSelectedYear('all')}
                      className="inline-flex h-10 cursor-pointer items-center rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-50"
                    >
                      查看全部年份
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-10">
                {groupedByYear.map((group) => (
                  <section key={group.year} aria-label={`${group.year}年轨迹`}>
                    {/* Year Chapter Header */}
                    <div className="mb-5 flex items-center gap-3">
                      <span className="font-mono text-2xl font-bold tracking-tight text-slate-900 tabular-nums">
                        {group.year}
                      </span>
                      <span className="h-px flex-1 bg-slate-200/90" />
                      <span className="rounded-full bg-slate-200/60 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-slate-500 tabular-nums">
                        {group.items.length} 条记录
                      </span>
                    </div>

                    {/* Vertical Timeline Spine + Cards */}
                    <div className="relative space-y-5 pl-6 sm:pl-24">
                      {/* Spine Line */}
                      <div
                        aria-hidden="true"
                        className="absolute bottom-3 left-[7px] top-3 w-px bg-slate-200 sm:left-[76px]"
                      />

                      {group.items.map((record, idx) => (
                        <motion.article
                          key={record.id}
                          initial={{ opacity: 0, y: 12 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ delay: Math.min(idx * 0.04, 0.25), duration: 0.25 }}
                          className="group relative"
                        >
                          {/* Desktop Month Label on the Left of Spine */}
                          <div className="pointer-events-none absolute -left-24 top-5 hidden w-16 text-right font-mono text-xs font-bold text-slate-400 tabular-nums transition-colors group-hover:text-[#EA580C] sm:block">
                            {formatMonthOnly(record.date)}
                          </div>

                          {/* Timeline Anchor Dot */}
                          <span
                            aria-hidden="true"
                            className="absolute -left-[22px] top-[23px] flex size-3.5 items-center justify-center rounded-full border-2 border-[#EA580C] bg-white shadow-2xs transition-transform duration-200 group-hover:scale-125 sm:-left-[27px]"
                          >
                            <span className="size-1.5 rounded-full bg-[#EA580C]" />
                          </span>

                          {/* Milestone Card */}
                          <div
                            onDoubleClick={() => openEdit(record)}
                            className="rounded-[20px] border border-black/[0.06] bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_10px_28px_-14px_rgba(15,23,42,0.08)] transition-all duration-200 hover:border-orange-200/90 hover:shadow-[0_4px_12px_rgba(15,23,42,0.05),0_16px_36px_-18px_rgba(234,88,12,0.16)] sm:p-6"
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-600 tabular-nums">
                                    <Calendar className="size-3 text-slate-400" />
                                    {formatDate(record.date)}
                                  </span>
                                </div>
                                <h2 className="mt-2.5 text-lg font-bold leading-snug tracking-[-0.02em] text-slate-950">
                                  {highlightTeamPhrase(record.title)}
                                </h2>
                              </div>

                              <button
                                type="button"
                                onClick={() => openEdit(record)}
                                title={`编辑“${record.title}”`}
                                aria-label={`编辑${record.title}`}
                                className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-transparent text-slate-400 transition-colors hover:border-orange-200 hover:bg-orange-50 hover:text-[#EA580C] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C]/30"
                              >
                                <Pencil className="size-3.5" />
                              </button>
                            </div>

                            <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-7 text-slate-600">
                              {record.content ? highlightTeamPhrase(record.content) : '暂无详细记录'}
                            </p>

                            {record.challenge && (
                              <div className="mt-4 rounded-xl border-l-2 border-[#EA580C] bg-[#FFF7ED]/75 px-4 py-3 text-xs leading-6 text-[#9A3412]">
                                <div className="mb-1 flex items-center gap-1.5 font-bold text-[#C2410C]">
                                  <Lightbulb className="size-3.5 shrink-0" />
                                  <span>困难 / 思考</span>
                                </div>
                                <p className="whitespace-pre-wrap break-words font-medium text-[#7C2D12]">
                                  {highlightTeamPhrase(record.challenge)}
                                </p>
                              </div>
                            )}
                          </div>
                        </motion.article>
                      ))}
                    </div>
                  </section>
                ))}

                {/* End-of-timeline Quick Add Action */}
                <div className="pl-6 sm:pl-24">
                  <button
                    type="button"
                    onClick={openCreate}
                    className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-[20px] border border-dashed border-slate-300 bg-white/75 py-4 text-xs font-semibold text-slate-600 transition-colors hover:border-[#EA580C] hover:bg-orange-50/40 hover:text-[#EA580C] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C]/30"
                  >
                    <Plus className="size-4" />
                    写下新的团队节点
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </main>

      {/* Create / Edit Record Modal */}
      <AnimatePresence>
        {isEditorOpen && (
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="timeline-editor-title"
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4 backdrop-blur-xs"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onMouseDown={closeEditor}
          >
            <motion.div
              className="w-full max-w-2xl overflow-hidden rounded-[24px] border border-black/[0.08] bg-white shadow-2xl"
              initial={{ opacity: 0, y: 16, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 16, scale: 0.98 }}
              transition={{ duration: 0.18 }}
              onMouseDown={(event) => event.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
                <div className="flex items-center gap-3">
                  <span className="flex size-9 items-center justify-center rounded-xl bg-orange-50 text-[#EA580C]">
                    <Calendar className="size-4" />
                  </span>
                  <div>
                    <h2 id="timeline-editor-title" className="text-base font-bold text-slate-950">
                      {editingId ? '编辑轨迹记录' : '新增轨迹记录'}
                    </h2>
                    <p className="text-xs text-slate-500">保存后所有设备实时同步到团队时间线</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={closeEditor}
                  aria-label="关闭弹窗"
                  className="cursor-pointer rounded-xl p-2 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C]/30"
                >
                  <X className="size-5" />
                </button>
              </div>

              <div className="space-y-4 p-6">
                <div className="grid gap-4 md:grid-cols-[190px_1fr]">
                  <label className="block text-xs font-semibold text-slate-700">
                    发生时间 <span className="text-red-500">*</span>
                    <input
                      type="month"
                      value={draft.date}
                      onChange={(event) => {
                        setDraft({ ...draft, date: event.target.value });
                        if (editorError) setEditorError('');
                      }}
                      className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-[#f8f9fb] px-3.5 text-sm font-semibold text-slate-900 tabular-nums outline-none transition-colors focus:border-[#EA580C] focus:bg-white focus:ring-4 focus:ring-[#EA580C]/10"
                    />
                  </label>
                  <label className="block text-xs font-semibold text-slate-700">
                    事件名称 <span className="text-red-500">*</span>
                    <input
                      autoFocus
                      value={draft.title}
                      onChange={(event) => {
                        setDraft({ ...draft, title: event.target.value });
                        if (editorError) setEditorError('');
                      }}
                      placeholder="例如：第一次遇到增长瓶颈"
                      className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-[#f8f9fb] px-3.5 text-sm font-semibold text-slate-900 outline-none transition-colors focus:border-[#EA580C] focus:bg-white focus:ring-4 focus:ring-[#EA580C]/10"
                    />
                  </label>
                </div>

                <label className="block text-xs font-semibold text-slate-700">
                  发生了什么
                  <textarea
                    value={draft.content}
                    onChange={(event) => setDraft({ ...draft, content: event.target.value })}
                    placeholder="记录事情的经过、当时的判断和阶段成果"
                    rows={4}
                    className="mt-1.5 w-full resize-y rounded-xl border border-slate-200 bg-[#f8f9fb] px-3.5 py-2.5 text-sm leading-6 text-slate-900 outline-none transition-colors focus:border-[#EA580C] focus:bg-white focus:ring-4 focus:ring-[#EA580C]/10"
                  />
                </label>

                <label className="block text-xs font-semibold text-[#9A3412]">
                  困难 / 思考（可选）
                  <textarea
                    value={draft.challenge}
                    onChange={(event) => setDraft({ ...draft, challenge: event.target.value })}
                    placeholder="遇到了什么困难？后来怎样解决或沉淀？"
                    rows={3}
                    className="mt-1.5 w-full resize-y rounded-xl border border-orange-200/80 bg-[#FFF7ED]/50 px-3.5 py-2.5 text-sm leading-6 text-slate-900 outline-none transition-colors focus:border-[#EA580C] focus:bg-white focus:ring-4 focus:ring-[#EA580C]/10"
                  />
                </label>

                {editorError && (
                  <div
                    role="alert"
                    className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-600"
                  >
                    <AlertCircle className="size-4 shrink-0" />
                    <span>{editorError}</span>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/70 px-6 py-4">
                <div>
                  {editingId && (
                    <button
                      type="button"
                      onClick={() => void deleteEditingRecord()}
                      disabled={isSaving || isDeleting}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-red-600 transition-colors hover:bg-red-50 disabled:opacity-50"
                    >
                      <Trash2 className="size-3.5" />
                      {isDeleting ? '正在删除…' : '删除此条记录'}
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={closeEditor}
                    disabled={isSaving || isDeleting}
                    className="h-9 cursor-pointer rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-50 disabled:opacity-50"
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    onClick={() => void saveRecord()}
                    disabled={isSaving || isDeleting}
                    className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl bg-[#EA580C] px-5 text-xs font-semibold text-white shadow-2xs transition-colors hover:bg-[#C2410C] disabled:opacity-60"
                  >
                    <Save className="size-3.5" />
                    {isSaving ? '保存中…' : '保存记录'}
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
