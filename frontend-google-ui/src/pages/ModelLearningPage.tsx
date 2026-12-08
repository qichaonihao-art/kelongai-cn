import { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  Brain,
  Check,
  CheckCircle2,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flame,
  GitMerge,
  Layers,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import ModuleQuickNav, { type ModuleId } from '@/src/components/ModuleQuickNav';
import LearningReferenceReceipt, { type LearningReceipt } from '../components/LearningReferenceReceipt';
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
type PlaybookItem = {
  id: string;
  dimension: string;
  content: string;
  source: 'human' | 'auto';
  enabled: boolean;
  updatedAt: string;
};
type Result = {
  records: RecordItem[];
  total: number;
  counts: { status: string; count: number }[];
  sourceCounts?: { source: string; count: number }[];
  starredCount?: number;
  products?: ProductSummary[];
  playbook?: PlaybookItem[];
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
  hook: 'border-violet-200/80 bg-violet-50 text-violet-700',
  story: 'border-cyan-200/80 bg-cyan-50 text-cyan-800',
  closing: 'border-amber-200/80 bg-amber-50 text-amber-800',
  tone: 'border-rose-200/80 bg-rose-50 text-rose-700',
  avoid: 'border-orange-200/80 bg-orange-50 text-orange-800',
  general: 'border-slate-200 bg-slate-100 text-slate-700',
};
const emptyBlueprint: Blueprint = { hook: '', story: '', closing: '' };
const emptyAnalysis: Analysis = { product: {}, expressions: [], rules: [], diffPreferences: [], blueprint: emptyBlueprint, uncertain: true };

function getStatusBadge(status: string) {
  switch (status) {
    case 'ready':
      return { badge: 'border-emerald-200/80 bg-emerald-50 text-emerald-700', dot: 'bg-emerald-500' };
    case 'review':
      return { badge: 'border-amber-200/90 bg-amber-50 text-amber-800', dot: 'bg-amber-500' };
    case 'error':
      return { badge: 'border-red-200/90 bg-red-50 text-red-700', dot: 'bg-red-500' };
    case 'processing':
      return { badge: 'border-violet-200 bg-violet-50 text-violet-700', dot: 'bg-violet-500 animate-pulse motion-reduce:animate-none' };
    case 'disabled':
      return { badge: 'border-slate-200 bg-slate-100 text-slate-500', dot: 'bg-slate-400' };
    default:
      return { badge: 'border-slate-200 bg-slate-50 text-slate-600', dot: 'bg-slate-400' };
  }
}

async function request<T>(url: string, body?: unknown): Promise<T> {
  const response = await fetch(url, {
    credentials: 'include',
    ...(body !== undefined ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || '学习记录操作失败');
  return result;
}

export default function ModelLearningPage({ onBack, onNavigate }: { onBack: () => void; onNavigate: (page: ModuleId) => void }) {
  const [tab, setTab] = useState<'records' | 'products' | 'playbook'>('records');
  const [data, setData] = useState<Result | null>(null);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [sourceFilter, setSourceFilter] = useState('');
  const [productFilter, setProductFilter] = useState('');
  const [starredOnly, setStarredOnly] = useState(false);
  const [offset, setOffset] = useState(0);
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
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
  async function loadUsageHistory(id: string) {
    try {
      const res = await fetch(`/api/model-learning/reference-uses?${new URLSearchParams({ recordId: id })}`, { credentials: 'include' });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error || '使用记录暂不可用');
      setUsageHistory(prev => ({ ...prev, [id]: result }));
    } catch (error) { setUsageHistory(prev => ({ ...prev, [id]: { error: error instanceof Error ? error.message : '读取失败' } })); }
  }
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // Product merge state
  const [mergeSelected, setMergeSelected] = useState<Set<string>>(new Set());
  const [mergeTarget, setMergeTarget] = useState('');

  // Playbook editor state
  const [newDimension, setNewDimension] = useState('general');
  const [newContent, setNewContent] = useState('');
  const [synthesizing, setSynthesizing] = useState(false);
  const [editingPlaybookId, setEditingPlaybookId] = useState<string | null>(null);
  const [editingPlaybookContent, setEditingPlaybookContent] = useState('');
  const [editingPlaybookDim, setEditingPlaybookDim] = useState('general');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const timer = setTimeout(() => {
      const params = new URLSearchParams({
        search,
        status,
        source: sourceFilter,
        product: productFilter,
        offset: String(offset),
        ...(starredOnly ? { starred: '1' } : {}),
      });
      request<Result>(`/api/model-learning?${params}`)
        .then((result) => {
          if (!cancelled) {
            setData(result);
            setError('');
            setSelectedIds(new Set());
          }
        })
        .catch((e) => {
          if (!cancelled) setError(e.message);
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [search, status, sourceFilter, productFilter, starredOnly, offset, refresh]);

  const totalCount = data?.counts.reduce((s, c) => s + c.count, 0) || 0;
  const errorCount = data?.counts.find((c) => c.status === 'error')?.count || 0;
  const readyCount = data?.counts.find((c) => c.status === 'ready')?.count || 0;
  const reviewCount = data?.counts.find((c) => c.status === 'review')?.count || 0;
  const playbook = data?.playbook || [];
  const enabledPlaybookCount = playbook.filter((p) => p.enabled).length;
  const products = data?.products || [];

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
  }

  async function save(forceApprove = false) {
    if (!editing) return;
    setSaving(true);
    try {
      const nextAnalysis: Analysis = {
        ...draft,
        uncertain: forceApprove ? false : draft.uncertain,
        expressions: expressions.split('\n'),
        rules: rules.split('\n'),
        diffPreferences: diffPreferences.split('\n'),
      };
      await request('/api/model-learning/save', {
        id: editing.id,
        expectedUpdatedAt: editing.updatedAt,
        disabled: forceApprove ? false : disabled,
        analysis: nextAnalysis,
      });
      setEditing(null);
      setNotice(forceApprove ? '已确认并启用该学习记录' : '已保存修订');
      setRefresh((x) => x + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : '保存失败');
    } finally {
      setSaving(false);
    }
  }

  async function toggleStar(row: RecordItem) {
    setSaving(true);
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
    try {
      const res = await request<{ affected?: number }>('/api/model-learning/batch', { op, ids });
      setSelectedIds(new Set());
      const label = op === 'approve' ? '确认启用' : op === 'disable' ? '停用' : op === 'delete' ? '删除' : '重新入队';
      setNotice(`已完成批量${label}（${res.affected ?? ids.length} 条）`);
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

  async function savePlaybookEdit(item: PlaybookItem, patch: Partial<PlaybookItem>) {
    setSaving(true);
    try {
      await request('/api/model-learning/playbook/save', {
        id: item.id,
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
    setSaving(true);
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
    setSynthesizing(true);
    setError('');
    try {
      const res = await request<{ added: number }>('/api/model-learning/playbook/synthesize', {});
      setNotice(`已从已启用样本中归纳出 ${res.added} 条团队通用写法（人工条目已保留）`);
      setRefresh((x) => x + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : '自动归纳失败');
    } finally {
      setSynthesizing(false);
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
    'w-full rounded-xl border border-slate-200/90 bg-[#f8f9fb] px-3.5 py-2 text-sm text-slate-900 outline-none transition-colors placeholder:text-slate-400 focus:border-[#7C3AED] focus:bg-white focus:ring-4 focus:ring-[#7C3AED]/10 disabled:opacity-60';
  const cardClass =
    'rounded-[20px] border border-black/[0.06] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04),0_10px_28px_-14px_rgba(15,23,42,0.08)]';

  return (
    <div className="flex min-h-screen flex-col bg-[#f7f8fa] text-[#1E1B4B]">
      {/* Sticky Minimal Glass Top Bar */}
      <header className="sticky top-0 z-30 flex min-h-14 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-black/[0.06] bg-white/85 px-4 py-2 backdrop-blur-md md:px-6">
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <HomeBackButton onClick={onBack} />
          <ModuleQuickNav current="learning" onNavigate={onNavigate} />
        </div>
        <div className="flex items-center gap-2.5">
          <div className="hidden items-center gap-2 rounded-full bg-violet-50 px-3 py-1 text-xs font-medium text-violet-700 sm:flex">
            <span
              className={`size-1.5 rounded-full ${
                data?.running ? 'animate-pulse bg-[#7C3AED] motion-reduce:animate-none' : 'bg-emerald-500'
              }`}
            />
            <span>{data?.running ? '后台提炼中' : '空闲时自动学习'}</span>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={() => setRefresh((x) => x + 1)}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:border-violet-200 hover:bg-violet-50/50 hover:text-violet-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7C3AED]/30 disabled:cursor-not-allowed disabled:opacity-40"
            aria-label="刷新学习记录"
          >
            <RefreshCw className={`size-3.5 ${loading ? 'animate-spin motion-reduce:animate-none' : ''}`} />
            <span className="hidden sm:inline">刷新</span>
          </button>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[74rem] flex-1 space-y-5 px-4 pb-20 pt-6 md:px-6">
        {/* Page Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 px-1">
          <div className="flex items-center gap-3.5">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-[#7C3AED]/[0.1] text-[#7C3AED]">
              <Brain className="size-5" strokeWidth={2} />
            </span>
            <div>
              <h1 className="text-xl font-semibold tracking-[-0.025em] text-[#1E1B4B]">模型学习</h1>
              <p className="mt-0.5 text-xs text-slate-500">
                沉淀团队的跨品类文案思路与产品表达，供文案转移与创作模块调用，人工修订永不被覆盖
              </p>
            </div>
          </div>

          {/* Segmented View Tabs */}
          <div className="inline-flex flex-wrap items-center gap-1 rounded-xl bg-slate-200/60 p-1" role="tablist" aria-label="模型学习视图">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'records'}
              onClick={() => setTab('records')}
              className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7C3AED]/30 ${
                tab === 'records'
                  ? 'bg-white text-[#7C3AED] shadow-[0_1px_2px_rgba(15,23,42,0.08)]'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <BookOpen className="size-3.5" />
              学习记录
              <span className="font-mono text-[11px] opacity-75 tabular-nums">{totalCount}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'products'}
              onClick={() => setTab('products')}
              className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7C3AED]/30 ${
                tab === 'products'
                  ? 'bg-white text-[#7C3AED] shadow-[0_1px_2px_rgba(15,23,42,0.08)]'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Layers className="size-3.5" />
              按产品查看
              <span className="font-mono text-[11px] opacity-75 tabular-nums">{products.length}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'playbook'}
              onClick={() => setTab('playbook')}
              className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7C3AED]/30 ${
                tab === 'playbook'
                  ? 'bg-white text-[#7C3AED] shadow-[0_1px_2px_rgba(15,23,42,0.08)]'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Sparkles className="size-3.5" />
              团队通用写法
              <span className="font-mono text-[11px] opacity-75 tabular-nums">{enabledPlaybookCount}</span>
            </button>
          </div>
        </div>

        {/* Overview KPI Strip */}
        <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <button
            type="button"
            onClick={() => {
              setTab('records');
              setStatus('');
              setOffset(0);
            }}
            className={`${cardClass} cursor-pointer p-4 text-left transition-colors hover:border-violet-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7C3AED]/30`}
          >
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>累计学习样本</span>
              <BookOpen className="size-3.5 text-[#7C3AED]" />
            </div>
            <div className="mt-2 font-mono text-2xl font-bold tracking-tight text-[#1E1B4B] tabular-nums">{totalCount}</div>
            <p className="mt-1 text-[11px] text-slate-400">覆盖 {products.length} 个已识别产品</p>
          </button>

          <button
            type="button"
            onClick={() => {
              setTab('records');
              setStatus('ready');
              setOffset(0);
            }}
            className={`${cardClass} cursor-pointer p-4 text-left transition-colors hover:border-emerald-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/30`}
          >
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>已启用参考</span>
              <CheckCircle2 className="size-3.5 text-emerald-600" />
            </div>
            <div className="mt-2 font-mono text-2xl font-bold tracking-tight text-emerald-700 tabular-nums">{readyCount}</div>
            <p className="mt-1 text-[11px] text-slate-400">可参与改写与创作参考，不代表已实际发送</p>
          </button>

          <button
            type="button"
            onClick={() => {
              setTab('records');
              setStatus('review');
              setOffset(0);
            }}
            className={`${cardClass} cursor-pointer p-4 text-left transition-colors hover:border-amber-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/30`}
          >
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>待人工确认</span>
              <Clock className="size-3.5 text-amber-600" />
            </div>
            <div className="mt-2 font-mono text-2xl font-bold tracking-tight text-amber-700 tabular-nums">{reviewCount}</div>
            <p className="mt-1 text-[11px] text-slate-400">
              {errorCount > 0 ? `另有 ${errorCount} 条提炼失败待重试` : '核对后即可一键启用'}
            </p>
          </button>

          <button
            type="button"
            onClick={() => setTab('playbook')}
            className={`${cardClass} cursor-pointer p-4 text-left transition-colors hover:border-cyan-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0891B2]/30`}
          >
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>团队通用写法</span>
              <Sparkles className="size-3.5 text-[#0891B2]" />
            </div>
            <div className="mt-2 font-mono text-2xl font-bold tracking-tight text-[#0891B2] tabular-nums">{enabledPlaybookCount}</div>
            <p className="mt-1 text-[11px] text-slate-400">跨品类共用的开头与表达法则</p>
          </button>
        </section>

        {/* System Feedback Banners */}
        {data && !data.configured && (
          <div className="flex items-center gap-2.5 rounded-2xl border border-amber-200/80 bg-amber-50/80 px-4 py-3 text-xs font-medium text-amber-900">
            <AlertCircle className="size-4 shrink-0 text-amber-600" />
            <span>文案已留存。服务端配置火山引擎豆包（ARK_API_KEY）后，会在空闲时自动提炼。</span>
          </div>
        )}
        {error && (
          <div role="alert" className="flex items-center gap-2.5 rounded-2xl border border-red-200/80 bg-red-50/85 px-4 py-3 text-xs font-medium text-red-700">
            <AlertCircle className="size-4 shrink-0 text-red-600" />
            <span>{error}</span>
          </div>
        )}
        {notice && !error && (
          <div className="flex items-center justify-between gap-2.5 rounded-2xl border border-emerald-200/80 bg-emerald-50/80 px-4 py-3 text-xs font-medium text-emerald-800">
            <span className="flex items-center gap-2">
              <CheckCircle2 className="size-4 shrink-0 text-emerald-600" />
              {notice}
            </span>
            <button type="button" onClick={() => setNotice('')} className="cursor-pointer text-emerald-600 hover:text-emerald-900" aria-label="关闭提示">
              <X className="size-3.5" />
            </button>
          </div>
        )}
        {data?.lastError && !error && (
          <div className="flex items-center gap-2.5 rounded-2xl border border-amber-200/80 bg-amber-50/70 px-4 py-3 text-xs font-medium text-amber-900">
            <AlertCircle className="size-4 shrink-0 text-amber-600" />
            <span>最近一次后台提示：{data.lastError}</span>
          </div>
        )}

        {/* TAB 1: LEARNING RECORDS */}
        {tab === 'records' && (
          <div className="space-y-4">
            {/* Unified Filter & Search Card */}
            <section className={`${cardClass} p-4 sm:p-5`}>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setStatus('');
                    setOffset(0);
                  }}
                  className={`cursor-pointer rounded-full border px-3 py-1.5 font-medium transition-colors ${
                    status === ''
                      ? 'border-[#7C3AED] bg-violet-50 text-[#7C3AED]'
                      : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900'
                  }`}
                >
                  全部 <span className="ml-0.5 font-mono tabular-nums">{totalCount}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setStarredOnly((v) => !v);
                    setOffset(0);
                  }}
                  className={`flex cursor-pointer items-center gap-1 rounded-full border px-3 py-1.5 font-medium transition-colors ${
                    starredOnly
                      ? 'border-amber-400 bg-amber-50 text-amber-800'
                      : 'border-slate-200 bg-white text-slate-600 hover:border-amber-300 hover:text-amber-700'
                  }`}
                >
                  <Flame className="size-3.5 text-amber-500" />
                  爆款/跑量 <span className="ml-0.5 font-mono tabular-nums">{data?.starredCount || 0}</span>
                </button>
                {data?.counts.map((c) => (
                  <button
                    key={c.status}
                    type="button"
                    onClick={() => {
                      setStatus(status === c.status ? '' : c.status);
                      setOffset(0);
                    }}
                    className={`cursor-pointer rounded-full border px-3 py-1.5 font-medium transition-colors ${
                      status === c.status
                        ? 'border-[#7C3AED] bg-violet-50 text-[#7C3AED]'
                        : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900'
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
                    className="ml-auto inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-3 py-1.5 font-semibold text-amber-800 transition-colors hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <RotateCcw className="size-3.5" />
                    一键重试全部失败 ({errorCount})
                  </button>
                )}
              </div>

              {productFilter && (
                <div className="mt-3 flex items-center gap-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-violet-200 bg-violet-50 px-3 py-1 font-semibold text-[#7C3AED]">
                    当前筛选产品：{productFilter}
                    <button
                      type="button"
                      onClick={() => {
                        setProductFilter('');
                        setOffset(0);
                      }}
                      className="cursor-pointer rounded-full p-0.5 hover:bg-violet-200/60"
                      aria-label="清除产品筛选"
                    >
                      <X className="size-3" />
                    </button>
                  </span>
                </div>
              )}

              <div className="mt-3.5 flex flex-wrap items-center gap-2.5">
                <label className="relative min-w-56 flex-1">
                  <Search className="pointer-events-none absolute left-3.5 top-2.5 size-4 text-slate-400" />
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
                      ? 'border-violet-200 bg-violet-50/60 text-violet-900'
                      : 'border-black/[0.05] bg-[#f8f9fb] text-slate-600'
                  }`}
                >
                  <button
                    type="button"
                    onClick={toggleSelectAll}
                    className="inline-flex cursor-pointer items-center gap-2 font-medium hover:text-[#7C3AED]"
                  >
                    {selectedIds.size > 0 && selectedIds.size === (data?.records.length || 0) ? (
                      <CheckSquare className="size-4 text-[#7C3AED]" />
                    ) : (
                      <Square className="size-4 text-slate-400" />
                    )}
                    {selectedIds.size > 0 ? `已选择 ${selectedIds.size} 条记录` : '全选当前页'}
                  </button>
                  {selectedIds.size > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void runBatch('approve')}
                        className="cursor-pointer rounded-lg bg-[#7C3AED] px-3 py-1 font-medium text-white transition-colors hover:bg-violet-700 disabled:opacity-40"
                      >
                        批量确认启用
                      </button>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void runBatch('disable')}
                        className="cursor-pointer rounded-lg border border-slate-200 bg-white px-3 py-1 font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-40"
                      >
                        批量停用
                      </button>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void runBatch('retry')}
                        className="cursor-pointer rounded-lg border border-amber-200 bg-amber-50 px-3 py-1 font-medium text-amber-800 transition-colors hover:bg-amber-100 disabled:opacity-40"
                      >
                        批量重试
                      </button>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void runBatch('delete')}
                        className="cursor-pointer rounded-lg border border-red-200 bg-red-50 px-3 py-1 font-medium text-red-700 transition-colors hover:bg-red-100 disabled:opacity-40"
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
                    className={`flex items-start gap-3.5 rounded-[20px] border bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-colors sm:p-5 ${
                      checked
                        ? 'border-[#7C3AED] bg-violet-50/20 ring-1 ring-[#7C3AED]/20'
                        : 'border-black/[0.06] hover:border-violet-200'
                    }`}
                  >
                    <button
                      type="button"
                      aria-label="选择记录"
                      onClick={() => toggleSelect(row.id)}
                      className="mt-1 shrink-0 cursor-pointer text-slate-400 transition-colors hover:text-[#7C3AED]"
                    >
                      {checked ? <CheckSquare className="size-4 text-[#7C3AED]" /> : <Square className="size-4" />}
                    </button>

                    <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => open(row)}
                      className="w-full min-w-0 cursor-pointer text-left focus-visible:outline-none"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-[#1E1B4B]">
                            {row.analysis?.product?.name || '待识别产品'}
                          </h2>
                          {row.starred && (
                            <span className="inline-flex items-center gap-0.5 rounded-md bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                              <Flame className="size-3" />爆款
                            </span>
                          )}
                          {row.analysis?.product?.category && (
                            <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                              {row.analysis.product.category}
                            </span>
                          )}
                          {row.humanEdited && (
                            <span className="rounded-md bg-cyan-50 px-2 py-0.5 text-[11px] font-medium text-[#0891B2]">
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
                        <div className="mt-2.5 flex items-center gap-2 rounded-xl bg-violet-50/60 px-3 py-1.5 text-xs text-violet-900">
                          <Sparkles className="size-3.5 shrink-0 text-[#7C3AED]" />
                          <span className="line-clamp-1 font-medium">{bpSummary}</span>
                        </div>
                      )}

                      <p className="mt-2.5 line-clamp-2 text-sm leading-6 text-slate-600">
                        {row.analysis?.expressions?.join(' / ') || row.text}
                      </p>

                      <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                        <span className="rounded-md border border-slate-200/80 bg-[#f8f9fb] px-2 py-0.5 font-medium text-slate-600">
                          {sourceNames[row.source] || row.source}
                        </span>
                        <span className="font-mono tabular-nums">{new Date(row.updatedAt).toLocaleString('zh-CN')}</span>
                        {row.error && <span className="font-medium text-red-600">· {row.error}</span>}
                      </div>
                    </button>
                    <details className="mt-2 text-xs leading-6 text-slate-500" onToggle={event => { if (event.currentTarget.open) void loadUsageHistory(row.id); }}>
                      <summary className="cursor-pointer text-violet-700">近90天已记录发送 {row.referenceUsage?.count || 0} 次 · 关联 {row.referenceUsage?.taskCount || 0} 个任务{row.referenceUsage?.lastUsedAt ? ` · 最近 ${new Date(row.referenceUsage.lastUsedAt).toLocaleString('zh-CN')}` : ' · 接入后尚无发送记录'}</summary>
                      <p>仅统计接入后保留期内的成功请求，不代表模型采纳；历史使用无法补回，过期记录会清理。</p>
                      {usageHistory[row.id]?.error && <p className="text-red-600">{usageHistory[row.id].error}</p>}
                      {!usageHistory[row.id] && <p>正在读取…</p>}
                      {usageHistory[row.id]?.records?.map(receipt => <LearningReferenceReceipt key={receipt.id} receipt={receipt} />)}
                      {usageHistory[row.id]?.truncated && <p>仅展示最近1000条关联请求。</p>}
                    </details>
                    </div>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void toggleStar(row)}
                      title={row.starred ? '取消爆款标记' : '标为爆款 / 跑量有效（检索与归纳高权重）'}
                      aria-label={row.starred ? '取消爆款标记' : '标为爆款'}
                      className={`mt-0.5 shrink-0 cursor-pointer rounded-xl border p-2 transition-colors disabled:opacity-40 ${
                        row.starred
                          ? 'border-amber-300 bg-amber-50 text-amber-600 hover:bg-amber-100'
                          : 'border-transparent text-slate-300 hover:border-amber-200 hover:bg-amber-50/60 hover:text-amber-500'
                      }`}
                    >
                      <Flame className="size-4" />
                    </button>
                  </article>
                );
              })}
            </div>

            {!loading && data?.total === 0 && (
              <div className="rounded-[22px] border border-dashed border-slate-300 bg-white/70 px-6 py-14 text-center">
                <span className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-violet-50 text-[#7C3AED]">
                  <BookOpen className="size-5" />
                </span>
                <p className="mt-3 text-sm font-semibold text-slate-800">
                  {search || status || sourceFilter || productFilter ? '没有符合当前条件的记录' : '还没有学习记录'}
                </p>
                <p className="mx-auto mt-1 max-w-md text-xs leading-6 text-slate-500">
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
                    className="mt-4 cursor-pointer rounded-xl border border-slate-200 bg-white px-4 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
                  >
                    重置全部筛选
                  </button>
                )}
              </div>
            )}

            {/* Pagination Footer */}
            <div className="flex flex-wrap items-center justify-between gap-3 px-1 pt-2 text-xs text-slate-500">
              <span className="font-mono tabular-nums">
                共 {data?.total || 0} 条 · 当前第 {Math.floor(offset / 30) + 1} 页
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={offset === 0 || loading}
                  onClick={() => setOffset((x) => Math.max(0, x - 30))}
                  className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-35"
                >
                  <ChevronLeft className="size-3.5" />
                  上一页
                </button>
                <button
                  type="button"
                  disabled={loading || offset + 30 >= (data?.total || 0)}
                  onClick={() => setOffset((x) => x + 30)}
                  className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-35"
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
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-violet-50 text-[#7C3AED]">
                    <GitMerge className="size-4" />
                  </span>
                  <div>
                    <h2 className="text-[15px] font-semibold text-[#1E1B4B]">产品名称归并</h2>
                    <p className="mt-0.5 text-xs text-slate-500">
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
                      className="h-9 w-48 rounded-xl border border-violet-200 bg-white px-3 text-xs text-slate-900 outline-none focus:border-[#7C3AED] focus:ring-4 focus:ring-[#7C3AED]/10"
                    />
                    <button
                      type="button"
                      disabled={saving || !mergeTarget.trim()}
                      onClick={() => void mergeProducts()}
                      className="h-9 cursor-pointer rounded-xl bg-[#7C3AED] px-4 text-xs font-medium text-white transition-colors hover:bg-violet-700 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      合并所选 ({mergeSelected.size})
                    </button>
                  </div>
                )}
              </div>
            </section>

            {products.length === 0 ? (
              <div className="rounded-[22px] border border-dashed border-slate-300 bg-white/70 px-6 py-14 text-center">
                <span className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-violet-50 text-[#7C3AED]">
                  <Layers className="size-5" />
                </span>
                <p className="mt-3 text-sm font-semibold text-slate-800">还没有识别出产品</p>
                <p className="mt-1 text-xs text-slate-500">等待后台提炼完成后，这里会按产品自动聚合展示。</p>
              </div>
            ) : (
              <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
                {products.map((p) => {
                  const checked = mergeSelected.has(p.name);
                  const readyPct = p.count > 0 ? Math.round((p.readyCount / p.count) * 100) : 0;
                  return (
                    <article
                      key={p.name}
                      className={`flex flex-col justify-between rounded-[20px] border bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-colors ${
                        checked ? 'border-[#7C3AED] bg-violet-50/20 ring-1 ring-[#7C3AED]/20' : 'border-black/[0.06] hover:border-violet-200'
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
                            className="flex cursor-pointer items-center gap-2 text-left text-sm font-semibold text-[#1E1B4B] transition-colors hover:text-[#7C3AED]"
                          >
                            {checked ? (
                              <CheckSquare className="size-4 shrink-0 text-[#7C3AED]" />
                            ) : (
                              <Square className="size-4 shrink-0 text-slate-300" />
                            )}
                            <span>{p.name}</span>
                          </button>
                          <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-600 tabular-nums">
                            {p.count} 条
                          </span>
                        </div>

                        {p.categories.length > 0 && (
                          <div className="mt-3 flex flex-wrap gap-1.5">
                            {p.categories.map((cat) => (
                              <span
                                key={cat}
                                className="rounded-md border border-slate-200/80 bg-[#f8f9fb] px-2 py-0.5 text-[11px] font-medium text-slate-600"
                              >
                                {cat}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="mt-4 border-t border-slate-100 pt-3">
                        <div className="flex items-center justify-between text-[11px] text-slate-500">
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
                            className="inline-flex cursor-pointer items-center gap-1 font-semibold text-[#7C3AED] hover:underline"
                          >
                            查看记录
                            <ArrowRight className="size-3" />
                          </button>
                        </div>
                        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                          <div
                            className="h-full rounded-full bg-[#7C3AED] transition-[width] duration-300"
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
            <section className="rounded-[20px] border border-violet-200/80 bg-gradient-to-r from-violet-50/80 via-white to-cyan-50/40 p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="max-w-2xl">
                  <div className="flex items-center gap-2">
                    <Sparkles className="size-4 text-[#7C3AED]" />
                    <h2 className="text-[15px] font-semibold text-[#1E1B4B]">团队通用文案思路（跨品类共用）</h2>
                  </div>
                  <p className="mt-1.5 text-xs leading-6 text-slate-600">
                    贴画、挂画、摆台形态不同但底层文案思路相通。这里沉淀团队共用的开头抓手、寓意讲法、节奏与风格，供文案转移与后续主动创作统一读取；人工编写的条目永不被自动覆盖。
                  </p>
                </div>
                <button
                  type="button"
                  disabled={synthesizing || !data?.configured || readyCount < 3}
                  onClick={() => void synthesizePlaybook()}
                  title={readyCount < 3 ? '至少需要 3 条已启用学习记录' : ''}
                  className="inline-flex h-10 shrink-0 cursor-pointer items-center gap-1.5 rounded-xl bg-[#7C3AED] px-4 text-xs font-medium text-white shadow-[0_8px_20px_-8px_rgba(124,58,237,0.5)] transition-colors hover:bg-violet-700 disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none"
                >
                  <Sparkles className={`size-3.5 ${synthesizing ? 'animate-spin motion-reduce:animate-none' : ''}`} />
                  {synthesizing ? '正在归纳…' : '从已学样本自动归纳'}
                </button>
              </div>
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
                  className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl bg-[#1E1B4B] px-4 text-xs font-medium text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Plus className="size-3.5" />
                  添加
                </button>
              </div>
            </section>

            {playbook.length === 0 ? (
              <div className="rounded-[22px] border border-dashed border-slate-300 bg-white/70 px-6 py-14 text-center">
                <span className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-violet-50 text-[#7C3AED]">
                  <Sparkles className="size-5" />
                </span>
                <p className="mt-3 text-sm font-semibold text-slate-800">还没有团队通用写法</p>
                <p className="mx-auto mt-1 max-w-md text-xs leading-6 text-slate-500">
                  可以直接在上方手写几条核心思路，或积累 3 条以上已启用记录后点击「从已学样本自动归纳」。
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
                      className={`rounded-[18px] border bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-colors ${
                        item.enabled ? 'border-black/[0.06]' : 'border-black/[0.05] opacity-60'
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
                              })
                            }
                            className="h-9 cursor-pointer rounded-xl bg-[#7C3AED] px-4 text-xs font-medium text-white transition-colors hover:bg-violet-700 disabled:opacity-40"
                          >
                            保存
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingPlaybookId(null)}
                            className="h-9 cursor-pointer rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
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
                              <span className="font-medium text-slate-400">
                                {item.source === 'human' ? '人工维护' : '模型归纳'}
                              </span>
                              {!item.enabled && <span className="font-semibold text-amber-600">已停用</span>}
                            </div>
                            <p className="mt-2 text-sm leading-6 text-slate-700">{item.content}</p>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5 text-xs">
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => void savePlaybookEdit(item, { enabled: !item.enabled })}
                              className="cursor-pointer rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50"
                            >
                              {item.enabled ? '停用' : '启用'}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingPlaybookId(item.id);
                                setEditingPlaybookContent(item.content);
                                setEditingPlaybookDim(item.dimension);
                              }}
                              className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50"
                            >
                              <Pencil className="size-3" />
                              编辑
                            </button>
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => void deletePlaybookItem(item.id)}
                              className="cursor-pointer rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600"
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
      </main>

      {/* RECORD EDIT DRAWER (Sticky Header + Scrollable Body + Sticky Footer) */}
      {editing && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-slate-900/35 backdrop-blur-xs"
          onClick={() => {
            if (!saving) setEditing(null);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-label="编辑学习记录"
            className="flex h-full w-full max-w-2xl flex-col bg-[#f7f8fa] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Drawer Header */}
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-black/[0.06] bg-white px-6 py-4">
              <div className="flex items-center gap-2.5">
                <h2 className="text-base font-semibold text-[#1E1B4B]">编辑学习记录</h2>
                <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${getStatusBadge(editing.status).badge}`}>
                  <span className={`size-1.5 rounded-full ${getStatusBadge(editing.status).dot}`} />
                  {statusNames[editing.status] || editing.status}
                </span>
              </div>
              <button
                type="button"
                disabled={saving}
                aria-label="关闭"
                onClick={() => setEditing(null)}
                className="cursor-pointer rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="size-5" />
              </button>
            </div>

            {/* Drawer Body */}
            <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
              <p className="text-xs leading-5 text-slate-500">
                产品不确定时可保留“待确认”；确认启用后才会参与改写和创作参考。常用表达每行一条（最多 8 条），单篇写法最多 4 条。
              </p>

              {/* Product Profile Group */}
              <div className="rounded-2xl border border-black/[0.06] bg-white p-4">
                <p className="mb-3 text-xs font-semibold text-[#1E1B4B]">产品信息</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  {Object.entries(fields).map(([key, label]) => (
                    <label key={key} className="block text-xs font-medium text-slate-500">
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
              <div className="rounded-2xl border border-black/[0.06] bg-white p-4">
                <p className="mb-3 text-xs font-semibold text-[#1E1B4B]">文案思路结构（供后续主动创作学习）</p>
                <div className="space-y-3">
                  <label className="block text-xs font-medium text-slate-500">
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
                  <label className="block text-xs font-medium text-slate-500">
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
                  <label className="block text-xs font-medium text-slate-500">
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
              <div className="space-y-4 rounded-2xl border border-black/[0.06] bg-white p-4">
                <label className="block text-xs font-semibold text-[#1E1B4B]">
                  常用表达
                  <textarea
                    className={`${inputClass} mt-1.5 min-h-28 resize-y`}
                    value={expressions}
                    onChange={(e) => setExpressions(e.target.value)}
                  />
                </label>
                <label className="block text-xs font-semibold text-[#1E1B4B]">
                  单篇写法习惯
                  <textarea
                    className={`${inputClass} mt-1.5 min-h-20 resize-y`}
                    value={rules}
                    onChange={(e) => setRules(e.target.value)}
                  />
                </label>
                <label className="block text-xs font-semibold text-[#1E1B4B]">
                  改稿去 AI 味偏好（来自初稿→终稿差异）
                  <textarea
                    className={`${inputClass} mt-1.5 min-h-20 resize-y`}
                    placeholder="例：少用“彰显尊贵”，改成“摆在桌上真耐看”"
                    value={diffPreferences}
                    onChange={(e) => setDiffPreferences(e.target.value)}
                  />
                </label>

                <div className="flex flex-wrap gap-6 border-t border-slate-100 pt-3 text-xs font-medium text-slate-700">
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
              <details className="rounded-2xl border border-black/[0.06] bg-white p-4 text-xs" open>
                <summary className="cursor-pointer font-semibold text-[#1E1B4B]">
                  提交原文 · {sourceNames[editing.source] || editing.source}
                </summary>
                <p className="mt-3 whitespace-pre-wrap leading-6 text-slate-600">{editing.text}</p>
              </details>

              {editing.metadata?.original && (
                <details className="rounded-2xl border border-black/[0.06] bg-white p-4 text-xs">
                  <summary className="cursor-pointer font-semibold text-[#1E1B4B]">原音频文案与模型初稿</summary>
                  <p className="mt-3 whitespace-pre-wrap leading-6 text-slate-600">原文：{editing.metadata.original}</p>
                  <p className="mt-3 whitespace-pre-wrap leading-6 text-slate-600">初稿：{editing.metadata.draft}</p>
                </details>
              )}

              {editing.error && <p className="rounded-xl bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">{editing.error}</p>}
              {error && (
                <p role="alert" className="rounded-xl bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
                  {error}
                </p>
              )}
            </div>

            {/* Sticky Drawer Footer */}
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-black/[0.06] bg-white px-6 py-3.5">
              <button
                type="button"
                disabled={saving}
                onClick={() => void deleteOne(editing)}
                className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-red-200 bg-white px-3.5 text-xs font-medium text-red-600 transition-colors hover:bg-red-50 disabled:opacity-40"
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
                    className="h-9 cursor-pointer rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-40"
                  >
                    重新提炼
                  </button>
                )}
                {(draft.uncertain || editing.status === 'review' || editing.status === 'archived') && !disabled && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void save(true)}
                    className="inline-flex h-9 cursor-pointer items-center gap-1 rounded-xl bg-emerald-600 px-4 text-xs font-medium text-white transition-colors hover:bg-emerald-700 disabled:opacity-40"
                  >
                    <Check className="size-3.5" />
                    确认并启用
                  </button>
                )}
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void save(false)}
                  className="h-9 cursor-pointer rounded-xl bg-[#7C3AED] px-5 text-xs font-medium text-white transition-colors hover:bg-violet-700 disabled:opacity-40"
                >
                  {saving ? '保存中…' : '保存'}
                </button>
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
