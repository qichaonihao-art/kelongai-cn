import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useScroll } from 'motion/react';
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
import ModuleTopBar from '@/src/components/ModuleTopBar';
import type { ModuleId } from '@/src/components/ModuleQuickNav';
import './team-timeline.css';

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
const AUTO_SCROLL_SPEED_PX_PER_SEC = 22;

interface YearTheme {
  textGradient: string;
  dotBg: string;
  ringBorder: string;
  ringGlow: string;
  divider: string;
  pill: string;
  dateBadge: string;
  dateIcon: string;
  accentBar: string;
  navActive: string;
  challengeBorder: string;
  challengeTitle: string;
}

// 6 组高辨识度、相邻色相明显拉开的高级章节色（全部适配冰川浅蓝白画布）
const YEAR_THEMES: YearTheme[] = [
  {
    textGradient: 'from-[#102945] via-[#1d4ed8] to-[#0284c7]',
    dotBg: 'bg-blue-600',
    ringBorder: 'border-blue-600',
    ringGlow: 'shadow-[0_0_0_4px_rgba(37,99,235,0.16)]',
    divider: 'from-blue-400/55 via-blue-200/40 to-transparent',
    pill: 'border-blue-200/90 bg-blue-50/90 text-blue-700',
    dateBadge: 'bg-blue-50/90 text-blue-700 ring-blue-200/80',
    dateIcon: 'text-blue-500',
    accentBar: 'from-sky-400 to-blue-700',
    navActive: 'bg-blue-50 text-blue-700 ring-1 ring-blue-200/80',
    challengeBorder: 'border-l-blue-600',
    challengeTitle: 'text-blue-700',
  },
  {
    textGradient: 'from-[#064e3b] via-[#059669] to-[#0d9488]',
    dotBg: 'bg-emerald-600',
    ringBorder: 'border-emerald-600',
    ringGlow: 'shadow-[0_0_0_4px_rgba(5,150,105,0.16)]',
    divider: 'from-emerald-400/55 via-emerald-200/40 to-transparent',
    pill: 'border-emerald-200/90 bg-emerald-50/90 text-emerald-700',
    dateBadge: 'bg-emerald-50/90 text-emerald-700 ring-emerald-200/80',
    dateIcon: 'text-emerald-500',
    accentBar: 'from-teal-400 to-emerald-600',
    navActive: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/80',
    challengeBorder: 'border-l-emerald-600',
    challengeTitle: 'text-emerald-700',
  },
  {
    textGradient: 'from-[#7c2d12] via-[#d97706] to-[#ea580c]',
    dotBg: 'bg-amber-600',
    ringBorder: 'border-amber-600',
    ringGlow: 'shadow-[0_0_0_4px_rgba(217,119,6,0.16)]',
    divider: 'from-amber-400/55 via-amber-200/40 to-transparent',
    pill: 'border-amber-200/90 bg-amber-50/90 text-amber-800',
    dateBadge: 'bg-amber-50/90 text-amber-800 ring-amber-200/80',
    dateIcon: 'text-amber-600',
    accentBar: 'from-amber-400 to-orange-600',
    navActive: 'bg-amber-50 text-amber-800 ring-1 ring-amber-200/80',
    challengeBorder: 'border-l-amber-600',
    challengeTitle: 'text-amber-800',
  },
  {
    textGradient: 'from-[#3b0764] via-[#7c3aed] to-[#4f46e5]',
    dotBg: 'bg-violet-600',
    ringBorder: 'border-violet-600',
    ringGlow: 'shadow-[0_0_0_4px_rgba(124,58,237,0.16)]',
    divider: 'from-violet-400/55 via-violet-200/40 to-transparent',
    pill: 'border-violet-200/90 bg-violet-50/90 text-violet-700',
    dateBadge: 'bg-violet-50/90 text-violet-700 ring-violet-200/80',
    dateIcon: 'text-violet-500',
    accentBar: 'from-purple-400 to-violet-700',
    navActive: 'bg-violet-50 text-violet-700 ring-1 ring-violet-200/80',
    challengeBorder: 'border-l-violet-600',
    challengeTitle: 'text-violet-700',
  },
  {
    textGradient: 'from-[#881337] via-[#e11d48] to-[#db2777]',
    dotBg: 'bg-rose-600',
    ringBorder: 'border-rose-600',
    ringGlow: 'shadow-[0_0_0_4px_rgba(225,29,72,0.16)]',
    divider: 'from-rose-400/55 via-rose-200/40 to-transparent',
    pill: 'border-rose-200/90 bg-rose-50/90 text-rose-700',
    dateBadge: 'bg-rose-50/90 text-rose-700 ring-rose-200/80',
    dateIcon: 'text-rose-500',
    accentBar: 'from-pink-400 to-rose-600',
    navActive: 'bg-rose-50 text-rose-700 ring-1 ring-rose-200/80',
    challengeBorder: 'border-l-rose-600',
    challengeTitle: 'text-rose-700',
  },
  {
    textGradient: 'from-[#164e63] via-[#0891b2] to-[#0369a1]',
    dotBg: 'bg-cyan-600',
    ringBorder: 'border-cyan-600',
    ringGlow: 'shadow-[0_0_0_4px_rgba(8,145,178,0.16)]',
    divider: 'from-cyan-400/55 via-cyan-200/40 to-transparent',
    pill: 'border-cyan-200/90 bg-cyan-50/90 text-cyan-800',
    dateBadge: 'bg-cyan-50/90 text-cyan-800 ring-cyan-200/80',
    dateIcon: 'text-cyan-600',
    accentBar: 'from-cyan-400 to-sky-700',
    navActive: 'bg-cyan-50 text-cyan-800 ring-1 ring-cyan-200/80',
    challengeBorder: 'border-l-cyan-600',
    challengeTitle: 'text-cyan-800',
  },
];

