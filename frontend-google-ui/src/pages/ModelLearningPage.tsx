import { useEffect, useRef, useState } from 'react';
import '../components/glacier-glass.css';
import GlacierRibbon from '../components/GlacierRibbon';
import './model-learning.css';
import GlacierFluidTabs from '../components/GlacierFluidTabs';
import { createCopyId } from '../lib/copyBatch';
import GlacierDialog from '../components/GlacierDialog';
import { ModelLearningRequestError, requestModelLearning as request } from '../lib/modelLearningRequest';
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  Brain,
  Check,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flame,
  GitMerge,
  Layers,
  Link2,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { type ModuleId } from '@/src/components/ModuleQuickNav';
import ModuleTopBar from '@/src/components/ModuleTopBar';
import LearningReferenceReceipt, { type LearningReceipt } from '../components/LearningReferenceReceipt';
import ThinkingOrbAnimation from '../components/ThinkingOrbAnimation';
import HomeBackButton from '@/src/components/HomeBackButton';

type Blueprint = { hook: string; story: string; closing: string };
type Analysis = {
  product: Record<string, string>;
  expressions: string[];
  rules: string[];
  diffPreferences?: string[];
  blueprint?: Blueprint;
  uncertain: boolean;
};
type RecordItem = {
  referenceUsage?: { count: number; taskCount: number; lastUsedAt: string };
  id: string;
  source: string;
  text: string;
  analysis: Analysis;
  status: string;
  humanEdited: boolean;
  starred?: boolean;
  createdAt: string;
  updatedAt: string;
  error: string;
  metadata: { original?: string; draft?: string };
};
type ProductSummary = {
  name: string;
  categories: string[];
  count: number;
  readyCount: number;
  reviewCount: number;
  latestAt: string;
};
type ReferenceUsage = { count: number; taskCount: number; lastUsedAt: string };
type PlaybookItem = {
  id: string;
  dimension: string;
  content: string;
  source: 'human' | 'auto';
  disabledReason?: '' | 'human' | 'source_invalidated' | 'similar_pending';
  enabled: boolean;
  updatedAt: string;
  referenceUsage?: ReferenceUsage;
};
type Result = {
  synthesis?: SynthesisJob | null;
  records: RecordItem[];
  total: number;
  counts: { status: string; count: number }[];
  sourceCounts?: { source: string; count: number }[];
  starredCount?: number;
  products?: ProductSummary[];
  playbook?: PlaybookItem[];
  learningStartDate?: string | null;
  learningStartedAt?: string | null;
  serverTimeMs?: number;
  referenceUsageOverview?: {
    count: number;
    taskCount: number;
    modules: { module: string; count: number }[];
    recent: Pick<LearningReceipt, 'id' | 'module' | 'taskId' | 'stage' | 'createdAt'>[];
  };
  running: boolean;
  configured: boolean;
  lastError: string;
};

const statusNames: Record<string, string> = {
  pending: '待学习',
  processing: '学习中',
  ready: '已启用',
  review: '待确认',
  error: '提炼失败',
  disabled: '已停用',
  archived: '仅留存',
};
const referenceModules: Record<string, string> = { copywriting: '文案创作', copy_transfer: '文案转移' };
const sourceNames: Record<string, string> = {
  'voice-clone': '声音克隆',
  'voice-transfer': '音色转移',
  'copy-transfer': '文案转移',
  copywriting: '文案创作',
};
const fields: Record<string, string> = {
  name: '产品名称',
  category: '品类',
  theme: '画心主题',
  material: '材质',
  structure: '结构',
  scenes: '适用场景',
};
const dimensionNames: Record<string, string> = {
  hook: '开头钩子',
  story: '寓意与故事',
  closing: '收尾引导',
  tone: '语言风格',
  avoid: '去AI味偏好',
  general: '通用原则',
};
const dimensionBadgeClass: Record<string, string> = {
  hook: 'border-(--stats-line) bg-(--stats-tint) text-(--stats-cyan)',
  story: 'border-(--stats-line) bg-(--stats-tint) text-(--stats-sky)',
  closing: 'border-(--stats-amber-line) bg-(--stats-amber-tint) text-(--stats-amber)',
  tone: 'border-(--stats-red-line) bg-(--stats-red-tint) text-(--stats-red)',
  avoid: 'border-(--stats-amber-line) bg-(--stats-amber-tint) text-(--stats-amber)',
  general: 'border-(--stats-line) bg-(--stats-inset) text-(--stats-secondary)',
};
const emptyBlueprint: Blueprint = { hook: '', story: '', closing: '' };
const emptyAnalysis: Analysis = { product: {}, expressions: [], rules: [], diffPreferences: [], blueprint: emptyBlueprint, uncertain: true };

function getStatusBadge(status: string) {
  switch (status) {
    case 'ready':
      return { badge: 'border-(--stats-green-line) bg-(--stats-green-tint) text-(--stats-green)', dot: 'bg-(--stats-green)' };
    case 'review':
      return { badge: 'border-(--stats-amber-line) bg-(--stats-amber-tint) text-(--stats-amber)', dot: 'bg-(--stats-amber)' };
    case 'error':
      return { badge: 'border-(--stats-red-line) bg-(--stats-red-tint) text-(--stats-red)', dot: 'bg-(--stats-red)' };
    case 'processing':
      return { badge: 'border-(--stats-line) bg-(--stats-tint) text-(--stats-cyan)', dot: 'bg-(--stats-cyan) animate-pulse motion-reduce:animate-none' };
    case 'disabled':
      return { badge: 'border-(--stats-line) bg-(--stats-inset) text-(--stats-muted)', dot: 'bg-(--stats-muted)' };
    default:
      return { badge: 'border-(--stats-line) bg-(--stats-inset) text-(--stats-secondary)', dot: 'bg-(--stats-muted)' };
  }
}

const SYNTHESIS_URL = '/api/model-learning/playbook/synthesis';

type SynthesisJob = {
  billingState: 'not_submitted' | 'submitted_unknown' | 'completed';
  id: string;
  status: 'running' | 'completed' | 'failed' | 'interrupted';
  startedAt: string;
  finishedAt: string | null;
  added: number | null;
  error: string;
};

function LearningClock({ data }: { data: Result | null }) {
  const day = data?.learningStartDate;
  const exact = data?.learningStartedAt;
  const start = Date.parse(exact || (day ? `${day}T00:00:00+08:00` : ''));
  const serverTime = data?.serverTimeMs;
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    if (!Number.isFinite(start)) return;
    // Recalculate from the clock, so sleeping tabs do not accumulate timer drift.
    const offset = (serverTime ?? Date.now()) - Date.now();
    const tick = () => setSeconds(Math.max(0, Math.floor((Date.now() + offset - start) / 1000)));
    tick();
    const timer = window.setInterval(tick, 1000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [start, serverTime]);

  if (!Number.isFinite(start)) return <p>已学习 <strong>{data && !day ? 0 : '—'}</strong> 天</p>;
  const two = (n: number) => String(n).padStart(2, '0');
  const title = exact
    ? '首次学习时间（北京时间）' + new Date(start).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })
    : `仅留存起始日期，按北京时间 ${day} 零点估算`;
  return (
    <p role="timer" title={title}>
      已学习{!exact && '约'} <strong>{Math.floor(seconds / 86400)}</strong> 天
      <span className="learning-clock">
        <b>{two(Math.floor(seconds / 3600) % 24)}</b>时
        <b>{two(Math.floor(seconds / 60) % 60)}</b>分
        <b>{two(seconds % 60)}</b>秒
      </span>
    </p>
  );
}

