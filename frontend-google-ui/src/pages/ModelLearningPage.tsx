import { useEffect, useState } from 'react';
import {
  Brain, Search, RefreshCw, X, Trash2, Sparkles, Plus, CheckSquare,
  Square, Layers, BookOpen, GitMerge, RotateCcw, Check,
} from 'lucide-react';
import ModuleQuickNav, { type ModuleId } from '@/src/components/ModuleQuickNav';
import HomeBackButton from '@/src/components/HomeBackButton';

type Blueprint = { hook: string; story: string; closing: string };
type Analysis = {
  product: Record<string, string>;
  expressions: string[];
  rules: string[];
  blueprint?: Blueprint;
  uncertain: boolean;
};
type RecordItem = {
  id: string; source: string; text: string; analysis: Analysis; status: string; humanEdited: boolean;
  createdAt: string; updatedAt: string; error: string;
  metadata: { original?: string; draft?: string };
};
type ProductSummary = {
  name: string; categories: string[]; count: number; readyCount: number; reviewCount: number; latestAt: string;
};
type PlaybookItem = {
  id: string; dimension: string; content: string; source: 'human' | 'auto'; enabled: boolean; updatedAt: string;
};
type Result = {
  records: RecordItem[];
  total: number;
  counts: { status: string; count: number }[];
  sourceCounts?: { source: string; count: number }[];
  products?: ProductSummary[];
  playbook?: PlaybookItem[];
  running: boolean;
  configured: boolean;
  lastError: string;
};