function getYearTheme(year: string, allYearsAsc: string[]): YearTheme {
  const idx = allYearsAsc.indexOf(year);
  const safeIndex = idx >= 0 ? idx : Math.abs(Number(year) || 0);
  return YEAR_THEMES[safeIndex % YEAR_THEMES.length];
}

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
        <span className="rounded bg-amber-50 px-1 font-bold text-amber-700 ring-1 ring-amber-200/80">天塌了</span>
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
  allYearsAsc,
  onEdit,
  onCreate,
}: {
  groupedByYear: { year: string; items: TimelineRecord[] }[];
  allYearsAsc: string[];
  onEdit: (record: TimelineRecord) => void;
  onCreate: () => void;
}) {
  const trackRef = useRef<HTMLDivElement>(null);

  // 1:1 刚性贴合页面滚动，去掉弹簧滞后和晃动光球，阅读更稳不发晕
  const { scrollYProgress } = useScroll({
    target: trackRef,
    offset: ['start 25%', 'end 85%'],
  });

  return (
    <div ref={trackRef} className="relative pl-7 sm:pl-16">
      {/* 贯穿所有年份的唯一连续冰川主干轨道 */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute bottom-16 left-[10px] top-4 w-[2px] rounded-full bg-blue-200/80 sm:left-[48px]"
      >
        {/* 已走过的安静冰川蓝进度线（无弹跳、1:1 平滑点亮） */}
        <motion.div
          className="h-full w-full origin-top rounded-full bg-gradient-to-b from-sky-300 via-blue-500 to-[#104ac1]"
          style={{ scaleY: scrollYProgress }}
        />
      </div>

      <div className="space-y-14">
        {groupedByYear.map((group) => {
          const theme = getYearTheme(group.year, allYearsAsc);
          return (
            <section key={group.year} aria-label={`${group.year}年轨迹`}>
              {/* 年份里程碑章节头：专属色超大年份数字 + 渐隐章节分割线，年份隔离感鲜明 */}
              <div className="relative mb-6 flex items-center gap-4">
                <span
                  aria-hidden="true"
                  className={cn(
                    'absolute -left-[25px] top-1/2 z-10 flex size-4 -translate-y-1/2 items-center justify-center rounded-full border-2 bg-white sm:-left-[23px]',
                    theme.ringBorder,
                    theme.ringGlow,
                  )}
                >
                  <span className={cn('size-1.5 rounded-full', theme.dotBg)} />
                </span>
                <span
                  className={cn(
                    'bg-gradient-to-r bg-clip-text font-mono text-4xl font-black leading-none tracking-[-0.04em] text-transparent tabular-nums sm:text-5xl',
                    theme.textGradient,
                  )}
                >
                  {group.year}
                </span>
                <span className={cn('h-[2px] flex-1 rounded-full bg-gradient-to-r', theme.divider)} />
                <span
                  className={cn(
                    'rounded-full border px-3 py-1 font-mono text-xs font-semibold shadow-2xs tabular-nums',
                    theme.pill,
                  )}
                >
                  {group.items.length} 条记录
                </span>
              </div>

              {/* 该年份下的里程碑卡片列表 */}
              <div className="space-y-5">
                {group.items.map((record) => (
                  <article key={record.id} className="group relative">
                    {/* 左侧月份刻度（桌面端，紧凑对齐不浪费宽度） */}
                    <div className="pointer-events-none absolute -left-16 top-6 hidden w-10 text-right font-mono text-xs font-bold text-[#506985]/70 tabular-nums transition-colors duration-200 group-hover:text-[#102945] sm:block">
                      {formatMonthOnly(record.date)}
                    </div>

                    {/* 主干线上的轻量节点刻点（呼应所属年份专属色） */}
                    <span
                      aria-hidden="true"
                      className={cn(
                        'absolute -left-[22px] top-[27px] z-10 size-2.5 rounded-full border-2 bg-white transition-all duration-200 group-hover:scale-125 sm:-left-[20px]',
                        theme.ringBorder,
                      )}
                    />

                    {/* 沉稳有物理立体层次的纯白玻璃里程碑卡片 */}
                    <div
                      onDoubleClick={() => onEdit(record)}
                      className="tl-milestone-card relative overflow-hidden rounded-[20px] p-5 transition-all duration-200 hover:-translate-y-0.5 sm:px-7 sm:py-6"
                    >
                      {/* 左侧专属年份色立体强调条（悬停显现） */}
                      <span
                        aria-hidden="true"
                        className={cn(
                          'pointer-events-none absolute inset-y-4 left-0 w-[3px] rounded-r-full bg-gradient-to-b opacity-0 transition-opacity duration-200 group-hover:opacity-100',
                          theme.accentBar,
                        )}
                      />

                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={cn(
                                'inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold ring-1 tabular-nums',
                                theme.dateBadge,
                              )}
                            >
                              <Calendar className={cn('size-3', theme.dateIcon)} />
                              {formatDate(record.date)}
                            </span>
                          </div>
                          <h2 className="mt-2.5 text-lg font-bold leading-snug tracking-[-0.02em] text-[#102945]">
                            {highlightTeamPhrase(record.title)}
                          </h2>
                        </div>

                        <button
                          type="button"
                          onClick={() => onEdit(record)}
                          title={`编辑“${record.title}”`}
                          aria-label={`编辑${record.title}`}
                          className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-transparent text-slate-400 transition-colors hover:border-blue-200 hover:bg-blue-50 hover:text-[#105ec6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600/30"
                        >
                          <Pencil className="size-3.5" />
                        </button>
                      </div>

                      <p className="mt-3 whitespace-pre-wrap break-words text-[15px] leading-8 text-[#324f70]">
                        {record.content ? highlightTeamPhrase(record.content) : '暂无详细记录'}
                      </p>

                      {record.challenge && (
                        <div className={cn('tl-challenge-box mt-4 rounded-xl px-4 py-3 text-[13px] leading-7 text-[#102945]', theme.challengeBorder)}>
                          <div className={cn('mb-1 flex items-center gap-1.5 font-bold', theme.challengeTitle)}>
                            <Lightbulb className="size-3.5 shrink-0" />
                            <span>困难 / 思考</span>
                          </div>
                          <p className="whitespace-pre-wrap break-words font-medium text-[#244162]">
                            {highlightTeamPhrase(record.challenge)}
                          </p>
                        </div>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            </section>
          );
        })}

        {/* 底部快捷新增入口 */}
        <div className="pt-2">
          <button
            type="button"
            onClick={onCreate}
            className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-[20px] border border-dashed border-blue-300/90 bg-white/80 py-4 text-xs font-semibold text-[#105ec6] shadow-[0_2px_8px_-4px_rgba(24,98,186,0.14)] backdrop-blur-sm transition-all hover:-translate-y-0.5 hover:border-blue-500 hover:bg-white hover:shadow-[0_12px_26px_-14px_rgba(24,98,186,0.28)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600/30"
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

  const allYearsAsc = useMemo(() => {
    const set = new Set<string>();
    for (const item of records) {
      const y = getYear(item.date);
      if (/^\d{4}$/.test(y)) set.add(y);
    }
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [records]);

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
    <div className="team-timeline-v2 flex min-h-screen flex-col">
      {/* Unified Glacier Blue 2.0 Two-Tier Sticky Top Bar */}
      <ModuleTopBar
        current="timeline"
        onBack={onBack}
        onNavigate={onNavigate}
        subLeft={
          <>
            {!isLoading && visibleRecords.length > 0 && (
              <button
                type="button"
                data-auto-scroll-toggle="true"
                onClick={toggleAutoScroll}
                title={isAutoScrolling ? '正在自动下滑浏览，点击任意处可暂停' : '重新开启自动下滑浏览'}
                className={cn('glacier-bar-btn', isAutoScrolling && 'glacier-bar-btn-tint')}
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
              className="glacier-bar-btn"
            >
              <ArrowDownUp className="size-3.5" />
              <span>{sortOrder === 'asc' ? '最早在前' : '最新在前'}</span>
            </button>
          </>
        }
        subRight={
          <button
            type="button"
            onClick={openCreate}
            className="tl-primary-btn inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600/40"
          >
            <Plus className="size-3.5" strokeWidth={2.5} />
            新增轨迹
          </button>
        }
      />

      <main className="mx-auto w-full max-w-[84rem] flex-1 px-4 pb-28 pt-7 md:px-8">
        {/* Glacier Blue 2.0 Editorial Hero Header */}
        <section className="border-b border-blue-900/[0.08] pb-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <div className="inline-flex items-center gap-2 rounded-full border border-white/95 bg-white/80 px-3 py-1 text-[11px] font-semibold tracking-wider text-[#105ec6] shadow-2xs ring-1 ring-blue-100/90 backdrop-blur-sm">
                <Compass className="size-3.5 text-blue-600" />
                <span>团队轨迹 · MILESTONES</span>
              </div>
              <h1 className="mt-3 text-2xl font-bold tracking-[-0.03em] text-[#102945] sm:text-3xl">
                时间是一条河，经过的地方都会留下痕迹
              </h1>
              <p className="mt-1.5 text-sm text-[#506985]">
                从起点一路走到现在，记录团队每一年的关键选择、踩过的坑与阶段突破。
              </p>
            </div>

            {records.length > 0 && (
              <div className="tl-hero-stat flex shrink-0 items-center gap-4 rounded-2xl px-5 py-3">
                <div>
                  <div className="text-[11px] font-medium text-blue-100/90">记录节点</div>
                  <div className="font-mono text-xl font-bold text-white tabular-nums">{records.length}</div>
                </div>
                <span className="h-8 w-px bg-white/25" />
                <div>
                  <div className="text-[11px] font-medium text-blue-100/90">时间跨度</div>
                  <div className="font-mono text-xs font-semibold text-white tabular-nums">{dateSpanLabel}</div>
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
                  'h-8 cursor-pointer rounded-full border px-3 text-xs font-semibold transition-all',
                  selectedYear === 'all'
                    ? 'tl-primary-btn'
                    : 'border-white/90 bg-white/85 text-[#324f70] ring-1 ring-blue-100 hover:bg-white hover:text-[#105ec6]',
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
                    'h-8 cursor-pointer rounded-full border px-3 font-mono text-xs font-semibold tabular-nums transition-all',
                    selectedYear === year
                      ? 'tl-primary-btn'
                      : 'border-white/90 bg-white/85 text-[#324f70] ring-1 ring-blue-100 hover:bg-white hover:text-[#105ec6]',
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
            className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50/90 px-4 py-3 text-sm font-medium text-rose-700 shadow-xs"
          >
            <div className="flex items-center gap-2">
              <AlertCircle className="size-4 shrink-0" />
              <span>{pageError}</span>
            </div>
            <button
              type="button"
              onClick={() => void loadTimeline()}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 ring-1 ring-rose-200 transition-colors hover:bg-rose-50"
            >
              <RefreshCw className="size-3.5" />
              重新读取
            </button>
          </div>
        )}

        {/* Main Content Grid: Compact Sticky Year Index (Left) + Wide Glacier Timeline (Right) */}
        <div className="mt-8 grid items-start gap-6 lg:grid-cols-[140px_minmax(0,1fr)]">
          {/* Desktop Sticky Year Navigation */}
          <aside className="sticky top-28 hidden lg:block">
            <div className="tl-glass-panel rounded-2xl p-3">
              <div className="px-2.5 pb-2 text-[11px] font-semibold tracking-wider text-[#506985]">年份目录</div>
              <nav className="space-y-1" aria-label="年份筛选">
                <button
                  type="button"
                  aria-pressed={selectedYear === 'all'}
                  onClick={() => setSelectedYear('all')}
                  className={cn(
                    'flex w-full cursor-pointer items-center justify-between rounded-xl px-2.5 py-2 text-xs font-semibold transition-colors',
                    selectedYear === 'all'
                      ? 'bg-[#eff6ff] text-[#105ec6] ring-1 ring-blue-200/80'
                      : 'text-[#324f70] hover:bg-blue-50/60 hover:text-[#102945]',
                  )}
                >
                  <span>全部年份</span>
                  <span className="font-mono text-[11px] opacity-75 tabular-nums">{records.length}</span>
                </button>
                {yearStats.map(({ year, count }) => {
                  const active = selectedYear === year;
                  const theme = getYearTheme(year, allYearsAsc);
                  return (
                    <button
                      key={year}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setSelectedYear(year)}
                      className={cn(
                        'flex w-full cursor-pointer items-center justify-between rounded-xl px-2.5 py-2 font-mono text-xs font-semibold tabular-nums transition-colors',
                        active
                          ? theme.navActive
                          : 'text-[#324f70] hover:bg-blue-50/60 hover:text-[#102945]',
                      )}
                    >
                      <span className="inline-flex items-center gap-2">
                        <span className={cn('size-2 shrink-0 rounded-full', theme.dotBg)} aria-hidden="true" />
                        <span>{year} 年</span>
                      </span>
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
              <div className="tl-glass-panel flex flex-col items-center justify-center rounded-[22px] py-20 text-center">
                <RefreshCw className="size-6 animate-spin text-[#2563eb] motion-reduce:animate-none" />
                <p className="mt-3 text-sm font-medium text-[#506985]">正在读取团队时间线…</p>
              </div>
            ) : visibleRecords.length === 0 ? (
              <div className="tl-glass-panel rounded-[22px] border-dashed px-6 py-16 text-center">
                <span className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-blue-50 text-[#2563eb] ring-1 ring-blue-100">
                  <Sparkles className="size-5" />
                </span>
                <h2 className="mt-4 text-base font-bold text-[#102945]">
                  {selectedYear === 'all' ? '还没有写下团队轨迹' : `${selectedYear}年还没有记录`}
                </h2>
                <p className="mx-auto mt-1.5 max-w-sm text-xs leading-6 text-[#506985]">
                  把团队的关键选择、踩过的坑和突破时刻留在这里，供随时复盘。
                </p>
                <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={openCreate}
                    className="tl-primary-btn inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-full px-5 text-xs font-semibold transition-all"
                  >
                    <Plus className="size-4" />
                    记录第一个重要时刻
                  </button>
                  {selectedYear !== 'all' && (
                    <button
                      type="button"
                      onClick={() => setSelectedYear('all')}
                      className="inline-flex h-10 cursor-pointer items-center rounded-full border border-blue-200 bg-white px-4 text-xs font-semibold text-[#324f70] transition-colors hover:bg-blue-50/50"
                    >
                      查看全部年份
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <ContinuousTimelineTrack
                groupedByYear={groupedByYear}
                allYearsAsc={allYearsAsc}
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
            <div className="inline-flex items-center gap-2 rounded-full border border-white/95 bg-white/90 px-4 py-2 text-xs font-medium text-[#102945] shadow-[0_10px_28px_-10px_rgba(23,78,203,0.26),0_0_0_1px_rgba(191,219,254,0.85)] backdrop-blur-md">
              <ArrowDown className="size-3.5 text-[#2563eb]" />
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
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#0c1d36]/42 p-4 backdrop-blur-xs"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onMouseDown={closeEditor}
          >
            <motion.div
              className="w-full max-w-2xl overflow-hidden rounded-[24px] border border-white/95 bg-white/96 shadow-[0_24px_60px_-18px_rgba(16,74,193,0.28),0_0_0_1px_rgba(191,219,254,0.85)] backdrop-blur-xl"
              initial={{ opacity: 0, y: 16, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 16, scale: 0.98 }}
              transition={{ duration: 0.18 }}
              onMouseDown={(event) => event.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-blue-100/90 bg-gradient-to-r from-[#eff6ff]/90 to-[#f8fbff]/90 px-6 py-4">
                <div className="flex items-center gap-3">
                  <span className="flex size-9 items-center justify-center rounded-xl bg-gradient-to-br from-[#3b82f6] to-[#1d4ed8] text-white shadow-[0_6px_14px_-6px_rgba(37,99,235,0.6)]">
                    <Calendar className="size-4" />
                  </span>
                  <div>
                    <h2 id="timeline-editor-title" className="text-base font-bold text-[#102945]">
                      {editingId ? '编辑轨迹记录' : '新增轨迹记录'}
                    </h2>
                    <p className="text-xs text-[#506985]">保存后所有设备实时同步到团队时间线</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={closeEditor}
                  aria-label="关闭弹窗"
                  className="cursor-pointer rounded-xl p-2 text-slate-400 transition-colors hover:bg-blue-50 hover:text-[#105ec6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600/30"
                >
                  <X className="size-5" />
                </button>
              </div>

              <div className="space-y-4 p-6">
                <div className="grid gap-4 md:grid-cols-[190px_1fr]">
                  <label className="block text-xs font-semibold text-[#324f70]">
                    发生时间 <span className="text-rose-500">*</span>
                    <input
                      type="month"
                      value={draft.date}
                      onChange={(event) => {
                        setDraft({ ...draft, date: event.target.value });
                        if (editorError) setEditorError('');
                      }}
                      className="mt-1.5 h-10 w-full rounded-xl border border-blue-100 bg-[#f6faff] px-3.5 text-sm font-semibold text-[#102945] tabular-nums outline-none transition-colors focus:border-[#2563eb] focus:bg-white focus:ring-4 focus:ring-blue-600/10"
                    />
                  </label>
                  <label className="block text-xs font-semibold text-[#324f70]">
                    事件名称 <span className="text-rose-500">*</span>
                    <input
                      autoFocus
                      value={draft.title}
                      onChange={(event) => {
                        setDraft({ ...draft, title: event.target.value });
                        if (editorError) setEditorError('');
                      }}
                      placeholder="例如：第一次遇到增长瓶颈"
                      className="mt-1.5 h-10 w-full rounded-xl border border-blue-100 bg-[#f6faff] px-3.5 text-sm font-semibold text-[#102945] outline-none transition-colors focus:border-[#2563eb] focus:bg-white focus:ring-4 focus:ring-blue-600/10"
                    />
                  </label>
                </div>

                <label className="block text-xs font-semibold text-[#324f70]">
                  发生了什么
                  <textarea
                    value={draft.content}
                    onChange={(event) => setDraft({ ...draft, content: event.target.value })}
                    placeholder="记录事情的经过、当时的判断和阶段成果"
                    rows={4}
                    className="mt-1.5 w-full resize-y rounded-xl border border-blue-100 bg-[#f6faff] px-3.5 py-2.5 text-sm leading-6 text-[#102945] outline-none transition-colors focus:border-[#2563eb] focus:bg-white focus:ring-4 focus:ring-blue-600/10"
                  />
                </label>

                <label className="block text-xs font-semibold text-[#105ec6]">
                  困难 / 思考（可选）
                  <textarea
                    value={draft.challenge}
                    onChange={(event) => setDraft({ ...draft, challenge: event.target.value })}
                    placeholder="遇到了什么困难？后来怎样解决或沉淀？"
                    rows={3}
                    className="mt-1.5 w-full resize-y rounded-xl border border-blue-200/80 bg-[#eff6ff]/65 px-3.5 py-2.5 text-sm leading-6 text-[#102945] outline-none transition-colors focus:border-[#2563eb] focus:bg-white focus:ring-4 focus:ring-blue-600/10"
                  />
                </label>

                {editorError && (
                  <div
                    role="alert"
                    className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-600"
                  >
                    <AlertCircle className="size-4 shrink-0" />
                    <span>{editorError}</span>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-blue-100/90 bg-[#f7fbff] px-6 py-4">
                <div>
                  {editingId && (
                    <button
                      type="button"
                      onClick={() => void deleteEditingRecord()}
                      disabled={isSaving || isDeleting}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-rose-600 transition-colors hover:bg-rose-50 disabled:opacity-50"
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
                    className="h-9 cursor-pointer rounded-full border border-blue-200/90 bg-white px-4 text-xs font-semibold text-[#324f70] transition-colors hover:bg-blue-50/50 disabled:opacity-50"
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    onClick={() => void saveRecord()}
                    disabled={isSaving || isDeleting}
                    className="tl-primary-btn inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-5 text-xs font-semibold transition-all disabled:opacity-60"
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
