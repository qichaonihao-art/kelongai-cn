import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { motion, useReducedMotion, useScroll } from 'motion/react';
import { AlertCircle, ArrowDownUp, CalendarDays, Check, Clock3, Lightbulb, Pause, Pencil, Play, Plus, RefreshCw, Save, Trash2, X } from 'lucide-react';
import ModuleQuickNav, { type ModuleId } from '@/src/components/ModuleQuickNav';
import HomeBackButton from '@/src/components/HomeBackButton';
import GlacierDialog from '@/src/components/GlacierDialog';
import '@/src/components/glacier-glass.css';
import './team-timeline.css';

interface TeamTimelinePageProps {
  onBack: () => void;
  onNavigate: (page: ModuleId) => void;
}

interface TimelineDraft {
  date: string;
  title: string;
  content: string;
  challenge: string;
}

interface TimelineRecord extends TimelineDraft {
  id: string;
  createdAt: string;
  updatedAt: string;
}

interface TimelineYear {
  year: string;
  count: number;
  months: { key: string; items: TimelineRecord[] }[];
}

const EMPTY_DRAFT: TimelineDraft = { date: '', title: '', content: '', challenge: '' };
const AUTO_SCROLL_SPEED = 22;
const YEAR = /^\d{4}$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

function getYear(date: string) {
  const year = date.slice(0, 4);
  return YEAR.test(year) ? year : '其他';
}

function formatDate(date: string) {
  const month = date.slice(0, 7);
  return MONTH.test(month) ? `${month.slice(0, 4)} 年 ${Number(month.slice(5))} 月` : date;
}

function currentMonth(year: string) {
  const parts = new Intl.DateTimeFormat('en', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit' }).formatToParts();
  const currentYear = parts.find(part => part.type === 'year')!.value;
  const month = parts.find(part => part.type === 'month')!.value;
  return `${YEAR.test(year) ? year : currentYear}-${month}`;
}

function highlightTeamPhrase(value: string) {
  return value.split('天塌了').map((part, index) => (
    <span key={index}>{index > 0 && <mark>天塌了</mark>}{part}</span>
  ));
}

async function requestTimeline(path: string, init?: RequestInit): Promise<{ records: TimelineRecord[] }> {
  const response = await fetch(path, {
    ...init,
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...init?.headers },
  });
  const json = await response.json().catch(() => null);
  if (!response.ok) throw new Error(json?.error || '时间线操作失败');
  if (!Array.isArray(json?.records)) throw new Error('服务返回的轨迹记录无效，请重新读取');
  return json;
}

function sortRecords(records: TimelineRecord[], newestFirst = false) {
  return [...records].sort((a, b) => {
    const cmp = a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt);
    return newestFirst ? -cmp : cmp;
  });
}

function groupRecords(records: TimelineRecord[]) {
  const years = new Map<string, TimelineYear>();
  for (const record of records) {
    const year = getYear(record.date);
    const month = record.date.slice(0, 7);
    const key = MONTH.test(month) ? month : record.date;
    const group = years.get(year) ?? { year, count: 0, months: [] };
    const lastMonth = group.months.at(-1);
    if (lastMonth?.key === key) lastMonth.items.push(record);
    else group.months.push({ key, items: [record] });
    group.count += 1;
    years.set(year, group);
  }
  return [...years.values()];
}

function TimelineTrack({ years, onEdit }: { years: TimelineYear[]; onEdit: (item: TimelineRecord) => void }) {
  const track = useRef<HTMLDivElement>(null);
  const reducedMotion = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: track, offset: ['start 42%', 'end 85%'] });

  return (
    <div className="timeline-track" ref={track}>
      <div className="timeline-spine" aria-hidden="true">
        {!reducedMotion && <motion.div className="timeline-spine-progress" style={{ scaleY: scrollYProgress }} />}
      </div>
      {years.map(({ year, months, count }) => (
        <section key={year} className="timeline-year" aria-labelledby={`timeline-year-${year}`}>
          <header className="timeline-year-heading">
            <span className="timeline-year-node" aria-hidden="true" />
            <h2 id={`timeline-year-${year}`}>{year}{year !== '其他' && <span>年</span>}</h2>
            <span className="timeline-year-rule" aria-hidden="true" />
            <span className="timeline-year-count">{count} 条记录</span>
          </header>
          {months.map(({ key, items }) => (
            <section key={key} className="timeline-month" aria-label={formatDate(key)}>
              <h3 className="timeline-month-heading">
                <span className="timeline-month-node" aria-hidden="true" />
                {MONTH.test(key) ? <time dateTime={key}>{Number(key.slice(5))}<span>月</span></time> : key}
              </h3>
              <div className="timeline-month-records">
                {items.map(record => (
                  <article key={record.id} className="timeline-record">
                    <header className="timeline-record-heading">
                      <h4>{highlightTeamPhrase(record.title)}</h4>
                      <button type="button" className="timeline-edit" aria-label={`编辑 ${record.title}`} title="编辑记录" onClick={() => onEdit(record)}>
                        <Pencil size={15} aria-hidden="true" />
                      </button>
                    </header>
                    {record.content && <p className="timeline-record-content">{highlightTeamPhrase(record.content)}</p>}
                    {record.challenge && (
                      <div className="timeline-note">
                        <div><Lightbulb size={15} aria-hidden="true" /> 困难与思考</div>
                        <p>{highlightTeamPhrase(record.challenge)}</p>
                      </div>
                    )}
                  </article>
                ))}
              </div>
            </section>
          ))}
        </section>
      ))}
    </div>
  );
}