export default function ModelLearningPage({ onBack, onNavigate }: { onBack: () => void; onNavigate: (page: ModuleId) => void }) {
  const [learningPulse, setLearningPulse] = useState(0);

  useEffect(() => {
    if (typeof EventSource === 'undefined') return;
    let stream: EventSource | undefined;
    function syncStream() {
      stream?.close();
      if (document.hidden) return;
      const current = new EventSource('/api/model-learning/events');
      stream = current;
      current.addEventListener('learned', () => {
        if (stream === current && !document.hidden) setLearningPulse(value => value + 1);
      });
    }
    syncStream();
    document.addEventListener('visibilitychange', syncStream);
    return () => {
      document.removeEventListener('visibilitychange', syncStream);
      stream?.close();
      stream = undefined;
    };
  }, []);

  const [expanded, setExpanded] = useState(false);
  const [recentOpen, setRecentOpen] = useState(false);
  const [tab, setTab] = useState<'records' | 'products' | 'playbook'>('records');
  const [data, setData] = useState<Result | null>(null);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [sourceFilter, setSourceFilter] = useState('');
  const [productFilter, setProductFilter] = useState('');
  const [starredOnly, setStarredOnly] = useState(false);
  const [offset, setOffset] = useState(0);
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [listError, setListError] = useState('');
  const [notice, setNotice] = useState('');

  // Record editing drawer
  const [editing, setEditing] = useState<RecordItem | null>(null);
  const [draft, setDraft] = useState<Analysis>(emptyAnalysis);
  const [expressions, setExpressions] = useState('');
  const [rules, setRules] = useState('');
  const [diffPreferences, setDiffPreferences] = useState('');
  const [disabled, setDisabled] = useState(false);

  // Batch selection on records
  const [usageHistory, setUsageHistory] = useState<Record<string, { records?: LearningReceipt[]; error?: string; truncated?: boolean }>>({});
  async function loadUsageHistory(kind: 'sample' | 'playbook', id: string) {
    const key = `${kind}:${id}`;
    try {
      const result = await request<{ records: LearningReceipt[]; truncated?: boolean }>(
        `/api/model-learning/reference-uses?${new URLSearchParams({ kind, recordId: id })}`,
      );
      setUsageHistory(prev => ({ ...prev, [key]: result }));
    } catch (error) {
      setUsageHistory(prev => ({ ...prev, [key]: { error: error instanceof Error ? error.message : '读取失败' } }));
    }
  }

  function renderReferenceDetails(kind: 'sample' | 'playbook', id: string, usage?: ReferenceUsage) {
    const history = usageHistory[`${kind}:${id}`];
    return (
      <details className="mt-2 text-xs leading-6 text-(--stats-muted)" onToggle={event => {
        if (event.currentTarget.open) void loadUsageHistory(kind, id);
      }}>
        <summary className="cursor-pointer text-(--stats-cyan)">
          近90天已记录发送 {usage?.count || 0} 次 · 关联 {usage?.taskCount || 0} 个任务
          {usage?.lastUsedAt ? ` · 最近 ${new Date(usage.lastUsedAt).toLocaleString('zh-CN')}` : ''}
        </summary>
        {history?.error && <p className="text-(--stats-red)">{history.error}</p>}
        {!history && <p>正在读取…</p>}
        {history?.records?.length === 0 && <p>这段时间还没有引用回执。</p>}
        {history?.records?.map(receipt => <LearningReferenceReceipt key={receipt.id} receipt={receipt} />)}
        {history?.truncated && <p>仅展示最近1000条关联请求。</p>}
      </details>
    );
  }
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // Product merge state
  const [mergeSelected, setMergeSelected] = useState<Set<string>>(new Set());
  const [mergeTarget, setMergeTarget] = useState('');

  // Playbook editor state
  const [newDimension, setNewDimension] = useState('general');
  const [newContent, setNewContent] = useState('');
  const [synthesisSubmitting, setSynthesisSubmitting] = useState(false);
  const [synthesisJob, setSynthesisJob] = useState<SynthesisJob | null>(null);
  const [synthesisConnected, setSynthesisConnected] = useState(false);
  const [synthesisStatusError, setSynthesisStatusError] = useState('');
  const [synthesisSubmitError, setSynthesisSubmitError] = useState('');
  const unconfirmedPreviousJob = useRef<string | null>(null);
  const [pendingCount, setPendingCount] = useState<number | null>(null);
  const operation = useRef<string | null>(null);
  const synthesisRunning = synthesisJob?.status === 'running';
  const unresolved = !synthesisRunning && synthesisJob?.billingState === 'submitted_unknown';
  const synthesizing = synthesisSubmitting || synthesisRunning;

  useEffect(() => {
    if (tab !== 'playbook' || synthesisSubmitting) return;
    let disposed = false;
    let timer: number | undefined;
    const poll = async () => {
      let delay = 12_000;
      try {
        const { job, pendingCount } = await request<{ job: SynthesisJob | null; pendingCount: number }>(SYNTHESIS_URL);
        if (disposed) return;
        setPendingCount(pendingCount);
        setSynthesisJob(job);
        if (unconfirmedPreviousJob.current !== null) {
          if ((job?.id || '') !== unconfirmedPreviousJob.current) {
            operation.current = null;
            setSynthesisSubmitError('');
            unconfirmedPreviousJob.current = null;
          } else {
            setSynthesisSubmitError('暂未查到新的归纳记录。若刚提交，可稍等页面再次核对。');
          }
        }
        setSynthesisConnected(true);
        setSynthesisStatusError('');
        if (job?.status === 'running') delay = 2_000;
      } catch (error) {
        if (disposed) return;
        setSynthesisConnected(false);
        setSynthesisStatusError(error instanceof Error ? error.message : '读取归纳进度失败');
        delay = 5_000;
      }
      if (!disposed) timer = window.setTimeout(poll, delay);
    };
    void poll();
    return () => {
      disposed = true;
      window.clearTimeout(timer);
    };
  }, [tab, synthesisSubmitting]);

  const completedSynthesisId = synthesisJob?.status === 'completed' ? synthesisJob.id : null;
  useEffect(() => {
    if (completedSynthesisId) setRefresh((x) => x + 1);
  }, [completedSynthesisId]);
  const [editingPlaybookId, setEditingPlaybookId] = useState<string | null>(null);
  const playbookEditVersion = useRef('');
  const [editingPlaybookContent, setEditingPlaybookContent] = useState('');
  const [editingPlaybookDim, setEditingPlaybookDim] = useState('general');

  useEffect(() => { setSelectedIds(new Set()); }, [search, status, sourceFilter, productFilter, starredOnly, offset]);

  useEffect(() => {
    if (saving) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    let timer: number | undefined;
    const load = async (background = false) => {
      if (background && document.hidden) {
        timer = window.setTimeout(() => void load(true), 15_000);
        return;
      }
      if (!background) setLoading(true);
      try {
        const params = new URLSearchParams({
          search,
          status,
          source: sourceFilter,
          product: productFilter,
          offset: String(offset),
          ...(starredOnly ? { starred: '1' } : {}),
        });
        const result = await request<Result>(`/api/model-learning?${params}`);
        if (cancelled) return;
        setData(result);
        setListError('');
        if (offset > 0 && offset >= result.total) {
          setOffset(Math.max(0, Math.floor((result.total - 1) / 30) * 30));
        }
        const visible = new Set(result.records.map(row => row.id));
        setSelectedIds(previous => [...previous].every(id => visible.has(id))
          ? previous
          : new Set([...previous].filter(id => visible.has(id))));
      } catch (error) {
        if (!cancelled) setListError(error instanceof Error ? error.message : '读取学习记录失败');
      } finally {
        if (!cancelled) {
          setLoading(false);
          timer = window.setTimeout(() => void load(true), 15_000);
        }
      }
    };
    timer = window.setTimeout(() => void load(), 200);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [search, status, sourceFilter, productFilter, starredOnly, offset, refresh, saving]);

  const usageOverview = data?.referenceUsageOverview;
  const totalCount = data?.counts.reduce((s, c) => s + c.count, 0) || 0;
  const errorCount = data?.counts.find((c) => c.status === 'error')?.count || 0;
  const readyCount = data?.counts.find((c) => c.status === 'ready')?.count || 0;
  const reviewCount = data?.counts.find((c) => c.status === 'review')?.count || 0;
  const playbook = data?.playbook || [];
  const enabledPlaybookCount = playbook.filter((p) => p.enabled).length;
  const products = data?.products || [];

  const latestJob = tab === 'playbook' && synthesisConnected ? synthesisJob : data?.synthesis;
  const synthesisIssue = latestJob?.status === 'failed' || latestJob?.status === 'interrupted';
  function showRecords(filter: 'error' | 'review') {
    setExpanded(true);
    setTab('records');
    setSearch('');
    setSourceFilter('');
    setProductFilter('');
    setStarredOnly(false);
    setOffset(0);
    setStatus(filter);
  }

  function open(row: RecordItem) {
    const a: Analysis = {
      ...emptyAnalysis,
      ...row.analysis,
      product: { ...(row.analysis?.product || {}) },
      blueprint: { ...emptyBlueprint, ...(row.analysis?.blueprint || {}) },
    };
    setEditing(row);
    setDraft(a);
    setExpressions((a.expressions || []).join('\n'));
    setRules((a.rules || []).join('\n'));
    setDiffPreferences((a.diffPreferences || []).join('\n'));
    setDisabled(row.status === 'disabled');
    setNotice('');
    setError('');
  }

  async function save(forceApprove = false) {
    if (!editing) return;
    setSaving(true);
    setError('');
    try {
      const nextAnalysis: Analysis = {
        ...draft,
        uncertain: forceApprove ? false : draft.uncertain,
        expressions: expressions.split('\n'),
        rules: rules.split('\n'),
        diffPreferences: diffPreferences.split('\n'),
      };
      const result = await request<{ status: string }>('/api/model-learning/save', {
        id: editing.id,
        expectedUpdatedAt: editing.updatedAt,
        disabled: forceApprove ? false : disabled,
        analysis: nextAnalysis,
      });
      setEditing(null);
      setNotice(forceApprove
        ? (result.status === 'ready' ? '已确认并启用该学习记录' : '已保存为待确认。填写可复用的表达或写法后即可启用。')
        : '已保存修订');
      setRefresh((x) => x + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : '保存失败');
    } finally {
      setSaving(false);
    }
  }

  async function toggleStar(row: RecordItem) {
    setSaving(true);
    setError('');
    try {
      const res = await request<{ starred: boolean }>('/api/model-learning/star', { id: row.id, starred: !row.starred });
      setNotice(res.starred ? '已标为爆款/跑量有效（检索与归纳将优先加权）' : '已取消爆款标记');
      setRefresh((x) => x + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : '操作失败');
    } finally {
      setSaving(false);
    }
  }

  async function retry(row: RecordItem) {
    setSaving(true);
    setError('');
    try {
      await request('/api/model-learning/retry', { id: row.id });
      setEditing(null);
      setNotice('已重新加入学习队列');
      setRefresh((x) => x + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : '重试失败');
    } finally {
      setSaving(false);
    }
  }

  async function deleteOne(row: RecordItem) {
    if (!window.confirm('确定永久删除这条学习记录吗？删除后无法恢复。')) return;
    setSaving(true);
    setError('');
    try {
      await request('/api/model-learning/delete', { id: row.id });
      setEditing(null);
      setNotice('已删除该记录');
      setRefresh((x) => x + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : '删除失败');
    } finally {
      setSaving(false);
    }
  }

  async function runBatch(op: 'approve' | 'disable' | 'retry' | 'delete' | 'retry-all-errors') {
    const ids = [...selectedIds];
    if (op !== 'retry-all-errors' && !ids.length) return;
    if (op === 'delete' && !window.confirm(`确定永久删除选中的 ${ids.length} 条记录吗？`)) return;
    setSaving(true);
    setError('');
    try {
      const res = await request<{ affected?: number }>('/api/model-learning/batch', { op, ids });
      setSelectedIds(new Set());
      const label = op === 'approve' ? '确认启用' : op === 'disable' ? '停用' : op === 'delete' ? '删除' : '重新入队';
      const affected = res.affected ?? ids.length;
      const skipped = op !== 'retry-all-errors' ? ids.length - affected : 0;
      setNotice(`已完成批量${label}（${affected} 条）${skipped > 0 ? `，跳过 ${skipped} 条不符合条件的记录` : ''}`);
      setRefresh((x) => x + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : '批量操作失败');
    } finally {
      setSaving(false);
    }
  }

  async function mergeProducts() {
    const fromNames = [...mergeSelected];
    const toName = mergeTarget.trim();
    if (!fromNames.length || !toName) return;
    setSaving(true);
    setError('');
    try {
      const res = await request<{ updated: number }>('/api/model-learning/merge-product', { fromNames, toName });
      setMergeSelected(new Set());
      setMergeTarget('');
      setNotice(`已将 ${res.updated} 条记录归并到「${toName}」`);
      setRefresh((x) => x + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : '产品归并失败');
    } finally {
      setSaving(false);
    }
  }

  async function addPlaybookItem() {
    if (!newContent.trim()) return;
    setSaving(true);
    setError('');
    try {
      await request('/api/model-learning/playbook/save', { dimension: newDimension, content: newContent.trim(), enabled: true });
      setNewContent('');
      setNotice('已添加到团队通用写法');
      setRefresh((x) => x + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : '添加失败');
    } finally {
      setSaving(false);
    }
  }

  async function savePlaybookEdit(item: PlaybookItem, patch: Partial<PlaybookItem>, expectedUpdatedAt = item.updatedAt) {
    setSaving(true);
    setError('');
    try {
      await request('/api/model-learning/playbook/save', {
        id: item.id,
        expectedUpdatedAt,
        dimension: patch.dimension ?? item.dimension,
        content: patch.content ?? item.content,
        enabled: patch.enabled ?? item.enabled,
      });
      setEditingPlaybookId(null);
      setRefresh((x) => x + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : '更新失败');
    } finally {
      setSaving(false);
    }
  }

  async function deletePlaybookItem(id: string) {
    if (!window.confirm('永久删除这条写法？若以后不想再出现，请取消并选择停用。')) return;
    setSaving(true);
    setError('');
    try {
      await request('/api/model-learning/playbook/delete', { id });
      setRefresh((x) => x + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : '删除失败');
    } finally {
      setSaving(false);
    }
  }

  async function synthesizePlaybook() {
    if (synthesizing || !synthesisConnected || (pendingCount ?? 0) < 3) return;
    if (unresolved && !window.confirm('上次归纳可能已经计费。继续将发起一次新的付费请求，确定重新归纳？')) return;
    setSynthesisSubmitting(true);
    unconfirmedPreviousJob.current = null;
    setSynthesisSubmitError('');
    try {
      operation.current ??= createCopyId();
      const { job } = await request<{ job: SynthesisJob }>(SYNTHESIS_URL, {
        operationId: operation.current,
        ...(unresolved ? { acknowledgeUnknown: true, previousJobId: synthesisJob?.id } : {}),
      });
      operation.current = null;
      setSynthesisJob(job);
    } catch (error) {
      const message = error instanceof Error ? error.message : '归纳提交失败';
      if (error instanceof ModelLearningRequestError && error.responseConfirmed) {
        operation.current = null;
        setSynthesisSubmitError(message);
      } else {
        unconfirmedPreviousJob.current = synthesisJob?.id || '';
        setSynthesisConnected(false);
        setSynthesisSubmitError(`${message}，提交结果待确认。页面会重新核对后台记录。`);
      }
    } finally {
      setSynthesisSubmitting(false);
    }
  }

  function toggleSelect(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleSelectAll() {
    const rows = data?.records || [];
    if (!rows.length) return;
    if (selectedIds.size === rows.length) setSelectedIds(new Set());
    else setSelectedIds(new Set(rows.map((r) => r.id)));
  }

  const inputClass =
    'w-full rounded-xl border border-(--stats-line) bg-(--stats-inset) px-3.5 py-2 text-sm text-(--stats-ink) outline-none transition-colors placeholder:text-(--stats-muted) focus:border-(--stats-cyan) focus:bg-(--stats-panel) focus:ring-4 focus:ring-(--stats-cyan)/10 disabled:opacity-60';
  const cardClass =
    'stats-glass-card rounded-xl border border-(--stats-line) bg-(--stats-panel)';

  return (
    <div className="stats-console model-learning flex min-h-screen flex-col" data-expanded={expanded}>
      {/* Sticky Minimal Glass Top Bar */}
      <ModuleTopBar
        current="learning"
        onBack={onBack}
        onNavigate={onNavigate}
        className="stats-toolbar"
      />

      <main className="mx-auto w-full max-w-[74rem] space-y-5 px-4 pt-6 md:px-6">
        {/* Page Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 px-1">
          <div className="stats-heading flex gap-3.5">
            <span className="stats-heading-icon" aria-hidden="true">
              <Brain className="size-5" strokeWidth={2} />
            </span>
            <div>
              <h1 className="text-[clamp(1.65rem,3vw,2.45rem)] font-bold tracking-[-0.03em]">模型学习</h1>
              <p className="mt-0.5 text-xs text-(--stats-muted)">
                沉淀团队的跨品类文案思路与产品表达，供文案转移与创作模块调用，人工修订永不被覆盖
              </p>
            </div>
          </div>

          {/* Segmented View Tabs */}
          <GlacierFluidTabs activeKey={tab} className="stats-tabs inline-flex flex-wrap items-center gap-1" role="group" aria-label="模型学习视图">
            <button
              type="button"
              aria-pressed={tab === 'records'}
              data-fluid-active={tab === 'records' ? 'true' : undefined}
              onClick={() => { setTab('records'); setExpanded(true); }}
              className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--stats-cyan)/30 ${
                tab === 'records'
                  ? 'stats-tab-active text-(--stats-cyan)'
                  : 'text-(--stats-secondary) hover:text-(--stats-ink)'
              }`}
            >
              <BookOpen className="size-3.5" />
              学习记录
              <span className="font-mono text-[11px] opacity-75 tabular-nums">{totalCount}</span>
            </button>
            <button
              type="button"
              aria-pressed={tab === 'products'}
              data-fluid-active={tab === 'products' ? 'true' : undefined}
              onClick={() => { setTab('products'); setExpanded(true); }}
              className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--stats-cyan)/30 ${
                tab === 'products'
                  ? 'stats-tab-active text-(--stats-cyan)'
                  : 'text-(--stats-secondary) hover:text-(--stats-ink)'
              }`}
            >
              <Layers className="size-3.5" />
              按产品查看
              <span className="font-mono text-[11px] opacity-75 tabular-nums">{products.length}</span>
            </button>
            <button
              type="button"
              aria-pressed={tab === 'playbook'}
              data-fluid-active={tab === 'playbook' ? 'true' : undefined}
              onClick={() => { setTab('playbook'); setExpanded(true); }}
              className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--stats-cyan)/30 ${
                tab === 'playbook'
                  ? 'stats-tab-active text-(--stats-cyan)'
                  : 'text-(--stats-secondary) hover:text-(--stats-ink)'
              }`}
            >
              <Sparkles className="size-3.5" />
              团队通用写法
              <span className="font-mono text-[11px] opacity-75 tabular-nums">{enabledPlaybookCount}</span>
            </button>
          </GlacierFluidTabs>
        </div>

        <section
          aria-labelledby="learning-usage-title"
          data-live-active={data?.running ? 'running' : 'idle'}
          className="learning-usage-hero glacier-aurora rounded-xl border px-5 py-6 sm:px-7 sm:py-8"
        >
          <div className="learning-focus">
            <div>
              <h2 id="learning-usage-title" className="inline-flex items-center gap-2 text-sm font-semibold text-(--stats-ink)"><Link2 className="size-4" aria-hidden="true" />学习参考已使用</h2>
              <p className="mt-1.5 flex flex-wrap items-baseline gap-x-2 text-(--stats-cyan)">
                <strong className="text-4xl font-bold tracking-[-0.035em] tabular-nums">{usageOverview?.count.toLocaleString('zh-CN') ?? '—'}</strong>
                <span className="text-xs font-medium">次</span>
                {usageOverview && <span className="ml-1 text-xs text-(--stats-secondary)">关联 {usageOverview.taskCount.toLocaleString('zh-CN')} 个任务</span>}
              </p>
              <p
                className="mt-1.5 text-xs text-(--stats-muted)"
                title={usageOverview ? '近 90 天已记录的成功请求。每次请求只计一次，同一任务重试单独计请求。' : undefined}
              >
                {usageOverview ? '近 90 天成功调用' : (loading ? '正在读取…' : '统计暂不可用')}
              </p>
            </div>
            <GlacierRibbon label="Learning" pulse={learningPulse} />
            <div className="learning-age">
              <LearningClock data={data} />
              {!!usageOverview?.modules.length && (
                <ul aria-label="按模块统计" className="flex flex-wrap gap-x-4 gap-y-1.5">
                  {usageOverview.modules.map(({ module, count }) => (
                    <li key={module} className="text-xs text-(--stats-cyan)">
                      {referenceModules[module] || module || '未标记模块'} <strong className="tabular-nums">{count.toLocaleString('zh-CN')}</strong> 次
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          <div
            className={`mt-5 flex flex-wrap items-center gap-2.5 border-t border-(--stats-line-subtle) pt-4 ${
              errorCount > 0 || reviewCount > 0 || synthesisIssue ? 'justify-between' : 'justify-center'
            }`}
          >
            {(errorCount > 0 || reviewCount > 0 || synthesisIssue) && (
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                {errorCount > 0 && (
                  <button type="button" className="learning-failure" onClick={() => showRecords('error')}>
                    <AlertCircle aria-hidden="true" className="size-3.5" />
                    {errorCount} 条提炼失败 · 查看
                  </button>
                )}
                {reviewCount > 0 && (
                  <button type="button" className="learning-review" onClick={() => showRecords('review')}>
                    <Clock aria-hidden="true" className="size-3.5" />
                    {reviewCount} 条待人工确认
                  </button>
                )}
                {synthesisIssue && (
                  <button type="button" className="learning-failure" onClick={() => { setTab('playbook'); setExpanded(true); }}>
                    <AlertCircle aria-hidden="true" className="size-3.5" />
                    团队写法归纳{latestJob.status === 'failed' ? '失败' : '中断'} · 查看详情
                  </button>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2.5">
              {!!usageOverview?.recent.length && (
                <button
                  type="button"
                  className="learning-toggle learning-toggle-subtle"
                  aria-expanded={recentOpen}
                  onClick={() => setRecentOpen((v) => !v)}
                >
                  {recentOpen ? '收起最近使用' : '最近使用任务'}
                  <ChevronDown aria-hidden="true" className={recentOpen ? 'size-3.5 rotate-180 transition-transform' : 'size-3.5 transition-transform'} />
                </button>
              )}
              <button
                type="button"
                className="learning-toggle"
                aria-expanded={expanded}
                aria-controls="learning-details"
                onClick={() => setExpanded((value) => !value)}
              >
                {expanded ? '收起学习详情' : '展开学习详情'}
                <ChevronDown aria-hidden="true" className={expanded ? 'size-3.5 rotate-180 transition-transform' : 'size-3.5 transition-transform'} />
              </button>
            </div>
          </div>

          {recentOpen && !!usageOverview?.recent.length && (
            <ul className="mt-3 divide-y divide-(--stats-line-subtle) rounded-xl border border-(--stats-line-subtle) bg-white/55 px-3.5 text-xs">
              {usageOverview.recent.map((item) => (
                <li key={item.id} className="flex flex-wrap justify-between gap-x-3 py-2 text-(--stats-secondary)">
                  <span className="break-all"><strong className="font-semibold text-(--stats-ink)">{referenceModules[item.module] || item.module || '未标记模块'}</strong>
                    {item.stage && ` · ${item.stage}`}{item.taskId && ` · ${item.taskId}`}
                  </span>
                  <time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleString('zh-CN')}</time>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* System Feedback Banners */}
        {data && !data.configured && (
          <div role="status" className="flex items-center gap-2.5 rounded-2xl border border-(--stats-amber-line) bg-(--stats-amber-tint) px-4 py-3 text-xs font-medium text-(--stats-amber)">
            <AlertCircle className="size-4 shrink-0 text-(--stats-amber)" />
            <span>文案已留存。服务端配置火山引擎豆包（ARK_API_KEY）后，会在空闲时自动提炼。</span>
          </div>
        )}
        {(error || listError) && (
          <div role="alert" className="flex items-center gap-2.5 rounded-2xl border border-(--stats-red-line) bg-(--stats-red-tint) px-4 py-3 text-xs font-medium text-(--stats-red)">
            <AlertCircle className="size-4 shrink-0 text-(--stats-red)" />
            <span>{error || listError}</span>
          </div>
        )}
        {notice && !error && (
          <div role="status" className="flex items-center justify-between gap-2.5 rounded-2xl border border-(--stats-green-line) bg-(--stats-green-tint) px-4 py-3 text-xs font-medium text-(--stats-green)">
            <span className="flex items-center gap-2">
              <CheckCircle2 className="size-4 shrink-0 text-(--stats-green)" />
              {notice}
            </span>
            <button type="button" onClick={() => setNotice('')} className="cursor-pointer text-(--stats-green) hover:text-(--stats-green)" aria-label="关闭提示">
              <X className="size-3.5" />
            </button>
          </div>
        )}
        {data?.lastError && data.lastError !== error && !(synthesisIssue && data.lastError === latestJob?.error) && (
          <div role="status" className="flex items-center gap-2.5 rounded-2xl border border-(--stats-amber-line) bg-(--stats-amber-tint) px-4 py-3 text-xs font-medium text-(--stats-amber)">
            <AlertCircle className="size-4 shrink-0 text-(--stats-amber)" />
            <span>最近一次后台提示：{data.lastError}</span>
          </div>
        )}

        <div id="learning-details" hidden={!expanded} className="space-y-5">
        {/* Overview KPI Strip */}
        <section aria-label="学习样本概览" className="stats-kpis grid grid-cols-2 gap-3 lg:grid-cols-4">
          <button
            type="button"
            aria-pressed={tab === 'records' && status === ''}
            onClick={() => {
              setTab('records');
              setStatus('');
              setOffset(0);
            }}
            className={`${cardClass} stats-primary-kpi relative cursor-pointer p-4 text-left transition-colors hover:border-(--stats-line) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--stats-cyan)/30`}
          >
            <div className="flex items-center justify-between text-xs font-medium text-(--stats-muted)">
              <span>累计学习样本</span>
              <BookOpen className="size-3.5 text-(--stats-cyan)" />
            </div>
            <div className="mt-2 font-mono text-2xl font-bold tracking-tight text-(--stats-ink) tabular-nums">{totalCount}</div>
            <p className="mt-1 text-[11px] text-(--stats-muted)">覆盖 {products.length} 个已识别产品</p>
          </button>

          <button
            type="button"
            aria-pressed={tab === 'records' && status === 'ready'}
            onClick={() => {
              setTab('records');
              setStatus('ready');
              setOffset(0);
            }}
            className={`${cardClass} cursor-pointer p-4 text-left transition-colors hover:border-(--stats-green-line) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--stats-green)/30`}
          >
            <div className="flex items-center justify-between text-xs font-medium text-(--stats-muted)">
              <span>已启用参考</span>
              <CheckCircle2 className="size-3.5 text-(--stats-green)" />
            </div>
            <div className="mt-2 font-mono text-2xl font-bold tracking-tight text-(--stats-green) tabular-nums">{readyCount}</div>
            <p className="mt-1 text-[11px] text-(--stats-muted)">可参与改写与创作参考，不代表已实际发送</p>
          </button>

          <button
            type="button"
            aria-pressed={tab === 'records' && status === 'review'}
            onClick={() => {
              setTab('records');
              setStatus('review');
              setOffset(0);
            }}
            className={`${cardClass} cursor-pointer p-4 text-left transition-colors hover:border-(--stats-amber-line) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--stats-amber)/30`}
          >
            <div className="flex items-center justify-between text-xs font-medium text-(--stats-muted)">
              <span>待人工确认</span>
              <Clock className="size-3.5 text-(--stats-amber)" />
            </div>
            <div className="mt-2 font-mono text-2xl font-bold tracking-tight text-(--stats-amber) tabular-nums">{reviewCount}</div>
            <p className="mt-1 text-[11px] text-(--stats-muted)">
              {errorCount > 0 ? `另有 ${errorCount} 条提炼失败待重试` : '核对后即可一键启用'}
            </p>
          </button>

          <button
            type="button"
            aria-pressed={tab === 'playbook'}
            onClick={() => setTab('playbook')}
            className={`${cardClass} cursor-pointer p-4 text-left transition-colors hover:border-(--stats-line) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--stats-sky)/30`}
          >
            <div className="flex items-center justify-between text-xs font-medium text-(--stats-muted)">
              <span>团队通用写法</span>
              <Sparkles className="size-3.5 text-(--stats-sky)" />
            </div>
            <div className="mt-2 font-mono text-2xl font-bold tracking-tight text-(--stats-sky) tabular-nums">{enabledPlaybookCount}</div>
            <p className="mt-1 text-[11px] text-(--stats-muted)">跨品类共用的开头与表达法则</p>
          </button>
        </section>

        {/* TAB 1: LEARNING RECORDS */}
        {tab === 'records' && (
          <div className="space-y-4">
            {/* Unified Filter & Search Card */}
            <section className={`${cardClass} p-4 sm:p-5`}>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <button
                  type="button"
                  aria-pressed={status === ''}
                  onClick={() => {
                    setStatus('');
                    setOffset(0);
                  }}
                  className={`cursor-pointer rounded-full border px-3 py-1.5 font-medium transition-colors ${
                    status === ''
                      ? 'border-(--stats-cyan) bg-(--stats-tint) text-(--stats-cyan)'
                      : 'border-(--stats-line) bg-(--stats-panel) text-(--stats-secondary) hover:border-(--stats-line) hover:text-(--stats-ink)'
                  }`}
                >
                  全部 <span className="ml-0.5 font-mono tabular-nums">{totalCount}</span>
                </button>
                <button
                  type="button"
                  aria-pressed={starredOnly}
                  onClick={() => {
                    setStarredOnly((v) => !v);
                    setOffset(0);
                  }}
                  className={`flex cursor-pointer items-center gap-1 rounded-full border px-3 py-1.5 font-medium transition-colors ${
                    starredOnly
                      ? 'border-(--stats-amber) bg-(--stats-amber-tint) text-(--stats-amber)'
                      : 'border-(--stats-line) bg-(--stats-panel) text-(--stats-secondary) hover:border-(--stats-amber-line) hover:text-(--stats-amber)'
                  }`}
                >
                  <Flame className="size-3.5 text-(--stats-amber)" />
                  爆款/跑量 <span className="ml-0.5 font-mono tabular-nums">{data?.starredCount || 0}</span>
                </button>
                {data?.counts.map((c) => (
                  <button
                    key={c.status}
                    type="button"
                    aria-pressed={status === c.status}
                    onClick={() => {
                      setStatus(status === c.status ? '' : c.status);
                      setOffset(0);
                    }}
                    className={`cursor-pointer rounded-full border px-3 py-1.5 font-medium transition-colors ${
                      status === c.status
                        ? 'border-(--stats-cyan) bg-(--stats-tint) text-(--stats-cyan)'
                        : 'border-(--stats-line) bg-(--stats-panel) text-(--stats-secondary) hover:border-(--stats-line) hover:text-(--stats-ink)'
                    }`}
                  >
                    {statusNames[c.status] || c.status} <span className="ml-0.5 font-mono tabular-nums">{c.count}</span>
                  </button>
                ))}
                {errorCount > 0 && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void runBatch('retry-all-errors')}
                    className="ml-auto inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-(--stats-amber-line) bg-(--stats-amber-tint) px-3 py-1.5 font-semibold text-(--stats-amber) transition-colors hover:bg-(--stats-amber-tint) disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <RotateCcw className="size-3.5" />
                    一键重试全部失败 ({errorCount})
                  </button>
                )}
              </div>

              {productFilter && (
                <div className="mt-3 flex items-center gap-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-(--stats-line) bg-(--stats-tint) px-3 py-1 font-semibold text-(--stats-cyan)">
                    当前筛选产品：{productFilter}
                    <button
                      type="button"
                      onClick={() => {
                        setProductFilter('');
                        setOffset(0);
                      }}
                      className="cursor-pointer rounded-full p-0.5 hover:bg-(--stats-raised)"
                      aria-label="清除产品筛选"
                    >
                      <X className="size-3" />
                    </button>
                  </span>
                </div>
              )}

              <div className="mt-3.5 flex flex-wrap items-center gap-2.5">
                <label className="relative min-w-[min(14rem,100%)] flex-1">
                  <Search className="pointer-events-none absolute left-3.5 top-2.5 size-4 text-(--stats-muted)" />
                  <input
                    aria-label="搜索文案与产品"
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value);
                      setOffset(0);
                    }}
                    placeholder="搜索产品名称、常用表达或文案思路…"
                    className={`${inputClass} pl-9`}
                  />
                </label>
                <select
                  aria-label="来源筛选"
                  value={sourceFilter}
                  onChange={(e) => {
                    setSourceFilter(e.target.value);
                    setOffset(0);
                  }}
                  className={`${inputClass} !w-auto cursor-pointer`}
                >
                  <option value="">全部来源</option>
                  {Object.entries(sourceNames).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="学习状态"
                  value={status}
                  onChange={(e) => {
                    setStatus(e.target.value);
                    setOffset(0);
                  }}
                  className={`${inputClass} !w-auto cursor-pointer`}
                >
                  <option value="">全部状态</option>
                  {Object.entries(statusNames).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>

              {/* Batch Selection Bar */}
              {(data?.records.length || 0) > 0 && (
                <div
                  className={`mt-3.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2 text-xs transition-colors ${
                    selectedIds.size > 0
                      ? 'border-(--stats-line) bg-(--stats-tint) text-(--stats-cyan)'
                      : 'border-(--stats-line-subtle) bg-(--stats-inset) text-(--stats-secondary)'
                  }`}
                >
                  <button
                    type="button"
                    onClick={toggleSelectAll}
                    className="inline-flex cursor-pointer items-center gap-2 font-medium hover:text-(--stats-cyan)"
                  >
                    {selectedIds.size > 0 && selectedIds.size === (data?.records.length || 0) ? (
                      <CheckSquare className="size-4 text-(--stats-cyan)" />
                    ) : (
                      <Square className="size-4 text-(--stats-muted)" />
                    )}
                    {selectedIds.size > 0 ? `已选择 ${selectedIds.size} 条记录` : '全选当前页'}
                  </button>
                  {selectedIds.size > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void runBatch('approve')}
                        className="cursor-pointer rounded-lg bg-(--stats-cyan) px-3 py-1 font-medium text-(--stats-on-accent) transition-colors hover:bg-(--stats-cyan-hover) disabled:opacity-40"
                      >
                        批量确认启用
                      </button>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void runBatch('disable')}
                        className="cursor-pointer rounded-lg border border-(--stats-line) bg-(--stats-panel) px-3 py-1 font-medium text-(--stats-secondary) transition-colors hover:bg-(--stats-inset) disabled:opacity-40"
                      >
                        批量停用
                      </button>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void runBatch('retry')}
                        className="cursor-pointer rounded-lg border border-(--stats-amber-line) bg-(--stats-amber-tint) px-3 py-1 font-medium text-(--stats-amber) transition-colors hover:bg-(--stats-amber-tint) disabled:opacity-40"
                      >
                        批量重试
                      </button>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void runBatch('delete')}
                        className="cursor-pointer rounded-lg border border-(--stats-red-line) bg-(--stats-red-tint) px-3 py-1 font-medium text-(--stats-red) transition-colors hover:bg-(--stats-red-tint) disabled:opacity-40"
                      >
                        批量删除
                      </button>
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* Records List */}
            <div className="space-y-3">
              {data?.records.map((row) => {
                const checked = selectedIds.has(row.id);
                const bp = row.analysis?.blueprint;
                const bpSummary = [bp?.hook, bp?.story, bp?.closing].filter(Boolean).join(' → ');
                const badgeStyle = getStatusBadge(row.status);
                return (
                  <article
                    key={row.id}
                    className={`flex items-start gap-3.5 rounded-xl border bg-(--stats-panel) p-4 transition-colors sm:p-5 ${
                      checked
                        ? 'border-(--stats-cyan) bg-(--stats-tint) ring-1 ring-(--stats-cyan)/20'
                        : 'border-(--stats-line-subtle) hover:border-(--stats-line)'
                    }`}
                  >
                    <button
                      type="button"
                      aria-label="选择记录"
                      onClick={() => toggleSelect(row.id)}
                      className="mt-1 shrink-0 cursor-pointer text-(--stats-muted) transition-colors hover:text-(--stats-cyan)"
                    >
                      {checked ? <CheckSquare className="size-4 text-(--stats-cyan)" /> : <Square className="size-4" />}
                    </button>

                    <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => open(row)}
                      className="w-full min-w-0 cursor-pointer text-left focus-visible:outline-none"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-(--stats-ink)">
                            {row.analysis?.product?.name || '待识别产品'}
                          </h2>
                          {row.starred && (
                            <span className="inline-flex items-center gap-0.5 rounded-md bg-(--stats-amber-tint) px-2 py-0.5 text-[11px] font-semibold text-(--stats-amber)">
                              <Flame className="size-3" />爆款
                            </span>
                          )}
                          {row.analysis?.product?.category && (
                            <span className="rounded-md bg-(--stats-inset) px-2 py-0.5 text-[11px] font-medium text-(--stats-secondary)">
                              {row.analysis.product.category}
                            </span>
                          )}
                          {row.humanEdited && (
                            <span className="rounded-md bg-(--stats-tint) px-2 py-0.5 text-[11px] font-medium text-(--stats-sky)">
                              人工修订
                            </span>
                          )}
                        </div>
                        <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${badgeStyle.badge}`}>
                          <span className={`size-1.5 rounded-full ${badgeStyle.dot}`} />
                          {statusNames[row.status] || row.status}
                        </span>
                      </div>

                      {bpSummary && (
                        <div className="mt-2.5 flex items-center gap-2 rounded-xl bg-(--stats-tint) px-3 py-1.5 text-xs text-(--stats-cyan)">
                          <Sparkles className="size-3.5 shrink-0 text-(--stats-cyan)" />
                          <span className="line-clamp-1 font-medium">{bpSummary}</span>
                        </div>
                      )}

                      <p className="mt-2.5 line-clamp-2 text-sm leading-6 text-(--stats-secondary)">
                        {row.analysis?.expressions?.join(' / ') || row.text}
                      </p>

                      <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] text-(--stats-muted)">
                        <span className="rounded-md border border-(--stats-line) bg-(--stats-inset) px-2 py-0.5 font-medium text-(--stats-secondary)">
                          {sourceNames[row.source] || row.source}
                        </span>
                        <span className="font-mono tabular-nums">{new Date(row.updatedAt).toLocaleString('zh-CN')}</span>
                        {row.error && <span className="font-medium text-(--stats-red)">· {row.error}</span>}
                      </div>
                    </button>
                    {renderReferenceDetails('sample', row.id, row.referenceUsage)}
                    </div>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void toggleStar(row)}
                      title={row.starred ? '取消爆款标记' : '标为爆款 / 跑量有效（检索与归纳高权重）'}
                      aria-label={row.starred ? '取消爆款标记' : '标为爆款'}
                      className={`mt-0.5 shrink-0 cursor-pointer rounded-xl border p-2 transition-colors disabled:opacity-40 ${
                        row.starred
                          ? 'border-(--stats-amber-line) bg-(--stats-amber-tint) text-(--stats-amber) hover:bg-(--stats-amber-tint)'
                          : 'border-transparent text-(--stats-muted) hover:border-(--stats-amber-line) hover:bg-(--stats-amber-tint) hover:text-(--stats-amber)'
                      }`}
                    >
                      <Flame className="size-4" />
                    </button>
                  </article>
                );
              })}
            </div>

            {!loading && data?.total === 0 && (
              <div className="rounded-[22px] border border-dashed border-(--stats-line) bg-(--stats-panel) px-6 py-14 text-center">
                <span className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-(--stats-tint) text-(--stats-cyan)">
                  <BookOpen className="size-5" />
                </span>
                <p className="mt-3 text-sm font-semibold text-(--stats-ink)">
                  {search || status || sourceFilter || productFilter ? '没有符合当前条件的记录' : '还没有学习记录'}
                </p>
                <p className="mx-auto mt-1 max-w-md text-xs leading-6 text-(--stats-muted)">
                  {search || status || sourceFilter || productFilter
                    ? '可以尝试调整筛选条件或清空搜索关键词。'
                    : '同事正常使用声音克隆、音色转移或文案转移后，文案会自动沉淀并在这里提炼学习。'}
                </p>
                {(search || status || sourceFilter || productFilter) && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearch('');
                      setStatus('');
                      setSourceFilter('');
                      setProductFilter('');
                      setOffset(0);
                    }}
                    className="mt-4 cursor-pointer rounded-xl border border-(--stats-line) bg-(--stats-panel) px-4 py-1.5 text-xs font-medium text-(--stats-secondary) transition-colors hover:bg-(--stats-inset)"
                  >
                    重置全部筛选
                  </button>
                )}
              </div>
            )}

            {/* Pagination Footer */}
            <div className="flex flex-wrap items-center justify-between gap-3 px-1 pt-2 text-xs text-(--stats-muted)">
              <span className="font-mono tabular-nums">
                共 {data?.total || 0} 条 · 当前第 {Math.floor(offset / 30) + 1} 页
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={offset === 0 || loading}
                  onClick={() => setOffset((x) => Math.max(0, x - 30))}
                  className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-xl border border-(--stats-line) bg-(--stats-panel) px-3 font-medium text-(--stats-secondary) transition-colors hover:bg-(--stats-inset) disabled:cursor-not-allowed disabled:opacity-35"
                >
                  <ChevronLeft className="size-3.5" />
                  上一页
                </button>
                <button
                  type="button"
                  disabled={loading || offset + 30 >= (data?.total || 0)}
                  onClick={() => setOffset((x) => x + 30)}
                  className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-xl border border-(--stats-line) bg-(--stats-panel) px-3 font-medium text-(--stats-secondary) transition-colors hover:bg-(--stats-inset) disabled:cursor-not-allowed disabled:opacity-35"
                >
                  下一页
                  <ChevronRight className="size-3.5" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: PRODUCTS VIEW & MERGE */}
        {tab === 'products' && (
          <div className="space-y-4">
            <section className={`${cardClass} p-5`}>
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-start gap-3">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-(--stats-tint) text-(--stats-cyan)">
                    <GitMerge className="size-4" />
                  </span>
                  <div>
                    <h2 className="text-[15px] font-semibold text-(--stats-ink)">产品名称归并</h2>
                    <p className="mt-0.5 text-xs text-(--stats-muted)">
                      模型自动识别的产品名可能存在别名（如“曾国藩摆台”与“曾国藩语录摆件”），勾选多个产品后可一键合并为统一标准名
                    </p>
                  </div>
                </div>
                {mergeSelected.size > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      value={mergeTarget}
                      onChange={(e) => setMergeTarget(e.target.value)}
                      placeholder="输入标准产品名"
                      className="h-9 w-48 rounded-xl border border-(--stats-line) bg-(--stats-panel) px-3 text-xs text-(--stats-ink) outline-none focus:border-(--stats-cyan) focus:ring-4 focus:ring-(--stats-cyan)/10"
                    />
                    <button
                      type="button"
                      disabled={saving || !mergeTarget.trim()}
                      onClick={() => void mergeProducts()}
                      className="h-9 cursor-pointer rounded-xl bg-(--stats-cyan) px-4 text-xs font-medium text-(--stats-on-accent) transition-colors hover:bg-(--stats-cyan-hover) disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      合并所选 ({mergeSelected.size})
                    </button>
                  </div>
                )}
              </div>
            </section>

            {products.length === 0 ? (
              <div className="rounded-[22px] border border-dashed border-(--stats-line) bg-(--stats-panel) px-6 py-14 text-center">
                <span className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-(--stats-tint) text-(--stats-cyan)">
                  <Layers className="size-5" />
                </span>
                <p className="mt-3 text-sm font-semibold text-(--stats-ink)">还没有识别出产品</p>
                <p className="mt-1 text-xs text-(--stats-muted)">等待后台提炼完成后，这里会按产品自动聚合展示。</p>
              </div>
            ) : (
              <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
                {products.map((p) => {
                  const checked = mergeSelected.has(p.name);
                  const readyPct = p.count > 0 ? Math.round((p.readyCount / p.count) * 100) : 0;
                  return (
                    <article
                      key={p.name}
                      className={`flex flex-col justify-between rounded-xl border bg-(--stats-panel) p-4 transition-colors ${
                        checked ? 'border-(--stats-cyan) bg-(--stats-tint) ring-1 ring-(--stats-cyan)/20' : 'border-(--stats-line-subtle) hover:border-(--stats-line)'
                      }`}
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setMergeSelected((prev) => {
                                const next = new Set(prev);
                                if (next.has(p.name)) next.delete(p.name);
                                else next.add(p.name);
                                if (!mergeTarget) setMergeTarget(p.name);
                                return next;
                              });
                            }}
                            className="flex cursor-pointer items-center gap-2 text-left text-sm font-semibold text-(--stats-ink) transition-colors hover:text-(--stats-cyan)"
                          >
                            {checked ? (
                              <CheckSquare className="size-4 shrink-0 text-(--stats-cyan)" />
                            ) : (
                              <Square className="size-4 shrink-0 text-(--stats-muted)" />
                            )}
                            <span>{p.name}</span>
                          </button>
                          <span className="shrink-0 rounded-full bg-(--stats-inset) px-2 py-0.5 font-mono text-[11px] font-semibold text-(--stats-secondary) tabular-nums">
                            {p.count} 条
                          </span>
                        </div>

                        {p.categories.length > 0 && (
                          <div className="mt-3 flex flex-wrap gap-1.5">
                            {p.categories.map((cat) => (
                              <span
                                key={cat}
                                className="rounded-md border border-(--stats-line) bg-(--stats-inset) px-2 py-0.5 text-[11px] font-medium text-(--stats-secondary)"
                              >
                                {cat}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="mt-4 border-t border-(--stats-line-subtle) pt-3">
                        <div className="flex items-center justify-between text-[11px] text-(--stats-muted)">
                          <span className="font-mono tabular-nums">
                            已启用 {p.readyCount} · 待确认 {p.reviewCount}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setProductFilter(p.name);
                              setTab('records');
                              setOffset(0);
                            }}
                            className="inline-flex cursor-pointer items-center gap-1 font-semibold text-(--stats-cyan) hover:underline"
                          >
                            查看记录
                            <ArrowRight className="size-3" />
                          </button>
                        </div>
                        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-(--stats-inset)">
                          <div
                            className="h-full rounded-full bg-(--stats-cyan) transition-[width] duration-300"
                            style={{ width: `${readyPct}%` }}
                          />
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 3: TEAM PLAYBOOK */}
        {tab === 'playbook' && (
          <div className="space-y-4">
            <section className="rounded-xl border border-(--stats-line) bg-(--stats-panel) p-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="max-w-2xl">
                  <div className="flex items-center gap-2">
                    <Sparkles className="size-4 text-(--stats-cyan)" />
                    <h2 className="text-[15px] font-semibold text-(--stats-ink)">团队通用文案思路（跨品类共用）</h2>
                  </div>
                  <p className="mt-1.5 text-xs leading-6 text-(--stats-secondary)">
                    贴画、挂画、摆台形态不同但底层文案思路相通。这里沉淀团队共用的开头抓手、寓意讲法、节奏与风格，供文案转移与后续主动创作统一读取；人工编写的条目永不被自动覆盖。
                  </p>
                </div>
                <button
                  type="button"
                  disabled={synthesizing || !synthesisConnected || !data?.configured || (pendingCount ?? 0) < 3}
                  onClick={() => void synthesizePlaybook()}
                  title={(pendingCount ?? 0) < 3 ? '至少需要 3 条新增有效样本' : ''}
                  className="inline-flex h-10 shrink-0 cursor-pointer items-center gap-1.5 rounded-xl bg-(--stats-cyan) px-4 text-xs font-medium text-(--stats-on-accent) transition-colors hover:bg-(--stats-cyan-hover) disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Sparkles className={`size-3.5 ${synthesizing ? 'animate-spin motion-reduce:animate-none' : ''}`} />
                  {synthesisSubmitting ? '正在提交…' : synthesisRunning ? '后台归纳中…' : unresolved ? '忽略上次未决状态并重新归纳' : '归纳新增样本'}
                </button>
              </div>
              {synthesisConnected && pendingCount != null && (
                <div
                  className={
                    pendingCount >= 3
                      ? 'mt-3.5 inline-flex flex-wrap items-center gap-2 rounded-xl border border-blue-200/95 bg-gradient-to-r from-[#eff6ff] to-[#e4f2fe] px-3.5 py-2 text-[13px] font-medium text-[#102945] shadow-[0_4px_12px_-6px_rgba(16,94,198,0.26),inset_0_1px_0_rgba(255,255,255,0.9)]'
                      : 'mt-3 inline-flex flex-wrap items-center gap-2 rounded-xl border border-(--stats-line-subtle) bg-(--stats-inset) px-3 py-1.5 text-xs font-medium text-(--stats-secondary)'
                  }
                >
                  <span
                    className={
                      pendingCount >= 3
                        ? 'size-2 shrink-0 rounded-full bg-[#105ec6] shadow-[0_0_0_3px_rgba(16,94,198,0.18)]'
                        : 'size-1.5 shrink-0 rounded-full bg-slate-400'
                    }
                    aria-hidden="true"
                  />
                  {pendingCount === 0 ? (
                    <span>暂无新增有效样本，无需重复归纳。</span>
                  ) : pendingCount < 3 ? (
                    <span>
                      新增 <strong className="font-mono font-bold text-[#102945] tabular-nums">{pendingCount}</strong> 条有效样本，还差{' '}
                      <strong className="font-mono font-bold text-[#105ec6] tabular-nums">{3 - pendingCount}</strong> 条即可归纳。
                    </span>
                  ) : (
                    <span>
                      新增 <strong className="mx-0.5 font-mono text-sm font-extrabold text-[#105ec6] tabular-nums">{pendingCount}</strong> 条有效样本，本次最多归纳{' '}
                      <strong className="mx-0.5 font-mono text-sm font-extrabold text-[#105ec6] tabular-nums">{Math.min(40, pendingCount)}</strong> 条，
                      <span className="text-[#324f70]">手动发起后才会调用模型。</span>
                    </span>
                  )}
                </div>
              )}
              {unresolved && <p className="mt-2 text-xs text-(--stats-amber)">上次请求可能已计费，系统不会自动重试。重新归纳可能再次计费。</p>}
              {(synthesizing || synthesisJob || synthesisSubmitError || synthesisStatusError) && (
                <div role="status" className="mt-3 space-y-2 rounded-xl border border-(--stats-line-subtle) bg-(--stats-tint) px-3.5 py-3 text-xs leading-5 text-(--stats-secondary)">
                  {synthesizing && (
                    <div className="flex flex-wrap items-center gap-4">
                      <ThinkingOrbAnimation width={136} height={80} label="正在归纳中" />
                      <div className="min-w-[200px] flex-1 space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="relative flex size-2">
                            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-indigo-400 opacity-75 motion-reduce:animate-none" />
                            <span className="relative inline-flex size-2 rounded-full bg-indigo-500" />
                          </span>
                          <span className="text-[13px] font-semibold text-(--stats-ink)">
                            {synthesisSubmitting ? '正在提交归纳任务…' : '正在归纳新增样本…'}
                          </span>
                        </div>
                        <p className="text-xs leading-5 text-(--stats-secondary)">
                          模型正在提炼团队通用的开头思路、表达与避用偏好，离开页面或刷新后回来仍可查看结果。
                        </p>
                      </div>
                    </div>
                  )}
                  {!synthesizing && synthesisJob?.status === 'completed' && (
                    <p>最近一次归纳完成。{synthesisJob.added ? `新增 ${synthesisJob.added} 条团队写法。` : '没有需要增补的新写法。'}</p>
                  )}
                  {!synthesizing && (synthesisJob?.status === 'failed' || synthesisJob?.status === 'interrupted') && (
                    <p className="text-(--stats-amber)">{synthesisJob.error}</p>
                  )}
                  {synthesisSubmitError && <p className="text-(--stats-amber)">{synthesisSubmitError}</p>}
                  {synthesisStatusError && <p className="text-(--stats-amber)">暂时无法更新归纳状态：{synthesisStatusError}。页面会自动再查。</p>}
                </div>
              )}
            </section>

            {/* Add New Playbook Rule */}
            <section className={`${cardClass} p-4`}>
              <div className="flex flex-wrap items-center gap-2.5">
                <select
                  aria-label="写法维度"
                  value={newDimension}
                  onChange={(e) => setNewDimension(e.target.value)}
                  className={`${inputClass} !w-auto cursor-pointer`}
                >
                  {Object.entries(dimensionNames).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
                <input
                  value={newContent}
                  onChange={(e) => setNewContent(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void addPlaybookItem();
                  }}
                  placeholder="写一条团队通用的文案思路（例：开头先抛生活场景痛点，再引出画心寓意，句子简短顺口）"
                  className={`${inputClass} min-w-60 flex-1`}
                  maxLength={180}
                />
                <button
                  type="button"
                  disabled={saving || !newContent.trim()}
                  onClick={() => void addPlaybookItem()}
                  className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl bg-(--stats-cyan) px-4 text-xs font-medium text-(--stats-on-accent) transition-colors hover:bg-(--stats-cyan) disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Plus className="size-3.5" />
                  添加
                </button>
              </div>
            </section>

            {playbook.length === 0 ? (
              <div className="rounded-[22px] border border-dashed border-(--stats-line) bg-(--stats-panel) px-6 py-14 text-center">
                <span className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-(--stats-tint) text-(--stats-cyan)">
                  <Sparkles className="size-5" />
                </span>
                <p className="mt-3 text-sm font-semibold text-(--stats-ink)">还没有团队通用写法</p>
                <p className="mx-auto mt-1 max-w-md text-xs leading-6 text-(--stats-muted)">
                  可以直接在上方手写几条核心思路，或积累至少 3 条新增有效样本后点击「归纳新增样本」。
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {playbook.map((item) => {
                  const isEditing = editingPlaybookId === item.id;
                  const dimClass = dimensionBadgeClass[item.dimension] || dimensionBadgeClass.general;
                  return (
                    <article
                      key={item.id}
                      className={`rounded-xl border bg-(--stats-panel) p-4 transition-colors ${
                        item.enabled ? 'border-(--stats-line-subtle)' : 'border-(--stats-line-subtle) opacity-60'
                      }`}
                    >
                      {isEditing ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            value={editingPlaybookDim}
                            onChange={(e) => setEditingPlaybookDim(e.target.value)}
                            className={`${inputClass} !w-auto cursor-pointer`}
                          >
                            {Object.entries(dimensionNames).map(([k, v]) => (
                              <option key={k} value={k}>
                                {v}
                              </option>
                            ))}
                          </select>
                          <input
                            value={editingPlaybookContent}
                            onChange={(e) => setEditingPlaybookContent(e.target.value)}
                            className={`${inputClass} min-w-52 flex-1`}
                            maxLength={180}
                          />
                          <button
                            type="button"
                            disabled={saving || !editingPlaybookContent.trim()}
                            onClick={() =>
                              void savePlaybookEdit(item, {
                                dimension: editingPlaybookDim,
                                content: editingPlaybookContent.trim(),
                              }, playbookEditVersion.current)
                            }
                            className="h-9 cursor-pointer rounded-xl bg-(--stats-cyan) px-4 text-xs font-medium text-(--stats-on-accent) transition-colors hover:bg-(--stats-cyan-hover) disabled:opacity-40"
                          >
                            保存
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingPlaybookId(null)}
                            className="h-9 cursor-pointer rounded-xl border border-(--stats-line) bg-(--stats-panel) px-3.5 text-xs font-medium text-(--stats-secondary) hover:bg-(--stats-inset)"
                          >
                            取消
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-start justify-between gap-4">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2 text-[11px]">
                              <span className={`rounded-md border px-2 py-0.5 font-semibold ${dimClass}`}>
                                {dimensionNames[item.dimension] || item.dimension}
                              </span>
                              <span className="font-medium text-(--stats-muted)">
                                {item.source === 'human' ? '人工维护' : '模型归纳'}
                              </span>
                              {!item.enabled && <span className="font-semibold text-(--stats-amber)">
                                {item.disabledReason === 'similar_pending' ? '与停用写法相似，待人工决定是否启用' :
                                  item.disabledReason === 'source_invalidated' ? '来源已失效，已暂停' : '人工停用'}
                              </span>}
                            </div>
                            <p className="mt-2 text-sm leading-6 text-(--stats-secondary)">{item.content}</p>
                            {renderReferenceDetails('playbook', item.id, item.referenceUsage)}
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5 text-xs">
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => void savePlaybookEdit(item, { enabled: !item.enabled })}
                              className="cursor-pointer rounded-lg border border-(--stats-line) bg-(--stats-panel) px-2.5 py-1 text-xs font-medium text-(--stats-secondary) transition-colors hover:bg-(--stats-inset)"
                            >
                              {item.enabled ? '停用' : '启用'}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                playbookEditVersion.current = item.updatedAt;
                                setEditingPlaybookId(item.id);
                                setEditingPlaybookContent(item.content);
                                setEditingPlaybookDim(item.dimension);
                              }}
                              className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-(--stats-line) bg-(--stats-panel) px-2.5 py-1 text-xs font-medium text-(--stats-secondary) transition-colors hover:bg-(--stats-inset)"
                            >
                              <Pencil className="size-3" />
                              编辑
                            </button>
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => void deletePlaybookItem(item.id)}
                              className="cursor-pointer rounded-lg p-1.5 text-(--stats-muted) transition-colors hover:bg-(--stats-red-tint) hover:text-(--stats-red)"
                              aria-label="删除"
                            >
                              <Trash2 className="size-3.5" />
                            </button>
                          </div>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}
        </div>
      </main>

      {/* RECORD EDIT DRAWER (Sticky Header + Scrollable Body + Sticky Footer) */}
      {editing && (
        <GlacierDialog titleId="learning-edit-title" drawer busy={saving} onDismiss={() => setEditing(null)}>
          <section className="flex h-full min-h-0 w-full flex-col bg-(--stats-inset)">
            {/* Drawer Header */}
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-(--stats-line-subtle) bg-(--stats-panel) px-6 py-4">
              <div className="flex items-center gap-2.5">
                <h2 id="learning-edit-title" className="inline-flex items-center gap-2 text-base font-semibold text-(--stats-ink)"><Pencil className="size-4 text-(--stats-cyan)" aria-hidden="true" />编辑学习记录</h2>
                <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${getStatusBadge(editing.status).badge}`}>
                  <span className={`size-1.5 rounded-full ${getStatusBadge(editing.status).dot}`} />
                  {statusNames[editing.status] || editing.status}
                </span>
              </div>
              <button
                type="button"
                disabled={saving}
                aria-label="关闭学习记录"
                onClick={() => setEditing(null)}
                className="cursor-pointer rounded-lg p-1.5 text-(--stats-muted) transition-colors hover:bg-(--stats-inset) hover:text-(--stats-secondary)"
              >
                <X className="size-5" />
              </button>
            </div>

            {/* Drawer Body */}
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-5 sm:px-6">
              <p className="text-xs leading-5 text-(--stats-muted)">
                产品不确定时可保留“待确认”；确认启用后才会参与改写和创作参考。常用表达每行一条（最多 8 条），单篇写法最多 4 条。
              </p>

              {/* Product Profile Group */}
              <div className="rounded-2xl border border-(--stats-line-subtle) bg-(--stats-panel) p-4">
                <p className="mb-3 text-xs font-semibold text-(--stats-ink)">产品信息</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  {Object.entries(fields).map(([key, label]) => (
                    <label key={key} className="block text-xs font-medium text-(--stats-muted)">
                      {label}
                      <input
                        maxLength={120}
                        className={`${inputClass} mt-1`}
                        value={draft.product[key] || ''}
                        onChange={(e) => setDraft({ ...draft, product: { ...draft.product, [key]: e.target.value } })}
                      />
                    </label>
                  ))}
                </div>
              </div>

              {/* Copywriting Blueprint Group */}
              <div className="rounded-2xl border border-(--stats-line-subtle) bg-(--stats-panel) p-4">
                <p className="mb-3 text-xs font-semibold text-(--stats-ink)">文案思路结构（供后续主动创作学习）</p>
                <div className="space-y-3">
                  <label className="block text-xs font-medium text-(--stats-muted)">
                    开头抓手
                    <input
                      maxLength={160}
                      className={`${inputClass} mt-1`}
                      placeholder="这篇文案怎么切入、怎么抓人注意"
                      value={draft.blueprint?.hook || ''}
                      onChange={(e) =>
                        setDraft({ ...draft, blueprint: { ...emptyBlueprint, ...draft.blueprint, hook: e.target.value } })
                      }
                    />
                  </label>
                  <label className="block text-xs font-medium text-(--stats-muted)">
                    寓意 / 情绪展开
                    <input
                      maxLength={220}
                      className={`${inputClass} mt-1`}
                      placeholder="如何讲故事、托寓意或打动用户"
                      value={draft.blueprint?.story || ''}
                      onChange={(e) =>
                        setDraft({ ...draft, blueprint: { ...emptyBlueprint, ...draft.blueprint, story: e.target.value } })
                      }
                    />
                  </label>
                  <label className="block text-xs font-medium text-(--stats-muted)">
                    收尾引导
                    <input
                      maxLength={160}
                      className={`${inputClass} mt-1`}
                      placeholder="结尾怎么收束或引导下单"
                      value={draft.blueprint?.closing || ''}
                      onChange={(e) =>
                        setDraft({ ...draft, blueprint: { ...emptyBlueprint, ...draft.blueprint, closing: e.target.value } })
                      }
                    />
                  </label>
                </div>
              </div>

              {/* Expressions & Rules Group */}
              <div className="space-y-4 rounded-2xl border border-(--stats-line-subtle) bg-(--stats-panel) p-4">
                <label className="block text-xs font-semibold text-(--stats-ink)">
                  常用表达
                  <textarea
                    className={`${inputClass} mt-1.5 min-h-28 resize-y`}
                    value={expressions}
                    onChange={(e) => setExpressions(e.target.value)}
                  />
                </label>
                <label className="block text-xs font-semibold text-(--stats-ink)">
                  单篇写法习惯
                  <textarea
                    className={`${inputClass} mt-1.5 min-h-20 resize-y`}
                    value={rules}
                    onChange={(e) => setRules(e.target.value)}
                  />
                </label>
                <label className="block text-xs font-semibold text-(--stats-ink)">
                  改稿去 AI 味偏好（来自初稿→终稿差异）
                  <textarea
                    className={`${inputClass} mt-1.5 min-h-20 resize-y`}
                    placeholder="例：少用“彰显尊贵”，改成“摆在桌上真耐看”"
                    value={diffPreferences}
                    onChange={(e) => setDiffPreferences(e.target.value)}
                  />
                </label>

                <div className="flex flex-wrap gap-6 border-t border-(--stats-line-subtle) pt-3 text-xs font-medium text-(--stats-secondary)">
                  <label className="flex cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={draft.uncertain}
                      onChange={(e) => setDraft({ ...draft, uncertain: e.target.checked })}
                      className="size-3.5 accent-[#7C3AED]"
                    />
                    归类待确认
                  </label>
                  <label className="flex cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={disabled}
                      onChange={(e) => setDisabled(e.target.checked)}
                      className="size-3.5 accent-[#7C3AED]"
                    />
                    停用此记录
                  </label>
                </div>
              </div>

              {/* Original Source Text */}
              <details className="rounded-2xl border border-(--stats-line-subtle) bg-(--stats-panel) p-4 text-xs" open>
                <summary className="cursor-pointer font-semibold text-(--stats-ink)">
                  提交原文 · {sourceNames[editing.source] || editing.source}
                </summary>
                <p className="mt-3 whitespace-pre-wrap leading-6 text-(--stats-secondary)">{editing.text}</p>
              </details>

              {editing.metadata?.original && (
                <details className="rounded-2xl border border-(--stats-line-subtle) bg-(--stats-panel) p-4 text-xs">
                  <summary className="cursor-pointer font-semibold text-(--stats-ink)">原音频文案与模型初稿</summary>
                  <p className="mt-3 whitespace-pre-wrap leading-6 text-(--stats-secondary)">原文：{editing.metadata.original}</p>
                  <p className="mt-3 whitespace-pre-wrap leading-6 text-(--stats-secondary)">初稿：{editing.metadata.draft}</p>
                </details>
              )}

              {editing.error && <p className="rounded-xl bg-(--stats-red-tint) px-3.5 py-2.5 text-xs font-medium text-(--stats-red)">{editing.error}</p>}
              {error && (
                <p role="alert" className="rounded-xl bg-(--stats-red-tint) px-3.5 py-2.5 text-xs font-medium text-(--stats-red)">
                  {error}
                </p>
              )}
            </div>

            {/* Sticky Drawer Footer */}
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-(--stats-line-subtle) bg-(--stats-panel) px-6 py-3.5">
              <button
                type="button"
                disabled={saving}
                onClick={() => void deleteOne(editing)}
                className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-(--stats-red-line) bg-(--stats-panel) px-3.5 text-xs font-medium text-(--stats-red) transition-colors hover:bg-(--stats-red-tint) disabled:opacity-40"
              >
                <Trash2 className="size-3.5" />
                删除记录
              </button>
              <div className="flex flex-wrap items-center gap-2">
                {!editing.humanEdited && ['error', 'review'].includes(editing.status) && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void retry(editing)}
                    className="h-9 cursor-pointer rounded-xl border border-(--stats-line) bg-(--stats-panel) px-3.5 text-xs font-medium text-(--stats-secondary) transition-colors hover:bg-(--stats-inset) disabled:opacity-40"
                  >
                    重新提炼
                  </button>
                )}
                {(draft.uncertain || editing.status === 'review' || editing.status === 'archived') && !disabled && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void save(true)}
                    className="inline-flex h-9 cursor-pointer items-center gap-1 rounded-xl bg-(--stats-green) px-4 text-xs font-medium text-(--stats-on-accent) transition-colors hover:bg-(--stats-green) disabled:opacity-40"
                  >
                    <Check className="size-3.5" />
                    确认并启用
                  </button>
                )}
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void save(false)}
                  className="h-9 cursor-pointer rounded-xl bg-(--stats-cyan) px-5 text-xs font-medium text-(--stats-on-accent) transition-colors hover:bg-(--stats-cyan-hover) disabled:opacity-40"
                >
                  {saving ? '保存中…' : '保存'}
                </button>
              </div>
            </div>
          </section>
        </GlacierDialog>
      )}
    </div>
  );
}
