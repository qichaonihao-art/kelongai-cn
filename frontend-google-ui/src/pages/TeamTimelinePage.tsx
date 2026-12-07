import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useScroll, useSpring, useTransform } from 'motion/react';
import {
  AlertCircle,
  ArrowDown,
  ArrowDownUp,
  Calendar,
  Compass,
  Lightbulb,
  Pause,
  Pencil,
  Play,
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
const AUTO_SCROLL_SPEED_PX_PER_SEC = 44;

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
        <span className="rounded bg-amber-50 px-1 font-bold text-amber-700 ring-1 ring-amber-200/70">天塌了</span>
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

function sortRecords(records: TimelineRecord[], order: 'asc' | 'desc' = 'asc') {
  return [...records].sort((a, b) => {
    const cmp = a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt);
    return order === 'desc' ? -cmp : cmp;
  });
}

function ContinuousTimelineTrack({
  groupedByYear,
  onEdit,
  onCreate,
}: {
  groupedByYear: { year: string; items: TimelineRecord[] }[];
  onEdit: (record: TimelineRecord) => void;
  onCreate: () => void;
}) {
  const trackRef = useRef<HTMLDivElement>(null);

  // 单一全局进度：从整个时间轴最顶部一路连贯滑向最底部，与自动下滑完全同频
  const { scrollYProgress } = useScroll({
    target: trackRef,
    offset: ['start 22%', 'end 82%'],
  });

  const smoothProgress = useSpring(scrollYProgress, {
    stiffness: 140,
    damping: 26,
    mass: 0.3,
  });

  const headTop = useTransform(smoothProgress, (v) => `${Math.max(0, Math.min(100, v * 100))}%`);

  return (
    <div ref={trackRef} className="relative pl-8 sm:pl-24">
      {/* 贯穿所有年份的唯一连续主干轨道 */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute bottom-16 left-[11px] top-4 w-[2px] rounded-full bg-emerald-200/80 sm:left-[76px]"
      >
        {/* 已走过的连续翡翠绿进度线 */}
        <motion.div
          className="h-full w-full origin-top rounded-full bg-gradient-to-b from-emerald-300 via-emerald-500 to-emerald-600"
          style={{ scaleY: smoothProgress }}
        />

        {/* 唯一的向下流动指引箭头（同步页面滚动方向，绝不反复横跳） */}
        <motion.div
          className="absolute left-1/2 -translate-x-1/2 -translate-y-1/2 z-20 flex size-6 items-center justify-center rounded-full border-2 border-white bg-emerald-600 text-white shadow-[0_4px_12px_rgba(5,150,105,0.42)]"
          style={{ top: headTop }}
        >
          <ArrowDown className="size-3" strokeWidth={2.75} />
        </motion.div>
      </div>

      <div className="space-y-10">
        {groupedByYear.map((group) => (
          <section key={group.year} aria-label={`${group.year}年轨迹`}>
            {/* 年份里程碑章节头：直接锚定在连续主干线上 */}
            <div className="relative mb-5 flex items-center gap-3">
              <span
                aria-hidden="true"
                className="absolute -left-[27px] top-1/2 z-10 flex size-3.5 -translate-y-1/2 items-center justify-center rounded-full border-2 border-emerald-600 bg-[#F3F8F5] sm:-left-[26px]"
              >
                <span className="size-1.5 rounded-full bg-emerald-600" />
              </span>
              <span className="font-mono text-2xl font-bold tracking-tight text-[#0C2920] tabular-nums">
                {group.year}
              </span>
              <span className="h-px flex-1 bg-emerald-900/10" />
              <span className="rounded-full border border-emerald-200/80 bg-white/90 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-emerald-700 shadow-2xs tabular-nums">
                {group.items.length} 条记录
              </span>
            </div>

            {/* 该年份下的里程碑卡片列表 */}
            <div className="space-y-5">
              {group.items.map((record) => (
                <article key={record.id} className="group relative">
                  {/* 左侧月份刻度（桌面端） */}
                  <div className="pointer-events-none absolute -left-24 top-6 hidden w-14 text-right font-mono text-xs font-bold text-emerald-900/45 tabular-nums transition-colors duration-200 group-hover:text-emerald-700 sm:block">
                    {formatMonthOnly(record.date)}
                  </div>

                  {/* 主干线上的轻量节点刻点 */}
                  <span
                    aria-hidden="true"
                    className="absolute -left-[25px] top-[27px] z-10 size-2.5 rounded-full border-2 border-emerald-500 bg-white transition-all duration-200 group-hover:scale-125 group-hover:border-emerald-700 group-hover:bg-emerald-600 sm:-left-[24px]"
                  />

                  {/* 沉稳有物理立体层次的里程碑卡片（无花哨旋转流光） */}
                  <div
                    onDoubleClick={() => onEdit(record)}
                    className="relative overflow-hidden rounded-[20px] border border-emerald-950/[0.08] bg-white p-5 shadow-[0_1px_0_rgba(255,255,255,0.9)_inset,0_2px_4px_rgba(6,78,59,0.04),0_12px_28px_-14px_rgba(6,78,59,0.14)] transition-all duration-200 hover:-translate-y-0.5 hover:border-emerald-300/90 hover:shadow-[0_1px_0_rgba(255,255,255,0.95)_inset,0_6px_14px_-4px_rgba(6,78,59,0.08),0_20px_38px_-16px_rgba(5,150,105,0.20)] sm:p-6"
                  >
                    {/* 左侧极克制的立体绿边强调条（悬停显现） */}
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-y-4 left-0 w-[3px] rounded-r-full bg-emerald-600 opacity-0 transition-opacity duration-200 group-hover:opacity-100"
                    />

                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-800 ring-1 ring-emerald-200/70 tabular-nums">
                            <Calendar className="size-3 text-emerald-600/80" />
                            {formatDate(record.date)}
                          </span>
                        </div>
                        <h2 className="mt-2.5 text-lg font-bold leading-snug tracking-[-0.02em] text-[#0C2920]">
                          {highlightTeamPhrase(record.title)}
                        </h2>
                      </div>

                      <button
                        type="button"
                        onClick={() => onEdit(record)}
                        title={`编辑“${record.title}”`}
                        aria-label={`编辑${record.title}`}
                        className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-transparent text-slate-400 transition-colors hover:border-emerald-200 hover:bg-emerald-50 hover:text-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/30"
                      >
                        <Pencil className="size-3.5" />
                      </button>
                    </div>

                    <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-7 text-slate-600">
                      {record.content ? highlightTeamPhrase(record.content) : '暂无详细记录'}
                    </p>

                    {record.challenge && (
                      <div className="mt-4 rounded-xl border border-emerald-200/60 border-l-[3px] border-l-emerald-600 bg-[#F2FBF7] px-4 py-3 text-xs leading-6 text-emerald-950 shadow-[0_1px_2px_rgba(6,78,59,0.03)]">
                        <div className="mb-1 flex items-center gap-1.5 font-bold text-emerald-800">
                          <Lightbulb className="size-3.5 shrink-0 text-emerald-600" />
                          <span>困难 / 思考</span>
                        </div>
                        <p className="whitespace-pre-wrap break-words font-medium text-emerald-950/85">
                          {highlightTeamPhrase(record.challenge)}
                        </p>
                      </div>
                    )}
                  </div>
                </article>
              ))}
            </div>
          </section>
        ))}

        {/* 底部快捷新增入口 */}
        <div className="pt-2">
          <button
            type="button"
            onClick={onCreate}
            className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-[20px] border border-dashed border-emerald-300/90 bg-white/85 py-4 text-xs font-semibold text-emerald-800/80 shadow-[0_1px_2px_rgba(6,78,59,0.03)] transition-all hover:-translate-y-0.5 hover:border-emerald-500 hover:bg-white hover:text-emerald-700 hover:shadow-[0_10px_24px_-14px_rgba(5,150,105,0.22)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/30"
          >
            <Plus className="size-4" />
            写下新的团队节点
          </button>
        </div>
      </div>
    </div>
  );
}

export default function TeamTimelinePage({ onBack, onNavigate }: TeamTimelinePageProps) {
  const [records, setRecords] = useState<TimelineRecord[]>([]);
  const [selectedYear, setSelectedYear] = useState<string>('all');
  // 默认按时间顺序（最早在前 -> 一路演进到最新），配合进页自动下滑浏览
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');
  const [isAutoScrolling, setIsAutoScrolling] = useState(true);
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

  // 进页自动平滑滚动；鼠标点击任意位置、滚轮、触控或方向键均立即停止
  useEffect(() => {
    if (!isAutoScrolling || isLoading || isEditorOpen || visibleRecords.length === 0) {
      return;
    }

    let rafId = 0;
    let lastTimestamp = 0;
    let currentY = window.scrollY;

    const stopAutoScroll = () => {
      setIsAutoScrolling(false);
    };

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('[data-auto-scroll-toggle="true"]')) return;
      stopAutoScroll();
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'Space', ' ', 'Home', 'End'].includes(event.key)) {
        stopAutoScroll();
      }
    };

    const tick = (timestamp: number) => {
      if (!lastTimestamp) {
        lastTimestamp = timestamp;
        currentY = window.scrollY;
      }
      const deltaSec = Math.min((timestamp - lastTimestamp) / 1000, 0.1);
      lastTimestamp = timestamp;

      const maxScrollY = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
      if (maxScrollY <= 2 || currentY >= maxScrollY - 1) {
        setIsAutoScrolling(false);
        return;
      }

      currentY = Math.min(maxScrollY, currentY + AUTO_SCROLL_SPEED_PX_PER_SEC * deltaSec);
      window.scrollTo(0, currentY);
      rafId = window.requestAnimationFrame(tick);
    };

    const startTimer = window.setTimeout(() => {
      rafId = window.requestAnimationFrame(tick);
    }, 350);

    window.addEventListener('pointerdown', handlePointerDown, { capture: true, passive: true });
    window.addEventListener('wheel', stopAutoScroll, { passive: true });
    window.addEventListener('touchstart', stopAutoScroll, { passive: true });
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.clearTimeout(startTimer);
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('pointerdown', handlePointerDown, { capture: true });
      window.removeEventListener('wheel', stopAutoScroll);
      window.removeEventListener('touchstart', stopAutoScroll);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isAutoScrolling, isLoading, isEditorOpen, visibleRecords.length]);

  const dateSpanLabel = useMemo(() => {
    if (records.length === 0) return '';
    const asc = sortRecords(records, 'asc');
    const first = formatDate(asc[0].date);
    const last = formatDate(asc[asc.length - 1].date);
    return first === last ? first : `${first} — ${last}`;
  }, [records]);

  function toggleAutoScroll() {
    if (isAutoScrolling) {
      setIsAutoScrolling(false);
      return;
    }
    const maxScrollY = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    if (window.scrollY >= maxScrollY - 4) {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
    setIsAutoScrolling(true);
  }

  function openCreate() {
    setIsAutoScrolling(false);
    setEditingId(null);
    const defaultYear = selectedYear !== 'all' ? selectedYear : String(new Date().getFullYear());
    const defaultMonth = String(new Date().getMonth() + 1).padStart(2, '0');
    setDraft({ ...EMPTY_DRAFT, date: `${defaultYear}-${defaultMonth}` });
    setEditorError('');
    setIsEditorOpen(true);
  }

  function openEdit(record: TimelineRecord) {
    setIsAutoScrolling(false);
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
    <div className="flex min-h-screen flex-col bg-[#F3F8F5] bg-[radial-gradient(ellipse_85%_45%_at_50%_-10%,rgba(16,185,129,0.11),transparent)] text-[#0C2920]">
      {/* Unified Sticky Top Navigation */}
      <header className="sticky top-0 z-30 flex min-h-14 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 bg-white/90 px-4 py-2 backdrop-blur-md md:px-6">
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          <HomeBackButton onClick={onBack} />
          <ModuleQuickNav current="timeline" onNavigate={onNavigate} />
        </div>
        <div className="flex items-center gap-2">
          {!isLoading && visibleRecords.length > 0 && (
            <button
              type="button"
              data-auto-scroll-toggle="true"
              onClick={toggleAutoScroll}
              title={isAutoScrolling ? '正在自动下滑浏览，点击任意处可暂停' : '重新开启自动下滑浏览'}
              className={cn(
                'inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/30',
                isAutoScrolling
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100/80'
                  : 'border-slate-200 bg-white text-slate-600 hover:border-emerald-200 hover:bg-emerald-50/50 hover:text-emerald-700',
              )}
            >
              {isAutoScrolling ? (
                <>
                  <Pause className="size-3" />
                  <span>自动浏览中</span>
                </>
              ) : (
                <>
                  <Play className="size-3" />
                  <span>自动浏览</span>
                </>
              )}
            </button>
          )}
          <button
            type="button"
            onClick={() => setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'))}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-600 transition-colors hover:border-emerald-200 hover:bg-emerald-50/50 hover:text-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/30"
          >
            <ArrowDownUp className="size-3.5" />
            <span>{sortOrder === 'asc' ? '最早在前' : '最新在前'}</span>
          </button>
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 text-xs font-semibold text-white shadow-[0_2px_8px_-2px_rgba(5,150,105,0.45)] transition-all hover:bg-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/40"
          >
            <Plus className="size-3.5" strokeWidth={2.5} />
            新增轨迹
          </button>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[68rem] flex-1 px-4 pb-28 pt-8 md:px-6">
        {/* Emerald Swiss Editorial Hero Header */}
        <section className="border-b border-emerald-900/[0.08] pb-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <div className="inline-flex items-center gap-2 rounded-full border border-emerald-200/80 bg-emerald-50/90 px-3 py-1 text-[11px] font-semibold tracking-wider text-emerald-700">
                <Compass className="size-3.5" />
                <span>团队轨迹 · MILESTONES</span>
              </div>
              <h1 className="mt-3 text-2xl font-bold tracking-[-0.03em] text-[#0C2920] sm:text-3xl">
                时间是一条河，经过的地方都会留下痕迹
              </h1>
              <p className="mt-1.5 text-sm text-[#4F6B61]">
                从起点一路走到现在，记录团队每一年的关键选择、踩过的坑与阶段突破。
              </p>
            </div>

            {records.length > 0 && (
              <div className="flex shrink-0 items-center gap-4 rounded-2xl border border-emerald-950/[0.08] bg-white px-4 py-2.5 shadow-[0_1px_0_rgba(255,255,255,0.9)_inset,0_4px_14px_-6px_rgba(6,78,59,0.12)]">
                <div>
                  <div className="text-[11px] font-medium text-[#5B776D]">记录节点</div>
                  <div className="font-mono text-lg font-bold text-emerald-700 tabular-nums">{records.length}</div>
                </div>
                <span className="h-7 w-px bg-emerald-900/10" />
                <div>
                  <div className="text-[11px] font-medium text-[#5B776D]">时间跨度</div>
                  <div className="font-mono text-xs font-semibold text-[#0C2920] tabular-nums">{dateSpanLabel}</div>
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
                    ? 'border-emerald-600 bg-emerald-600 text-white'
                    : 'border-emerald-900/10 bg-white text-slate-600 hover:border-emerald-300',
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
                      ? 'border-emerald-600 bg-emerald-600 text-white'
                      : 'border-emerald-900/10 bg-white text-slate-600 hover:border-emerald-300',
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

        {/* Main Content Grid: Sticky Year Index (Left) + Continuous Vertical Timeline (Right) */}
        <div className="mt-8 grid items-start gap-8 lg:grid-cols-[176px_minmax(0,1fr)]">
          {/* Desktop Sticky Year Navigation */}
          <aside className="sticky top-20 hidden lg:block">
            <div className="rounded-2xl border border-emerald-950/[0.08] bg-white p-3 shadow-[0_1px_0_rgba(255,255,255,0.9)_inset,0_6px_18px_-10px_rgba(6,78,59,0.12)]">
              <div className="px-2.5 pb-2 text-[11px] font-semibold tracking-wider text-[#5B776D]">年份目录</div>
              <nav className="space-y-1" aria-label="年份筛选">
                <button
                  type="button"
                  aria-pressed={selectedYear === 'all'}
                  onClick={() => setSelectedYear('all')}
                  className={cn(
                    'flex w-full cursor-pointer items-center justify-between rounded-xl px-2.5 py-2 text-xs font-semibold transition-colors',
                    selectedYear === 'all'
                      ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/70'
                      : 'text-slate-600 hover:bg-emerald-50/50 hover:text-[#0C2920]',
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
                          ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/70'
                          : 'text-slate-600 hover:bg-emerald-50/50 hover:text-[#0C2920]',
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
              <div className="flex flex-col items-center justify-center rounded-[22px] border border-emerald-950/[0.08] bg-white py-20 text-center shadow-[0_6px_18px_-10px_rgba(6,78,59,0.10)]">
                <RefreshCw className="size-6 animate-spin text-emerald-600 motion-reduce:animate-none" />
                <p className="mt-3 text-sm font-medium text-[#5B776D]">正在读取团队时间线…</p>
              </div>
            ) : visibleRecords.length === 0 ? (
              <div className="rounded-[22px] border border-dashed border-emerald-300/80 bg-white/85 px-6 py-16 text-center">
                <span className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600">
                  <Sparkles className="size-5" />
                </span>
                <h2 className="mt-4 text-base font-bold text-[#0C2920]">
                  {selectedYear === 'all' ? '还没有写下团队轨迹' : `${selectedYear}年还没有记录`}
                </h2>
                <p className="mx-auto mt-1.5 max-w-sm text-xs leading-6 text-[#5B776D]">
                  把团队的关键选择、踩过的坑和突破时刻留在这里，供随时复盘。
                </p>
                <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={openCreate}
                    className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-xl bg-emerald-600 px-5 text-xs font-semibold text-white transition-colors hover:bg-emerald-700"
                  >
                    <Plus className="size-4" />
                    记录第一个重要时刻
                  </button>
                  {selectedYear !== 'all' && (
                    <button
                      type="button"
                      onClick={() => setSelectedYear('all')}
                      className="inline-flex h-10 cursor-pointer items-center rounded-xl border border-emerald-200 bg-white px-4 text-xs font-semibold text-slate-600 transition-colors hover:bg-emerald-50/50"
                    >
                      查看全部年份
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <ContinuousTimelineTrack
                groupedByYear={groupedByYear}
                onEdit={openEdit}
                onCreate={openCreate}
              />
            )}
          </div>
        </div>
      </main>

      {/* Subtle Floating Auto-Scroll Hint Pill */}
      <AnimatePresence>
        {isAutoScrolling && !isLoading && !isEditorOpen && visibleRecords.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 12 }}
            transition={{ duration: 0.22 }}
            className="pointer-events-none fixed inset-x-0 bottom-5 z-20 flex justify-center px-4"
          >
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-200/90 bg-white/95 px-4 py-2 text-xs font-medium text-emerald-900 shadow-[0_8px_24px_-10px_rgba(6,78,59,0.24)] backdrop-blur-md">
              <ArrowDown className="size-3.5 text-emerald-600" />
              <span>正在自动浏览团队轨迹 · 点击页面任意处暂停</span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Create / Edit Record Modal */}
      <AnimatePresence>
        {isEditorOpen && (
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="timeline-editor-title"
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#062018]/45 p-4 backdrop-blur-xs"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onMouseDown={closeEditor}
          >
            <motion.div
              className="w-full max-w-2xl overflow-hidden rounded-[24px] border border-emerald-950/[0.08] bg-white shadow-2xl"
              initial={{ opacity: 0, y: 16, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 16, scale: 0.98 }}
              transition={{ duration: 0.18 }}
              onMouseDown={(event) => event.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-emerald-100/80 px-6 py-4">
                <div className="flex items-center gap-3">
                  <span className="flex size-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
                    <Calendar className="size-4" />
                  </span>
                  <div>
                    <h2 id="timeline-editor-title" className="text-base font-bold text-[#0C2920]">
                      {editingId ? '编辑轨迹记录' : '新增轨迹记录'}
                    </h2>
                    <p className="text-xs text-[#5B776D]">保存后所有设备实时同步到团队时间线</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={closeEditor}
                  aria-label="关闭弹窗"
                  className="cursor-pointer rounded-xl p-2 text-slate-400 transition-colors hover:bg-emerald-50 hover:text-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/30"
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
                      className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-[#F7FAF8] px-3.5 text-sm font-semibold text-slate-900 tabular-nums outline-none transition-colors focus:border-emerald-600 focus:bg-white focus:ring-4 focus:ring-emerald-600/10"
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
                      className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-[#F7FAF8] px-3.5 text-sm font-semibold text-slate-900 outline-none transition-colors focus:border-emerald-600 focus:bg-white focus:ring-4 focus:ring-emerald-600/10"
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
                    className="mt-1.5 w-full resize-y rounded-xl border border-slate-200 bg-[#F7FAF8] px-3.5 py-2.5 text-sm leading-6 text-slate-900 outline-none transition-colors focus:border-emerald-600 focus:bg-white focus:ring-4 focus:ring-emerald-600/10"
                  />
                </label>

                <label className="block text-xs font-semibold text-emerald-800">
                  困难 / 思考（可选）
                  <textarea
                    value={draft.challenge}
                    onChange={(event) => setDraft({ ...draft, challenge: event.target.value })}
                    placeholder="遇到了什么困难？后来怎样解决或沉淀？"
                    rows={3}
                    className="mt-1.5 w-full resize-y rounded-xl border border-emerald-200/80 bg-[#ECFDF5]/55 px-3.5 py-2.5 text-sm leading-6 text-slate-900 outline-none transition-colors focus:border-emerald-600 focus:bg-white focus:ring-4 focus:ring-emerald-600/10"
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

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-emerald-100/80 bg-[#F7FAF8] px-6 py-4">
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
                    className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl bg-emerald-600 px-5 text-xs font-semibold text-white shadow-2xs transition-colors hover:bg-emerald-700 disabled:opacity-60"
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
