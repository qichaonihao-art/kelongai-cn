import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  Calendar,
  ChevronLeft,
  ChevronRight,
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

function getYear(value: string) {
  return value.slice(0, 4);
}

function highlightTeamPhrase(value: string) {
  return value.split('天塌了').map((part, index, parts) => (
    <span key={`${part}-${index}`}>
      {part}
      {index < parts.length - 1 && (
        <span className="rounded bg-blue-50 px-1 font-black text-blue-600">天塌了</span>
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

function sortRecords(records: TimelineRecord[]) {
  return [...records].sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));
}

export default function TeamTimelinePage({ onBack, onNavigate }: TeamTimelinePageProps) {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const [records, setRecords] = useState<TimelineRecord[]>([]);
  const [selectedYear, setSelectedYear] = useState<string>('all');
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
      setRecords(sortRecords(result.records || []));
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

  const availableYears = useMemo(() => {
    const years = Array.from(new Set(records.map((item) => getYear(item.date)).filter((year) => /^\d{4}$/.test(year))));
    return years.sort((a, b) => a.localeCompare(b));
  }, [records]);

  useEffect(() => {
    if (selectedYear !== 'all' && !availableYears.includes(selectedYear)) {
      setSelectedYear('all');
    }
  }, [selectedYear, availableYears]);

  const visibleRecords = useMemo(() => {
    if (selectedYear === 'all') return records;
    return records.filter((item) => getYear(item.date) === selectedYear);
  }, [records, selectedYear]);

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
      setRecords(sortRecords(result.records || []));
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
      setRecords(sortRecords(result.records || []));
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

  function scrollRiverBy(delta: number) {
    scrollContainerRef.current?.scrollBy({ left: delta, behavior: 'smooth' });
  }

  const dateSpanLabel = useMemo(() => {
    if (records.length === 0) return '';
    const first = formatDate(records[0].date);
    const last = formatDate(records[records.length - 1].date);
    return first === last ? first : `${first} — ${last}`;
  }, [records]);

  return (
    <div className="min-h-screen bg-gradient-to-b from-[#F0FDFA] via-[#F8FAFC] to-white px-4 py-5 text-[#0F172A] md:px-8 md:py-7">
      <style>{`
        @keyframes team-timeline-flow {
          from { stroke-dashoffset: 1; }
          to { stroke-dashoffset: 0; }
        }
        @media (prefers-reduced-motion: reduce) {
          .timeline-river-pulse { animation: none !important; }
        }
      `}</style>

      <div className="mx-auto max-w-7xl">
        {/* Top Navigation Bar */}
        <header className="flex min-w-0 flex-wrap items-center gap-2.5 rounded-2xl border border-[#CCFBF1] bg-white/90 px-3.5 py-2.5 shadow-[0_8px_24px_-16px_rgba(13,148,136,0.22)] backdrop-blur-sm">
          <HomeBackButton onClick={onBack} />
          <div className="min-w-0 flex-1 overflow-hidden">
            <ModuleQuickNav current="timeline" onNavigate={onNavigate} />
          </div>
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-xl bg-[#0D9488] px-3.5 text-xs font-bold text-white shadow-xs transition-colors duration-200 hover:bg-[#0F766E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488]/40 focus-visible:ring-offset-1"
          >
            <Plus className="size-4" strokeWidth={2.4} />
            新增轨迹
          </button>
        </header>

        {/* Hero Heading & Year Filter Strip */}
        <section className="mt-6 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full border border-[#99F6E4] bg-white/90 px-3 py-1 text-xs font-bold text-[#0F766E]">
              <Compass className="size-3.5 text-[#0D9488]" />
              <span>团队轨迹</span>
              {records.length > 0 && (
                <span className="ml-1 border-l border-[#99F6E4] pl-2 font-semibold text-[#475569] tabular-nums">
                  共 {records.length} 个节点{dateSpanLabel ? ` · ${dateSpanLabel}` : ''}
                </span>
              )}
            </div>
            <h1 className="mt-3 text-xl font-black tracking-tight text-[#134E4A] md:text-2xl">
              时间是一条河，经过的地方都会留下痕迹
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {availableYears.length > 1 && (
              <div
                role="group"
                aria-label="按年份筛选轨迹"
                className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-[#CCFBF1] bg-white/90 p-1 shadow-2xs"
              >
                <button
                  type="button"
                  aria-pressed={selectedYear === 'all'}
                  onClick={() => setSelectedYear('all')}
                  className={cn(
                    'h-8 cursor-pointer rounded-lg px-3 text-xs font-bold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488]/40',
                    selectedYear === 'all'
                      ? 'bg-[#0D9488] text-white shadow-2xs'
                      : 'text-[#475569] hover:bg-[#F0FDFA] hover:text-[#134E4A]',
                  )}
                >
                  全部年份
                </button>
                {availableYears.map((year) => {
                  const active = selectedYear === year;
                  return (
                    <button
                      key={year}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setSelectedYear(year)}
                      className={cn(
                        'h-8 cursor-pointer rounded-lg px-3 text-xs font-bold tabular-nums transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488]/40',
                        active
                          ? 'bg-[#0D9488] text-white shadow-2xs'
                          : 'text-[#475569] hover:bg-[#F0FDFA] hover:text-[#134E4A]',
                      )}
                    >
                      {year}年
                    </button>
                  );
                })}
              </div>
            )}

            {visibleRecords.length > 2 && (
              <div className="hidden items-center gap-1 md:inline-flex">
                <button
                  type="button"
                  onClick={() => scrollRiverBy(-380)}
                  aria-label="向左滚动时间轴"
                  className="inline-flex size-9 cursor-pointer items-center justify-center rounded-xl border border-[#CCFBF1] bg-white text-[#0F766E] transition-colors hover:border-[#0D9488] hover:bg-[#F0FDFA] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488]/40"
                >
                  <ChevronLeft className="size-4" />
                </button>
                <button
                  type="button"
                  onClick={() => scrollRiverBy(380)}
                  aria-label="向右滚动时间轴"
                  className="inline-flex size-9 cursor-pointer items-center justify-center rounded-xl border border-[#CCFBF1] bg-white text-[#0F766E] transition-colors hover:border-[#0D9488] hover:bg-[#F0FDFA] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488]/40"
                >
                  <ChevronRight className="size-4" />
                </button>
              </div>
            )}
          </div>
        </section>

        {/* Page-level Error Banner */}
        {pageError && (
          <div
            role="alert"
            className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50/90 px-4 py-3 text-sm font-semibold text-red-700"
          >
            <div className="flex items-center gap-2">
              <AlertCircle className="size-4 shrink-0" />
              <span>{pageError}</span>
            </div>
            <button
              type="button"
              onClick={() => void loadTimeline()}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-xs font-bold text-red-700 ring-1 ring-red-200 transition-colors hover:bg-red-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
            >
              <RefreshCw className="size-3.5" />
              重新读取
            </button>
          </div>
        )}

        {/* Main Timeline River Stage */}
        <main className="relative left-1/2 mt-6 w-screen -translate-x-1/2 pb-16">
          {isLoading ? (
            <div className="mx-auto max-w-5xl px-4">
              <div className="flex flex-col items-center justify-center rounded-3xl border border-[#CCFBF1] bg-white/80 py-16 text-center shadow-xs">
                <RefreshCw className="size-6 animate-spin text-[#0D9488]" />
                <p className="mt-3 text-sm font-bold text-[#475569]">正在读取团队时间线...</p>
              </div>
            </div>
          ) : visibleRecords.length === 0 ? (
            <div className="mx-auto max-w-2xl px-4">
              <div className="rounded-3xl border border-dashed border-[#5EEAD4] bg-white/85 px-6 py-14 text-center shadow-xs">
                <span className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-[#F0FDFA] text-[#0D9488] ring-1 ring-[#99F6E4]">
                  <Sparkles className="size-6" />
                </span>
                <h2 className="mt-4 text-lg font-black text-[#134E4A]">
                  {selectedYear === 'all' ? '还没有写下团队轨迹' : `${selectedYear}年还没有记录`}
                </h2>
                <p className="mt-2 text-sm font-medium text-[#475569]">
                  把团队的关键选择、踩过的坑和突破时刻留在这里，供随时复盘。
                </p>
                <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={openCreate}
                    className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-xl bg-[#0D9488] px-5 text-sm font-bold text-white shadow-sm transition-colors hover:bg-[#0F766E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488]/40 focus-visible:ring-offset-2"
                  >
                    <Plus className="size-4" strokeWidth={2.4} />
                    记录第一个重要时刻
                  </button>
                  {selectedYear !== 'all' && (
                    <button
                      type="button"
                      onClick={() => setSelectedYear('all')}
                      className="inline-flex h-10 cursor-pointer items-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-bold text-slate-600 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488]/40"
                    >
                      查看全部年份
                    </button>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div
              ref={scrollContainerRef}
              className="overflow-x-auto pb-4 [scrollbar-color:#99F6E4_transparent] [scrollbar-width:thin]"
            >
              <div
                className="relative min-w-max px-6 py-8 md:px-12"
                style={{ width: 'max-content', minWidth: '100vw' }}
              >
                <div
                  className="relative grid items-stretch gap-x-8"
                  style={{
                    gridTemplateColumns: `repeat(${visibleRecords.length}, 18.5rem) 14rem`,
                    gridTemplateRows: 'auto 116px auto',
                  }}
                >
                  {/* Animated River Spine */}
                  <svg
                    className="pointer-events-none z-0 col-span-full row-start-2 h-full w-full overflow-visible"
                    viewBox="0 0 1680 120"
                    preserveAspectRatio="none"
                    aria-hidden="true"
                  >
                    <path
                      d="M0 60 C120 12 240 108 360 60 S600 12 720 60 S960 108 1080 60 S1320 12 1440 60 S1560 108 1680 60"
                      fill="none"
                      stroke="#0D9488"
                      strokeLinecap="round"
                      strokeWidth="20"
                      opacity="0.1"
                    />
                    <path
                      d="M0 60 C120 12 240 108 360 60 S600 12 720 60 S960 108 1080 60 S1320 12 1440 60 S1560 108 1680 60"
                      fill="none"
                      stroke="#14B8A6"
                      strokeLinecap="round"
                      strokeWidth="5"
                    />
                    <path
                      d="M0 52 C120 4 240 100 360 52 S600 4 720 52 S960 100 1080 52 S1320 4 1440 52 S1560 100 1680 52"
                      fill="none"
                      stroke="#99F6E4"
                      strokeLinecap="round"
                      strokeWidth="1.75"
                      opacity="0.9"
                    />
                    <path
                      className="timeline-river-pulse"
                      d="M0 60 C120 12 240 108 360 60 S600 12 720 60 S960 108 1080 60 S1320 12 1440 60 S1560 108 1680 60"
                      pathLength="1"
                      fill="none"
                      stroke="#0F766E"
                      strokeLinecap="round"
                      strokeWidth="3"
                      opacity="0.65"
                      strokeDasharray="0.1 0.9"
                      style={{ animation: 'team-timeline-flow 5.2s linear infinite' }}
                    />
                  </svg>

                  {/* Milestone Cards */}
                  {visibleRecords.map((record, index) => {
                    const isTop = index % 2 === 0;
                    return (
                      <motion.article
                        key={record.id}
                        style={{ gridColumn: index + 1, gridRow: isTop ? 1 : 3 }}
                        initial={{ opacity: 0, y: isTop ? -14 : 14 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: Math.min(index * 0.05, 0.35), duration: 0.28 }}
                        className={cn('w-[18.5rem] py-2', isTop ? 'self-end' : 'self-start')}
                      >
                        <div
                          onDoubleClick={() => openEdit(record)}
                          className="group relative rounded-2xl border border-[#CCFBF1] bg-white/95 p-4 text-left shadow-[0_12px_28px_-18px_rgba(13,148,136,0.28)] transition-all duration-200 hover:-translate-y-0.5 hover:border-[#5EEAD4] hover:shadow-[0_18px_36px_-18px_rgba(13,148,136,0.34)]"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <h2 className="text-base font-black leading-snug tracking-tight text-[#0F172A]">
                              {highlightTeamPhrase(record.title)}
                            </h2>
                            <button
                              type="button"
                              onClick={() => openEdit(record)}
                              title={`编辑“${record.title}”`}
                              aria-label={`编辑${record.title}`}
                              className="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-transparent text-[#64748B] transition-colors hover:border-[#99F6E4] hover:bg-[#F0FDFA] hover:text-[#0F766E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488]/40"
                            >
                              <Pencil className="size-3.5" />
                            </button>
                          </div>

                          <p className="mt-2 whitespace-pre-wrap break-words text-[13px] font-medium leading-6 text-[#475569]">
                            {record.content ? highlightTeamPhrase(record.content) : '暂无详细记录'}
                          </p>

                          {record.challenge && (
                            <div className="mt-3 rounded-xl border border-[#FED7AA]/80 bg-[#FFF7ED] px-3 py-2.5 text-xs leading-5 text-[#9A3412]">
                              <div className="mb-1 flex items-center gap-1.5 font-bold text-[#C2410C]">
                                <Lightbulb className="size-3.5 shrink-0" />
                                <span>困难 / 思考</span>
                              </div>
                              <p className="whitespace-pre-wrap break-words font-medium">
                                {highlightTeamPhrase(record.challenge)}
                              </p>
                            </div>
                          )}
                        </div>
                      </motion.article>
                    );
                  })}

                  {/* Date Anchors Along River */}
                  {visibleRecords.map((record, index) => {
                    const isTop = index % 2 === 0;
                    return (
                      <div
                        key={`${record.id}-axis`}
                        style={{ gridColumn: index + 1, gridRow: 2 }}
                        className="relative flex items-center justify-center"
                      >
                        <button
                          type="button"
                          onClick={() => openEdit(record)}
                          title={`点击编辑 ${formatDate(record.date)}「${record.title}」`}
                          className="relative z-10 inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#5EEAD4] bg-white px-3.5 py-1.5 text-xs font-black tracking-wide text-[#0F766E] shadow-sm tabular-nums transition-colors hover:border-[#0D9488] hover:bg-[#F0FDFA] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488]/40"
                        >
                          <span className="size-2 rounded-full bg-[#0D9488]" />
                          {formatDate(record.date)}
                        </button>
                        {isTop ? (
                          <span
                            aria-hidden="true"
                            className="absolute left-1/2 top-0 h-11 w-[1.5px] -translate-x-1/2 bg-gradient-to-b from-[#0D9488] to-[#5EEAD4]"
                          >
                            <span className="absolute -left-[3.5px] top-0 size-2 rounded-full bg-[#0D9488]" />
                          </span>
                        ) : (
                          <span
                            aria-hidden="true"
                            className="absolute bottom-0 left-1/2 h-11 w-[1.5px] -translate-x-1/2 bg-gradient-to-t from-[#0D9488] to-[#5EEAD4]"
                          >
                            <span className="absolute -left-[3.5px] bottom-0 size-2 rounded-full bg-[#0D9488]" />
                          </span>
                        )}
                      </div>
                    );
                  })}

                  {/* End-of-river Quick Add Card */}
                  <div
                    style={{ gridColumn: visibleRecords.length + 1, gridRow: 2 }}
                    className="relative z-10 flex items-center justify-center"
                  >
                    <button
                      type="button"
                      onClick={openCreate}
                      aria-label="新增轨迹记录"
                      className="group inline-flex cursor-pointer items-center gap-2 rounded-2xl border border-dashed border-[#5EEAD4] bg-white/95 px-4 py-3 text-xs font-bold text-[#0F766E] shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:border-[#0D9488] hover:bg-[#F0FDFA] hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488]/40"
                    >
                      <span className="flex size-7 items-center justify-center rounded-lg bg-[#0D9488] text-white transition-transform duration-200 group-hover:scale-105">
                        <Plus className="size-4" strokeWidth={2.4} />
                      </span>
                      <span>写下新节点</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </main>
      </div>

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
              className="w-full max-w-2xl overflow-hidden rounded-3xl border border-[#CCFBF1] bg-white shadow-2xl"
              initial={{ opacity: 0, y: 16, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 16, scale: 0.98 }}
              transition={{ duration: 0.18 }}
              onMouseDown={(event) => event.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-slate-100 bg-[#F0FDFA]/60 px-6 py-4">
                <div className="flex items-center gap-2.5">
                  <span className="flex size-9 items-center justify-center rounded-xl bg-[#0D9488] text-white">
                    <Calendar className="size-4.5" />
                  </span>
                  <div>
                    <h2 id="timeline-editor-title" className="text-lg font-black text-[#134E4A]">
                      {editingId ? '编辑轨迹记录' : '新增轨迹记录'}
                    </h2>
                    <p className="text-xs font-medium text-[#475569]">
                      保存后所有设备实时同步到团队时间线
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={closeEditor}
                  aria-label="关闭弹窗"
                  className="cursor-pointer rounded-xl p-2 text-slate-400 transition-colors hover:bg-white hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488]/40"
                >
                  <X className="size-5" />
                </button>
              </div>

              <div className="space-y-4 p-6">
                <div className="grid gap-4 md:grid-cols-[190px_1fr]">
                  <label className="block text-xs font-bold text-[#334155]">
                    发生时间 <span className="text-red-500">*</span>
                    <input
                      type="month"
                      value={draft.date}
                      onChange={(event) => {
                        setDraft({ ...draft, date: event.target.value });
                        if (editorError) setEditorError('');
                      }}
                      className="mt-1.5 h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm font-bold text-slate-900 tabular-nums outline-none transition-colors focus:border-[#0D9488] focus:bg-white focus:ring-2 focus:ring-[#0D9488]/20"
                    />
                  </label>
                  <label className="block text-xs font-bold text-[#334155]">
                    事件名称 <span className="text-red-500">*</span>
                    <input
                      autoFocus
                      value={draft.title}
                      onChange={(event) => {
                        setDraft({ ...draft, title: event.target.value });
                        if (editorError) setEditorError('');
                      }}
                      placeholder="例如：第一次遇到增长瓶颈"
                      className="mt-1.5 h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm font-bold text-slate-900 outline-none transition-colors focus:border-[#0D9488] focus:bg-white focus:ring-2 focus:ring-[#0D9488]/20"
                    />
                  </label>
                </div>

                <label className="block text-xs font-bold text-[#334155]">
                  发生了什么
                  <textarea
                    value={draft.content}
                    onChange={(event) => setDraft({ ...draft, content: event.target.value })}
                    placeholder="记录事情的经过、当时的判断和阶段成果"
                    rows={4}
                    className="mt-1.5 w-full resize-y rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-medium leading-6 text-slate-900 outline-none transition-colors focus:border-[#0D9488] focus:bg-white focus:ring-2 focus:ring-[#0D9488]/20"
                  />
                </label>

                <label className="block text-xs font-bold text-[#9A3412]">
                  困难 / 思考（可选）
                  <textarea
                    value={draft.challenge}
                    onChange={(event) => setDraft({ ...draft, challenge: event.target.value })}
                    placeholder="遇到了什么困难？后来怎样解决或沉淀？"
                    rows={3}
                    className="mt-1.5 w-full resize-y rounded-xl border border-[#FED7AA] bg-[#FFF7ED]/50 px-3.5 py-2.5 text-sm font-medium leading-6 text-slate-900 outline-none transition-colors focus:border-[#EA580C] focus:bg-white focus:ring-2 focus:ring-[#EA580C]/20"
                  />
                </label>

                {editorError && (
                  <div
                    role="alert"
                    className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-bold text-red-600"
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
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold text-red-500 transition-colors hover:bg-red-50 hover:text-red-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400/40 disabled:opacity-50"
                    >
                      <Trash2 className="size-3.5" />
                      {isDeleting ? '正在删除...' : '删除此条记录'}
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={closeEditor}
                    disabled={isSaving || isDeleting}
                    className="h-10 cursor-pointer rounded-xl border border-slate-200 bg-white px-4 text-xs font-bold text-slate-600 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488]/40 disabled:opacity-50"
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    onClick={() => void saveRecord()}
                    disabled={isSaving || isDeleting}
                    className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-xl bg-[#0D9488] px-5 text-xs font-bold text-white shadow-xs transition-colors hover:bg-[#0F766E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9488]/40 focus-visible:ring-offset-1 disabled:opacity-60"
                  >
                    <Save className="size-4" />
                    {isSaving ? '保存中...' : '保存记录'}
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