const statusNames: Record<string, string> = {
  pending: '待学习', processing: '学习中', ready: '已启用', review: '待确认',
  error: '提炼失败', disabled: '已停用', archived: '仅留存',
};
const sourceNames: Record<string, string> = {
  'voice-clone': '声音克隆', 'voice-transfer': '音色转移', 'copy-transfer': '文案转移',
};
const fields: Record<string, string> = {
  name: '产品名称', category: '品类', theme: '画心主题', material: '材质', structure: '结构', scenes: '适用场景',
};
const dimensionNames: Record<string, string> = {
  hook: '开头钩子', story: '寓意与故事', closing: '收尾引导', tone: '语言风格', general: '通用原则',
};
const emptyBlueprint: Blueprint = { hook: '', story: '', closing: '' };
const emptyAnalysis: Analysis = { product: {}, expressions: [], rules: [], blueprint: emptyBlueprint, uncertain: true };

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
  const [disabled, setDisabled] = useState(false);

  // Batch selection on records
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
        search, status, source: sourceFilter, product: productFilter, offset: String(offset),
      });
      request<Result>(`/api/model-learning?${params}`)
        .then(result => {
          if (!cancelled) {
            setData(result);
            setError('');
            setSelectedIds(new Set());
          }
        })
        .catch(e => { if (!cancelled) setError(e.message); })
        .finally(() => { if (!cancelled) setLoading(false); });
    }, 200);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [search, status, sourceFilter, productFilter, offset, refresh]);

  const errorCount = data?.counts.find(c => c.status === 'error')?.count || 0;
  const readyCount = data?.counts.find(c => c.status === 'ready')?.count || 0;
  const playbook = data?.playbook || [];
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
      };
      await request('/api/model-learning/save', {
        id: editing.id,
        expectedUpdatedAt: editing.updatedAt,
        disabled: forceApprove ? false : disabled,
        analysis: nextAnalysis,
      });
      setEditing(null);
      setNotice(forceApprove ? '已确认并启用该学习记录' : '已保存修订');
      setRefresh(x => x + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : '保存失败');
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
      setRefresh(x => x + 1);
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
      setRefresh(x => x + 1);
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
      setRefresh(x => x + 1);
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
      setRefresh(x => x + 1);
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
      setRefresh(x => x + 1);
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
      setRefresh(x => x + 1);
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
      setRefresh(x => x + 1);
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
      setRefresh(x => x + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : '自动归纳失败');
    } finally {
      setSynthesizing(false);
    }
  }

  function toggleSelect(id: string) {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  function toggleSelectAll() {
    const rows = data?.records || [];
    if (!rows.length) return;
    if (selectedIds.size === rows.length) setSelectedIds(new Set());
    else setSelectedIds(new Set(rows.map(r => r.id)));
  }

  const input = 'w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-violet-400';

  return (
    <div className="min-h-screen bg-[#f7f8fa] px-4 py-5 text-slate-800 sm:px-6">
      <div className="mx-auto flex max-w-6xl items-center gap-2">
        <HomeBackButton onClick={onBack} />
        <ModuleQuickNav current="learning" onNavigate={onNavigate} />
      </div>

      <main className="mx-auto max-w-5xl pb-16 pt-10">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="flex items-center gap-3 text-2xl font-semibold">
              <Brain className="size-6 text-violet-700" />模型学习
            </h1>
            <p className="mt-2 text-sm leading-6 text-slate-500">
              沉淀团队的跨品类文案思路与产品表达。供文案转移与后续主动创作模块调用，人工修订永不被覆盖。
            </p>
          </div>
          <button
            disabled={loading}
            onClick={() => setRefresh(x => x + 1)}
            className="rounded-full border border-slate-200 bg-white p-2.5 hover:border-violet-300 disabled:opacity-40"
            aria-label="刷新"
          >
            <RefreshCw className={`size-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {/* Navigation tabs */}
        <div className="mt-6 flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
          <button
            onClick={() => setTab('records')}
            className={`flex items-center gap-1.5 rounded-full px-4 py-1.5 text-sm font-medium transition ${tab === 'records' ? 'bg-violet-800 text-white' : 'bg-white text-slate-600 hover:bg-slate-100'}`}
          >
            <BookOpen className="size-4" />学习记录
            <span className="ml-1 text-xs opacity-80">({data?.counts.reduce((s, c) => s + c.count, 0) || 0})</span>
          </button>
          <button
            onClick={() => setTab('products')}
            className={`flex items-center gap-1.5 rounded-full px-4 py-1.5 text-sm font-medium transition ${tab === 'products' ? 'bg-violet-800 text-white' : 'bg-white text-slate-600 hover:bg-slate-100'}`}
          >
            <Layers className="size-4" />按产品查看
            <span className="ml-1 text-xs opacity-80">({products.length})</span>
          </button>
          <button
            onClick={() => setTab('playbook')}
            className={`flex items-center gap-1.5 rounded-full px-4 py-1.5 text-sm font-medium transition ${tab === 'playbook' ? 'bg-violet-800 text-white' : 'bg-white text-slate-600 hover:bg-slate-100'}`}
          >
            <Sparkles className="size-4" />团队通用写法
            <span className="ml-1 text-xs opacity-80">({playbook.filter(p => p.enabled).length})</span>
          </button>
        </div>

        {data && !data.configured && (
          <p className="mt-4 rounded-xl bg-amber-50 p-4 text-sm text-amber-900">
            文案已留存。服务端配置 DeepSeek 后，会在空闲时自动提炼。
          </p>
        )}
        {error && <p role="alert" className="mt-4 rounded-xl bg-red-50 p-4 text-sm text-red-700">{error}</p>}
        {notice && !error && <p className="mt-4 rounded-xl bg-emerald-50 p-3.5 text-sm text-emerald-800">{notice}</p>}
        {data?.lastError && !error && (
          <p className="mt-4 rounded-xl bg-amber-50 p-3.5 text-sm text-amber-900">最近一次后台提示：{data.lastError}</p>
        )}

        {/* TAB 1: LEARNING RECORDS */}
        {tab === 'records' && (
          <div className="mt-5">
            <div className="mb-4 flex flex-wrap items-center gap-2 text-xs text-slate-600">
              <button
                onClick={() => { setStatus(''); setOffset(0); }}
                className={`rounded-full border px-3 py-1.5 transition ${status === '' ? 'border-violet-400 bg-violet-50 text-violet-800' : 'border-slate-200 bg-white'}`}
              >
                全部 {data?.counts.reduce((s, c) => s + c.count, 0) || 0}
              </button>
              {data?.counts.map(c => (
                <button
                  key={c.status}
                  onClick={() => { setStatus(status === c.status ? '' : c.status); setOffset(0); }}
                  className={`rounded-full border px-3 py-1.5 transition ${status === c.status ? 'border-violet-400 bg-violet-50 text-violet-800' : 'border-slate-200 bg-white'}`}
                >
                  {statusNames[c.status] || c.status} {c.count}
                </button>
              ))}
              {errorCount > 0 && (
                <button
                  disabled={saving}
                  onClick={() => void runBatch('retry-all-errors')}
                  className="ml-auto flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-3 py-1.5 text-amber-800 hover:bg-amber-100 disabled:opacity-40"
                >
                  <RotateCcw className="size-3.5" />一键重试全部失败 ({errorCount})
                </button>
              )}
            </div>

            {productFilter && (
              <div className="mb-4 flex items-center gap-2 text-sm">
                <span className="rounded-full bg-violet-100 px-3 py-1 text-violet-800">
                  当前筛选产品：{productFilter}
                </span>
                <button onClick={() => { setProductFilter(''); setOffset(0); }} className="text-xs text-slate-500 underline">
                  清除产品筛选
                </button>
              </div>
            )}

            <div className="mb-4 flex flex-wrap gap-3">
              <label className="relative min-w-56 flex-1">
                <Search className="absolute left-3 top-3 size-4 text-slate-400" />
                <input
                  aria-label="搜索文案与产品"
                  value={search}
                  onChange={e => { setSearch(e.target.value); setOffset(0); }}
                  placeholder="搜索产品、词句或写法"
                  className={`${input} pl-9`}
                />
              </label>
              <select
                aria-label="来源筛选"
                value={sourceFilter}
                onChange={e => { setSourceFilter(e.target.value); setOffset(0); }}
                className={`${input} !w-auto`}
              >
                <option value="">全部来源</option>
                {Object.entries(sourceNames).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
              <select
                aria-label="学习状态"
                value={status}
                onChange={e => { setStatus(e.target.value); setOffset(0); }}
                className={`${input} !w-auto`}
              >
                <option value="">全部状态</option>
                {Object.entries(statusNames).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </div>

            {/* Batch action bar */}
            {(data?.records.length || 0) > 0 && (
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs text-slate-600">
                <button onClick={toggleSelectAll} className="flex items-center gap-1.5 hover:text-violet-700">
                  {selectedIds.size > 0 && selectedIds.size === (data?.records.length || 0)
                    ? <CheckSquare className="size-4 text-violet-700" />
                    : <Square className="size-4 text-slate-400" />}
                  {selectedIds.size > 0 ? `已选 ${selectedIds.size} 条` : '全选当前页'}
                </button>
                {selectedIds.size > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button disabled={saving} onClick={() => void runBatch('approve')} className="rounded-full bg-violet-50 px-3 py-1 text-violet-800 hover:bg-violet-100">批量确认启用</button>
                    <button disabled={saving} onClick={() => void runBatch('disable')} className="rounded-full bg-slate-100 px-3 py-1 text-slate-700 hover:bg-slate-200">批量停用</button>
                    <button disabled={saving} onClick={() => void runBatch('retry')} className="rounded-full bg-amber-50 px-3 py-1 text-amber-800 hover:bg-amber-100">批量重试</button>
                    <button disabled={saving} onClick={() => void runBatch('delete')} className="rounded-full bg-red-50 px-3 py-1 text-red-700 hover:bg-red-100">批量删除</button>
                  </div>
                )}
              </div>
            )}

            <div className="space-y-3">
              {data?.records.map(row => {
                const checked = selectedIds.has(row.id);
                const bp = row.analysis?.blueprint;
                const bpSummary = [bp?.hook, bp?.story, bp?.closing].filter(Boolean).join(' → ');
                return (
                  <div
                    key={row.id}
                    className={`flex items-start gap-3 rounded-2xl border bg-white p-4 transition ${checked ? 'border-violet-400 bg-violet-50/20' : 'border-slate-200 hover:border-violet-300'}`}
                  >
                    <button
                      aria-label="选择记录"
                      onClick={() => toggleSelect(row.id)}
                      className="mt-1 shrink-0 text-slate-400 hover:text-violet-700"
                    >
                      {checked ? <CheckSquare className="size-4 text-violet-700" /> : <Square className="size-4" />}
                    </button>
                    <button onClick={() => open(row)} className="min-w-0 flex-1 text-left">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h2 className="font-semibold">
                          {row.analysis?.product?.name || '待识别产品'}
                          {row.analysis?.product?.category && (
                            <span className="ml-2 text-xs font-normal text-slate-400">{row.analysis.product.category}</span>
                          )}
                        </h2>
                        <span className={`text-xs ${row.status === 'ready' ? 'text-emerald-700' : row.status === 'error' ? 'text-red-600' : 'text-violet-700'}`}>
                          {statusNames[row.status] || row.status}{row.humanEdited ? ' · 人工修订' : ''}
                        </span>
                      </div>
                      {bpSummary && (
                        <p className="mt-2 line-clamp-1 text-xs text-violet-700/90">思路：{bpSummary}</p>
                      )}
                      <p className="mt-2 line-clamp-2 text-sm leading-6 text-slate-600">
                        {row.analysis?.expressions?.join(' / ') || row.text}
                      </p>
                      <p className="mt-2.5 text-xs text-slate-400">
                        {sourceNames[row.source] || row.source} · {new Date(row.updatedAt).toLocaleString('zh-CN')}
                        {row.error ? ` · ${row.error}` : ''}
                      </p>
                    </button>
                  </div>
                );
              })}
            </div>

            {!loading && data?.total === 0 && (
              <div className="rounded-2xl border border-dashed p-12 text-center text-sm leading-7 text-slate-500">
                {search || status || sourceFilter || productFilter
                  ? '没有符合条件的记录。'
                  : '还没有学习记录。同事正常使用声音克隆、音色转移或文案转移后，文案会自动积累在这里。'}
              </div>
            )}

            <div className="mt-6 flex items-center justify-between text-sm text-slate-500">
              <span>共 {data?.total || 0} 条 · {data?.running ? '后台提炼中' : '空闲时自动学习'}</span>
              <div className="flex gap-4">
                <button disabled={offset === 0 || loading} className="disabled:opacity-30" onClick={() => setOffset(x => Math.max(0, x - 30))}>上一页</button>
                <button disabled={loading || offset + 30 >= (data?.total || 0)} className="disabled:opacity-30" onClick={() => setOffset(x => x + 30)}>下一页</button>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: PRODUCTS VIEW & MERGE */}
        {tab === 'products' && (
          <div className="mt-5">
            <div className="mb-4 rounded-2xl border border-slate-200 bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="flex items-center gap-2 text-sm font-semibold">
                    <GitMerge className="size-4 text-violet-700" />产品名称归并
                  </h2>
                  <p className="mt-1 text-xs text-slate-500">
                    模型从口播文案里自动识别的产品名可能出现别名（如“曾国藩摆台”与“曾国藩语录摆件”），勾选后可一键合并为统一名称。
                  </p>
                </div>
                {mergeSelected.size > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      value={mergeTarget}
                      onChange={e => setMergeTarget(e.target.value)}
                      placeholder="输入标准产品名"
                      className="rounded-xl border border-slate-200 px-3 py-1.5 text-sm outline-none focus:border-violet-400"
                    />
                    <button
                      disabled={saving || !mergeTarget.trim()}
                      onClick={() => void mergeProducts()}
                      className="rounded-full bg-violet-800 px-4 py-1.5 text-xs text-white disabled:opacity-40"
                    >
                      合并所选 ({mergeSelected.size})
                    </button>
                  </div>
                )}
              </div>
            </div>

            {products.length === 0 ? (
              <div className="rounded-2xl border border-dashed p-12 text-center text-sm text-slate-500">
                还没有识别出产品。等待后台提炼完成后，这里会按产品自动聚合展示。
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {products.map(p => {
                  const checked = mergeSelected.has(p.name);
                  return (
                    <div
                      key={p.name}
                      className={`rounded-2xl border bg-white p-4 transition ${checked ? 'border-violet-400 bg-violet-50/20' : 'border-slate-200'}`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <button
                          onClick={() => {
                            setMergeSelected(prev => {
                              const next = new Set(prev);
                              if (next.has(p.name)) next.delete(p.name); else next.add(p.name);
                              if (!mergeTarget) setMergeTarget(p.name);
                              return next;
                            });
                          }}
                          className="flex items-center gap-2 text-left font-semibold hover:text-violet-800"
                        >
                          {checked ? <CheckSquare className="size-4 shrink-0 text-violet-700" /> : <Square className="size-4 shrink-0 text-slate-300" />}
                          <span>{p.name}</span>
                        </button>
                        <button
                          onClick={() => { setProductFilter(p.name); setTab('records'); setOffset(0); }}
                          className="shrink-0 text-xs text-violet-700 hover:underline"
                        >
                          查看记录 →
                        </button>
                      </div>
                      <div className="mt-3 flex flex-wrap gap-1.5 text-xs text-slate-500">
                        {p.categories.map(cat => (
                          <span key={cat} className="rounded-full bg-slate-100 px-2.5 py-0.5">{cat}</span>
                        ))}
                      </div>
                      <p className="mt-3 text-xs text-slate-400">
                        共 {p.count} 条 · 已启用 {p.readyCount} · 待确认 {p.reviewCount}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 3: TEAM PLAYBOOK */}
        {tab === 'playbook' && (
          <div className="mt-5 space-y-4">
            <div className="rounded-2xl border border-violet-200/80 bg-violet-50/40 p-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <h2 className="text-base font-semibold text-violet-950">团队通用文案思路（跨品类共用）</h2>
                  <p className="mt-1 text-xs leading-6 text-slate-600">
                    贴画、挂画、摆台只是形态不同，底层文案思路相通。这里沉淀团队共用的开头抓手、寓意讲法、节奏与风格，
                    供文案转移与未来所有主动创作模块统一读取。人工编写的条目永不被自动覆盖。
                  </p>
                </div>
                <button
                  disabled={synthesizing || !data?.configured || readyCount < 3}
                  onClick={() => void synthesizePlaybook()}
                  title={readyCount < 3 ? '至少需要 3 条已启用学习记录' : ''}
                  className="flex shrink-0 items-center gap-1.5 rounded-full bg-violet-800 px-4 py-2 text-xs font-medium text-white hover:bg-violet-900 disabled:opacity-40"
                >
                  <Sparkles className={`size-3.5 ${synthesizing ? 'animate-spin' : ''}`} />
                  {synthesizing ? '正在归纳…' : '从已学样本自动归纳'}
                </button>
              </div>
            </div>

            {/* Add new rule */}
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="flex flex-wrap gap-2">
                <select
                  aria-label="写法维度"
                  value={newDimension}
                  onChange={e => setNewDimension(e.target.value)}
                  className={`${input} !w-auto`}
                >
                  {Object.entries(dimensionNames).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
                <input
                  value={newContent}
                  onChange={e => setNewContent(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter') void addPlaybookItem(); }}
                  placeholder="写一条团队通用的文案思路（例：开头先抛生活场景痛点，再引出画心寓意，句子简短顺口）"
                  className={`${input} min-w-60 flex-1`}
                  maxLength={180}
                />
                <button
                  disabled={saving || !newContent.trim()}
                  onClick={() => void addPlaybookItem()}
                  className="flex items-center gap-1 rounded-xl bg-slate-900 px-4 py-2 text-sm text-white hover:bg-slate-800 disabled:opacity-40"
                >
                  <Plus className="size-4" />添加
                </button>
              </div>
            </div>

            {playbook.length === 0 ? (
              <div className="rounded-2xl border border-dashed p-12 text-center text-sm leading-7 text-slate-500">
                还没有团队通用写法。你可以直接在上方手写几条核心思路，或者积累 3 条以上已启用记录后点击“从已学样本自动归纳”。
              </div>
            ) : (
              <div className="space-y-2.5">
                {playbook.map(item => {
                  const isEditing = editingPlaybookId === item.id;
                  return (
                    <div key={item.id} className={`rounded-2xl border bg-white p-4 ${item.enabled ? 'border-slate-200' : 'border-slate-200 opacity-55'}`}>
                      {isEditing ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <select value={editingPlaybookDim} onChange={e => setEditingPlaybookDim(e.target.value)} className={`${input} !w-auto`}>
                            {Object.entries(dimensionNames).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                          </select>
                          <input value={editingPlaybookContent} onChange={e => setEditingPlaybookContent(e.target.value)} className={`${input} min-w-52 flex-1`} maxLength={180} />
                          <button
                            disabled={saving || !editingPlaybookContent.trim()}
                            onClick={() => void savePlaybookEdit(item, { dimension: editingPlaybookDim, content: editingPlaybookContent.trim() })}
                            className="rounded-full bg-violet-800 px-3.5 py-1.5 text-xs text-white"
                          >
                            保存
                          </button>
                          <button onClick={() => setEditingPlaybookId(null)} className="rounded-full border px-3 py-1.5 text-xs">取消</button>
                        </div>
                      ) : (
                        <div className="flex items-start justify-between gap-4">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              <span className="rounded-full bg-violet-50 px-2.5 py-0.5 font-medium text-violet-800">
                                {dimensionNames[item.dimension] || item.dimension}
                              </span>
                              <span className="text-slate-400">{item.source === 'human' ? '人工维护' : '模型归纳'}</span>
                              {!item.enabled && <span className="text-amber-600">已停用</span>}
                            </div>
                            <p className="mt-2 text-sm leading-6 text-slate-700">{item.content}</p>
                          </div>
                          <div className="flex shrink-0 items-center gap-2 text-xs">
                            <button
                              disabled={saving}
                              onClick={() => void savePlaybookEdit(item, { enabled: !item.enabled })}
                              className="rounded-full border border-slate-200 px-2.5 py-1 text-slate-600 hover:bg-slate-50"
                            >
                              {item.enabled ? '停用' : '启用'}
                            </button>
                            <button
                              onClick={() => { setEditingPlaybookId(item.id); setEditingPlaybookContent(item.content); setEditingPlaybookDim(item.dimension); }}
                              className="rounded-full border border-slate-200 px-2.5 py-1 text-slate-600 hover:bg-slate-50"
                            >
                              编辑
                            </button>
                            <button
                              disabled={saving}
                              onClick={() => void deletePlaybookItem(item.id)}
                              className="rounded-full p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                              aria-label="删除"
                            >
                              <Trash2 className="size-3.5" />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </main>

      {/* RECORD EDIT DRAWER */}
      {editing && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/30" onClick={() => { if (!saving) setEditing(null); }}>
          <section
            role="dialog"
            aria-modal="true"
            aria-label="编辑学习记录"
            className="h-full w-full max-w-2xl overflow-y-auto bg-[#f8f9fb] p-6 shadow-xl"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold">学习记录</h2>
              <button disabled={saving} aria-label="关闭" onClick={() => setEditing(null)}><X className="size-5" /></button>
            </div>
            <p className="my-3 text-xs leading-6 text-slate-500">
              产品不确定时可保留“待确认”；确认启用后才会参与改写和创作参考。表达每行一条（最多8条），写法最多4条。
            </p>

            <div className="grid gap-3 sm:grid-cols-2">
              {Object.entries(fields).map(([key, label]) => (
                <label key={key} className="text-xs text-slate-500">
                  {label}
                  <input
                    maxLength={120}
                    className={`${input} mt-1`}
                    value={draft.product[key] || ''}
                    onChange={e => setDraft({ ...draft, product: { ...draft.product, [key]: e.target.value } })}
                  />
                </label>
              ))}
            </div>

            <div className="mt-5 rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-semibold text-slate-700">文案思路结构（供后续主动创作学习）</p>
              <div className="mt-3 space-y-2.5">
                <label className="block text-xs text-slate-500">
                  开头抓手
                  <input
                    maxLength={160}
                    className={`${input} mt-1`}
                    placeholder="这篇文案怎么切入、怎么抓人注意"
                    value={draft.blueprint?.hook || ''}
                    onChange={e => setDraft({ ...draft, blueprint: { ...emptyBlueprint, ...draft.blueprint, hook: e.target.value } })}
                  />
                </label>
                <label className="block text-xs text-slate-500">
                  寓意 / 情绪展开
                  <input
                    maxLength={220}
                    className={`${input} mt-1`}
                    placeholder="如何讲故事、托寓意或打动用户"
                    value={draft.blueprint?.story || ''}
                    onChange={e => setDraft({ ...draft, blueprint: { ...emptyBlueprint, ...draft.blueprint, story: e.target.value } })}
                  />
                </label>
                <label className="block text-xs text-slate-500">
                  收尾引导
                  <input
                    maxLength={160}
                    className={`${input} mt-1`}
                    placeholder="结尾怎么收束或引导下单"
                    value={draft.blueprint?.closing || ''}
                    onChange={e => setDraft({ ...draft, blueprint: { ...emptyBlueprint, ...draft.blueprint, closing: e.target.value } })}
                  />
                </label>
              </div>
            </div>

            <label className="mt-5 block text-sm">
              常用表达
              <textarea className={`${input} mt-2 min-h-28`} value={expressions} onChange={e => setExpressions(e.target.value)} />
            </label>
            <label className="mt-4 block text-sm">
              单篇写法习惯
              <textarea className={`${input} mt-2 min-h-20`} value={rules} onChange={e => setRules(e.target.value)} />
            </label>

            <div className="my-4 flex gap-6 text-sm">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={draft.uncertain} onChange={e => setDraft({ ...draft, uncertain: e.target.checked })} />
                归类待确认
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={disabled} onChange={e => setDisabled(e.target.checked)} />
                停用此记录
              </label>
            </div>

            <details className="rounded-xl border bg-white p-4 text-sm" open>
              <summary className="cursor-pointer font-medium">提交原文 · {sourceNames[editing.source] || editing.source}</summary>
              <p className="mt-3 whitespace-pre-wrap leading-7 text-slate-600">{editing.text}</p>
            </details>

            {editing.metadata?.original && (
              <details className="mt-3 rounded-xl border bg-white p-4 text-sm">
                <summary className="cursor-pointer">原音频文案与模型初稿</summary>
                <p className="mt-3 whitespace-pre-wrap text-slate-600">原文：{editing.metadata.original}</p>
                <p className="mt-3 whitespace-pre-wrap text-slate-600">初稿：{editing.metadata.draft}</p>
              </details>
            )}

            {editing.error && <p className="mt-3 text-sm text-red-600">{editing.error}</p>}
            {error && <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}

            <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
              <button
                disabled={saving}
                onClick={() => void deleteOne(editing)}
                className="flex items-center gap-1 rounded-full border border-red-200 px-3.5 py-2 text-xs text-red-600 hover:bg-red-50 disabled:opacity-40"
              >
                <Trash2 className="size-3.5" />删除记录
              </button>
              <div className="flex flex-wrap gap-2.5">
                {!editing.humanEdited && ['error', 'review'].includes(editing.status) && (
                  <button disabled={saving} onClick={() => void retry(editing)} className="rounded-full border border-slate-300 px-4 py-2 text-sm">
                    重新提炼
                  </button>
                )}
                {(draft.uncertain || editing.status === 'review' || editing.status === 'archived') && !disabled && (
                  <button
                    disabled={saving}
                    onClick={() => void save(true)}
                    className="flex items-center gap-1 rounded-full bg-emerald-700 px-4 py-2 text-sm text-white hover:bg-emerald-800 disabled:opacity-40"
                  >
                    <Check className="size-4" />确认并启用
                  </button>
                )}
                <button
                  disabled={saving}
                  onClick={() => void save(false)}
                  className="rounded-full bg-violet-800 px-5 py-2 text-sm text-white hover:bg-violet-900 disabled:opacity-40"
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