export default function TeamTimelinePage({ onBack, onNavigate }: TeamTimelinePageProps) {
  const [records, setRecords] = useState<TimelineRecord[]>([]);
  const [selectedYear, setSelectedYear] = useState('all');
  const [newestFirst, setNewestFirst] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState('');
  const [notice, setNotice] = useState('');
  const [editorError, setEditorError] = useState('');
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<TimelineRecord | null>(null);
  const [draft, setDraft] = useState<TimelineDraft>(EMPTY_DRAFT);
  const [pending, setPending] = useState<'save' | 'delete' | null>(null);
  const readingStart = useRef<HTMLDivElement>(null);
  const reducedMotion = useReducedMotion();

  const load = useCallback(async () => {
    setLoading(true);
    setPageError('');
    try {
      const result = await requestTimeline('/api/team-timeline');
      setRecords(sortRecords(result.records));
    } catch (cause) {
      setPageError(cause instanceof Error ? cause.message : '读取时间线失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const chronological = useMemo(() => groupRecords(records), [records]);
  const years = useMemo(() => {
    const groups = newestFirst ? groupRecords(sortRecords(records, true)) : chronological;
    return selectedYear === 'all' ? groups : groups.filter(group => group.year === selectedYear);
  }, [records, chronological, newestFirst, selectedYear]);
  const visibleCount = years.reduce((total, year) => total + year.count, 0);

  useEffect(() => {
    if (selectedYear !== 'all' && !chronological.some(group => group.year === selectedYear)) setSelectedYear('all');
  }, [chronological, selectedYear]);

  useEffect(() => {
    if (!playing || loading || editorOpen) return;

    let frame = 0;
    let last = 0;
    let position = window.scrollY;
    const stop = () => setPlaying(false);
    const pointer = (event: PointerEvent) => {
      if (!(event.target instanceof Element) || !event.target.closest('[data-timeline-play]')) stop();
    };
    const key = (event: KeyboardEvent) => {
      if (['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', ' ', 'Home', 'End', 'Escape'].includes(event.key)) stop();
    };
    function tick(now: number) {
      const max = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
      if (position >= max - 1) return stop();
      if (last) position = Math.min(max, position + AUTO_SCROLL_SPEED * Math.min((now - last) / 1000, .1));
      last = now;
      window.scrollTo({ top: position, behavior: 'instant' });
      frame = requestAnimationFrame(tick);
    }

    frame = requestAnimationFrame(tick);
    window.addEventListener('pointerdown', pointer, true);
    window.addEventListener('wheel', stop, { passive: true });
    window.addEventListener('keydown', key);
    document.addEventListener('visibilitychange', stop);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('pointerdown', pointer, true);
      window.removeEventListener('wheel', stop);
      window.removeEventListener('keydown', key);
      document.removeEventListener('visibilitychange', stop);
    };
  }, [playing, loading, editorOpen]);

  const first = records[0];
  const last = records.at(-1);
  const firstMonth = first ? formatDate(first.date) : '';
  const lastMonth = last ? formatDate(last.date) : '';
  const multiMonth = firstMonth !== lastMonth;

  function selectYear(year: string) {
    setPlaying(false);
    setSelectedYear(year);
    readingStart.current?.scrollIntoView({ block: 'start' });
  }

  function togglePlayback() {
    if (playing) {
      setPlaying(false);
      return;
    }
    if (window.scrollY >= document.documentElement.scrollHeight - window.innerHeight - 4) {
      readingStart.current?.scrollIntoView({ block: 'start', behavior: 'instant' });
    }
    setPlaying(true);
  }

  function openEditor(record: TimelineRecord | null = null) {
    setPlaying(false);
    setEditing(record);
    const month = record?.date.slice(0, 7) ?? '';
    setDraft(record ? { date: MONTH.test(month) ? month : '', title: record.title, content: record.content, challenge: record.challenge } : {
      ...EMPTY_DRAFT, date: currentMonth(selectedYear),
    });
    setEditorError('');
    setNotice('');
    setEditorOpen(true);
  }

  function closeEditor() {
    if (pending) return;
    setEditorOpen(false);
    setEditing(null);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    if (!MONTH.test(draft.date) || !draft.title.trim()) {
      setEditorError('请填写有效的月份和事件名称');
      return;
    }
    const date = editing?.date.slice(0, 7) === draft.date ? editing.date : draft.date;
    const path = editing ? `/api/team-timeline/${encodeURIComponent(editing.id)}` : '/api/team-timeline';
    setPending('save');
    setEditorError('');
    try {
      const result = await requestTimeline(path, { method: editing ? 'PUT' : 'POST', body: JSON.stringify({ ...draft, date }) });
      setRecords(sortRecords(result.records));
      if (selectedYear !== 'all') setSelectedYear(getYear(date));
      setNotice(editing ? '轨迹已更新' : '新轨迹已记录');
      setEditorOpen(false);
      setEditing(null);
    } catch (cause) {
      setEditorError(cause instanceof Error ? cause.message : '保存失败');
    } finally {
      setPending(null);
    }
  }

  async function remove() {
    if (!editing || pending || !window.confirm(`确定删除“${editing.title}”吗？`)) return;
    setPending('delete');
    setEditorError('');
    try {
      const result = await requestTimeline(`/api/team-timeline/${encodeURIComponent(editing.id)}`, { method: 'DELETE' });
      setRecords(sortRecords(result.records));
      setNotice('记录已删除');
      setEditorOpen(false);
      setEditing(null);
    } catch (cause) {
      setEditorError(cause instanceof Error ? cause.message : '删除失败');
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="timeline-page">
      <header className="timeline-topbar">
        <div className="timeline-topnav">
          <HomeBackButton onClick={onBack} />
          <ModuleQuickNav current="timeline" onNavigate={onNavigate} />
        </div>
        <button type="button" className="timeline-button timeline-button-primary" onClick={() => openEditor()}>
          <Plus size={16} aria-hidden="true" /> 新增轨迹
        </button>
      </header>

      <main className="timeline-main">
        <section className="timeline-hero" aria-labelledby="timeline-title">
          <div className="timeline-hero-copy">
            <h1 id="timeline-title">团队轨迹</h1>
            <p>时间是一条河，经过的地方都会留下痕迹</p>
          </div>
          {first && last && (
            <div className="timeline-overview">
              <div className="timeline-overview-count"><strong>{records.length}</strong><span>条团队记录</span></div>
              <div className="timeline-ruler" aria-hidden="true"><span />{multiMonth && <span />}</div>
              <div className="timeline-overview-dates">
                <time dateTime={first.date}>{firstMonth}</time>
                {multiMonth && <time dateTime={last.date}>{lastMonth}</time>}
              </div>
            </div>
          )}
        </section>

        <div className="timeline-body" ref={readingStart}>
          <aside className="timeline-index" aria-label="按年份浏览">
            <h2><CalendarDays size={16} aria-hidden="true" /> 年份目录</h2>
            <label className="timeline-year-select">
              <CalendarDays size={16} aria-hidden="true" />
              <select aria-label="按年份筛选" value={selectedYear} onChange={event => selectYear(event.target.value)}>
                <option value="all">全部年份 · {records.length} 条</option>
                {chronological.map(({ year, count }) => <option key={year} value={year}>{YEAR.test(year) ? `${year} 年` : year} · {count} 条</option>)}
              </select>
            </label>
            <div className="timeline-index-options" role="group" aria-label="按年份筛选">
              <button type="button" aria-pressed={selectedYear === 'all'} onClick={() => selectYear('all')}>全部年份 <span>{records.length}</span></button>
              {chronological.map(({ year, count }) => (
                <button key={year} type="button" aria-pressed={selectedYear === year} onClick={() => selectYear(year)}>
                  {YEAR.test(year) ? `${year} 年` : year}<span>{count}</span>
                </button>
              ))}
            </div>
          </aside>

          <div className="timeline-reading">
            <div className="timeline-controls">
              <span>{selectedYear === 'all' ? '全部记录' : YEAR.test(selectedYear) ? `${selectedYear} 年记录` : '其他记录'} <strong>{visibleCount}</strong></span>
              <div>
                <button type="button" className="timeline-button" aria-label={newestFirst ? '当前最新在前，切换为最早在前' : '当前最早在前，切换为最新在前'}
                  onClick={() => { setPlaying(false); setNewestFirst(value => !value); }}>
                  <ArrowDownUp size={15} aria-hidden="true" /> {newestFirst ? '最新在前' : '最早在前'}
                </button>
                {!reducedMotion && !loading && visibleCount > 1 && (
                  <button type="button" className="timeline-button" data-timeline-play aria-pressed={playing} onClick={togglePlayback}>
                    {playing ? <Pause size={15} aria-hidden="true" /> : <Play size={15} aria-hidden="true" />}
                    {playing ? '暂停浏览' : '自动浏览'}
                  </button>
                )}
              </div>
            </div>
            {notice && <div className="timeline-feedback" role="status"><Check size={16} aria-hidden="true" /> {notice} <button type="button" className="timeline-edit" aria-label="关闭提示" onClick={() => setNotice('')}><X size={16} aria-hidden="true" /></button></div>}
            {pageError && (
              <div className="timeline-feedback timeline-feedback-error" role="alert">
                <AlertCircle size={17} aria-hidden="true" /> <span>{pageError}</span>
                <button type="button" className="timeline-button" onClick={() => void load()}><RefreshCw size={15} aria-hidden="true" /> 重试</button>
              </div>
            )}
            {loading ? (
              <div className="timeline-empty" role="status"><RefreshCw className="animate-spin motion-reduce:animate-none" size={22} aria-hidden="true" />正在读取团队轨迹…</div>
            ) : years.length > 0 ? (
              <>
                <TimelineTrack years={years} onEdit={openEditor} />
                <button type="button" className="timeline-add-bottom" onClick={() => openEditor()}><Plus size={17} aria-hidden="true" /> 记录新的团队节点</button>
              </>
            ) : !pageError && (
              <div className="timeline-empty">
                <Clock3 size={25} aria-hidden="true" />
                <h2>{selectedYear === 'all' ? '还没有团队记录' : '这个年份还没有记录'}</h2>
                <button type="button" className="timeline-button timeline-button-primary" onClick={() => openEditor()}><Plus size={16} aria-hidden="true" /> 新增轨迹</button>
              </div>
            )}
          </div>
        </div>
      </main>

      {editorOpen && (
        <GlacierDialog titleId="timeline-editor-title" busy={pending !== null} onDismiss={closeEditor}>
          <form className="timeline-form" onSubmit={save}>
            <header className="timeline-form-header">
              <h2 id="timeline-editor-title"><CalendarDays size={19} aria-hidden="true" />{editing ? '编辑轨迹' : '新增轨迹'}</h2>
              <button type="button" className="timeline-edit" aria-label="关闭编辑弹窗" onClick={closeEditor} disabled={pending !== null}><X size={20} aria-hidden="true" /></button>
            </header>
            <div className="timeline-form-fields">
              <div className="timeline-form-pair">
                <label>发生月份<input type="month" value={draft.date} required placeholder="YYYY-MM" pattern="[0-9]{4}-(0[1-9]|1[0-2])" onChange={event => setDraft(value => ({ ...value, date: event.target.value }))} /></label>
                <label>事件名称<input required maxLength={120} value={draft.title} onChange={event => setDraft(value => ({ ...value, title: event.target.value }))} placeholder="例如：进入装饰画赛道" /></label>
              </div>
              <label>发生了什么<textarea rows={4} maxLength={3000} value={draft.content} onChange={event => setDraft(value => ({ ...value, content: event.target.value }))} placeholder="记录经过、判断和阶段成果" /></label>
              <label>困难与思考（可选）<textarea rows={3} maxLength={3000} value={draft.challenge} onChange={event => setDraft(value => ({ ...value, challenge: event.target.value }))} placeholder="遇到了什么困难？当时怎么解决？" /></label>
              {editorError && <div className="timeline-feedback timeline-feedback-error" role="alert"><AlertCircle size={17} aria-hidden="true" />{editorError}</div>}
            </div>
            <footer className="timeline-form-footer">
              {editing && <button type="button" className="timeline-button timeline-button-danger" onClick={() => void remove()} disabled={pending !== null}><Trash2 size={16} aria-hidden="true" />{pending === 'delete' ? '正在删除…' : '删除记录'}</button>}
              <div>
                <button type="button" className="timeline-button" disabled={pending !== null} onClick={closeEditor}>取消</button>
                <button type="submit" className="timeline-button timeline-button-primary" disabled={pending !== null}><Save size={16} aria-hidden="true" />{pending === 'save' ? '正在保存…' : '保存记录'}</button>
              </div>
            </footer>
          </form>
        </GlacierDialog>
      )}
    </div>
  );
}
