import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Download,
  Edit3,
  Eye,
  GitBranch,
  HelpCircle,
  Layers,
  LoaderCircle,
  Play,
  RefreshCw,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';

type Fact = { id: string; [key: string]: unknown };
type Suggestion = {
  id: string;
  decision: string;
  note: string;
  content: { title: string; evidenceIds: string[]; impact: string; action: string; confidence: string; validation: string; existingCapability?: string; gap?: string; missingEvidence?: string };
};
type Summary = {
  from: string;
  to: string;
  eventCoverageFrom: string | null;
  coverage: string;
  facts: Fact[];
  modules: {
    id: string;
    label: string;
    calls: number;
    succeeded: number;
    failed: number;
    unknown: number;
    queued?: number;
    running?: number;
    successRate: number | null;
    p95Ms: number;
    queueP95Ms: number;
  }[];
  phases: { id: string; module: string; stage: string; count: number; p95Ms: number }[];
  workflows: { observed: number; completed: number; recovered: number; unresolved: number; failed?: number; cancelled?: number; inProgress?: number; unknown?: number };
  workflowByModule?: { id: string; label: string; observed: number; completed: number; failed: number; cancelled: number; inProgress: number; unknown: number }[];
  unknownBreakdown?: { total: number; linkedToFinalResult: number; serviceRestarted: number; responseInterrupted: number; streamIncomplete: number; resultNotObserved: number; unclassified: number; queuedOperations: number; runningOperations: number };
  measurement?: { version: number; note: string; zeroDurationFailureRecords: number };
  habits: {
    visitsByModule: Record<string, number>;
    reloads: number;
    visits: number;
    downloads: number;
    plays: number;
    revisions: number;
    estimatedChangedChars: number;
    estimatedActiveMs: number;
    observedRetries: number;
    transitions: Record<string, number>;
  };
  recent: {
    id: string;
    workflow: string;
    module: string;
    stage: string;
    status: string;
    started: number;
    ended: number;
    queued: number;
    data: Record<string, unknown>;
    stages?: { stage: string; at: number; kind: string }[];
  }[];
};
type Report = {
  updated: number;
  id: string;
  kind: string;
  from_day: string;
  to_day: string;
  status: string;
  error: string;
  snapshot: Summary;
  suggestions: Suggestion[];
};
type Data = { summary: Summary; reports: Report[]; configured: boolean; dropped: number };

const decisions: Record<string, string> = {
  pending: '待核查',
  adopted: '已采纳',
  implemented: '已实施',
  effective: '验证有效',
  ineffective: '验证无效',
  dismissed: '不采纳',
};
const moduleLabels: Record<string, string> = {
  voice: '声音克隆',
  copy_transfer: '文案转移',
  voice_transfer: '音色转移',
  creative: '视频创作',
  clips: '镜头截取',
  copywriting: '文案创作',
  image: '图片生成',
  douyin: '视频解析',
  library: '视频素材库',
  feeding: '创意文库',
  learning: '模型学习',
  timeline: '团队轨迹',
  collection: '店铺总览',
  stats: '动态统计',
  topmodel: '顶级模型',
};
const states: Record<string, string> = {
  queued: '等待空闲分析',
  running: '分析中',
  ready: '已生成',
  error: '分析失败',
  empty: '暂无接口样本',
  succeeded: '成功',
  failed: '失败',
  unknown: '未知',
  cancelled: '已取消',
};
const confidenceMeta: Record<string, { label: string; cls: string }> = {
  high: { label: '可信度高', cls: 'border-emerald-200 bg-emerald-50 text-emerald-700' },
  medium: { label: '可信度中', cls: 'border-amber-200 bg-amber-50 text-amber-800' },
  low: { label: '可信度低', cls: 'border-slate-200 bg-slate-100 text-slate-600' },
};

function statusBadgeClass(status: string) {
  switch (status) {
    case 'succeeded':
    case 'ready':
      return 'border-emerald-200 bg-emerald-50 text-emerald-700';
    case 'failed':
    case 'error':
      return 'border-red-200 bg-red-50 text-red-700';
    case 'running':
    case 'queued':
      return 'border-blue-200 bg-blue-50 text-[#1E40AF]';
    default:
      return 'border-slate-200 bg-slate-100 text-slate-600';
  }
}

const duration = (ms: number) => {
  const safe = Math.max(0, Number(ms) || 0);
  if (safe >= 60000) return `${(safe / 60000).toFixed(1)} 分钟`;
  if (safe >= 1000) return `${(safe / 1000).toFixed(1)} 秒`;
  return safe > 0 ? `${Math.round(safe)} ms` : '0 秒';
};

function formatTimeShort(ts: number) {
  if (!ts) return '-';
  const d = new Date(ts);
  return `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
}

async function request<T>(url: string, body?: unknown): Promise<T> {
  const response = await fetch(url, {
    credentials: 'include',
    ...(body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || '使用洞察暂不可用');
  return result;
}

export default function UsageInsightsPanel({
  from,
  to,
  refreshNonce = 0,
}: {
  from: string;
  to: string;
  refreshNonce?: number;
}) {
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [reportScope, setReportScope] = useState<'all' | 'range'>('all');
  const [notes, setNotes] = useState<Record<string, string>>({});

  const hasPendingReport = useMemo(
    () => Boolean(data?.reports.some((r) => r.status === 'queued' || r.status === 'running')),
    [data?.reports],
  );

  useEffect(() => {
    let stopped = false;
    const load = (silent = false) => {
      if (!silent) setLoading(true);
      request<Data>(`/api/usage-insights?${new URLSearchParams({ from, to })}`)
        .then((d) => {
          if (!stopped) {
            setData(d);
            setError('');
          }
        })
        .catch((e) => {
          if (!stopped) setError(e.message);
        })
        .finally(() => {
          if (!stopped && !silent) setLoading(false);
        });
    };
    load(false);
    const intervalMs = hasPendingReport ? 5000 : 30000;
    const timer = window.setInterval(() => {
      if (!document.hidden) load(true);
    }, intervalMs);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [from, to, refresh, refreshNonce, hasPendingReport]);

  async function generate() {
    setBusy(true);
    setError('');
    try {
      await request('/api/usage-insights/analyze', { from, to });
      setNotice('已加入后台分析队列，正常业务任务优先，系统每 5 秒自动检查结果。');
      setRefresh((n) => n + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : '分析失败');
    } finally {
      setBusy(false);
    }
  }

  async function decide(suggestion: Suggestion, decision: string) {
    setBusy(true);
    try {
      await request('/api/usage-insights/decide', {
        id: suggestion.id,
        decision,
        note: notes[suggestion.id] ?? suggestion.note,
      });
      setNotice('已保存建议状态和验证备注');
      setRefresh((n) => n + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : '保存失败');
    } finally {
      setBusy(false);
    }
  }

  const summary = data?.summary;
  const visibleReports = useMemo(() => {
    const list = data?.reports || [];
    if (reportScope === 'all') return list;
    return list.filter((r) => r.from_day <= to && r.to_day >= from);
  }, [data?.reports, reportScope, from, to]);

  const sortedVisits = useMemo(() => {
    if (!summary) return [];
    return Object.entries(summary.habits.visitsByModule).sort((a, b) => b[1] - a[1]);
  }, [summary]);

  const sortedTransitions = useMemo(() => {
    if (!summary) return [];
    return Object.entries(summary.habits.transitions).sort((a, b) => b[1] - a[1]).slice(0, 8);
  }, [summary]);

  return (
    <div className="space-y-5">
      {/* Insights Control Header */}
      <section className="rounded-xl border border-[#DBEAFE] bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <div className="flex flex-wrap items-center gap-2">
              <Sparkles className="size-4 text-[#1E40AF]" />
              <h2 className="text-sm font-bold text-[#1E3A8A]">任务全过程与使用洞察</h2>
              <span className="rounded-full bg-blue-50 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#1E40AF]">
                {from === to ? from : `${from} ~ ${to}`}
              </span>
              {hasPendingReport && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
                  <LoaderCircle className="size-3 animate-spin motion-reduce:animate-none" />
                  后台分析中（每 5 秒同步）
                </span>
              )}
            </div>
            <p className="mt-1.5 text-xs leading-6 text-slate-500">
              追踪各模块真实任务链路与团队使用习惯，产出有证据、可核查的改进建议。日报次日整理、周报每周一整理，均在空闲时运行，正常业务优先。
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setRefresh((n) => n + 1)}
              disabled={loading}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:border-[#3B82F6] hover:text-[#1E40AF] disabled:opacity-50"
            >
              <RefreshCw className={`size-3.5 ${loading ? 'animate-spin motion-reduce:animate-none' : ''}`} />
              刷新洞察
            </button>
            <button
              type="button"
              disabled={busy || !data?.configured}
              onClick={() => void generate()}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#1E40AF] px-3.5 py-1.5 text-xs font-semibold text-white shadow-2xs transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Sparkles className="size-3.5" />
              生成改进建议
            </button>
          </div>
        </div>

        {data && !data.configured && (
          <div className="mt-3 flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50/80 px-3 py-2 text-xs text-amber-800">
            <AlertCircle className="size-3.5 shrink-0" />
            使用记录会持续积累；配置服务端 DeepSeek 密钥后即可自动分析并生成建议。
          </div>
        )}
        {notice && (
          <div role="status" className="mt-3 flex items-center justify-between gap-2 rounded-lg border border-blue-200 bg-blue-50/80 px-3 py-2 text-xs font-medium text-[#1E40AF]">
            <span>{notice}</span>
            <button type="button" onClick={() => setNotice('')} className="cursor-pointer text-blue-600 hover:text-blue-900" aria-label="关闭提示">
              <X className="size-3.5" />
            </button>
          </div>
        )}
        {error && (
          <div role="alert" className="mt-3 flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
            <AlertCircle className="size-3.5 shrink-0" />
            {error}
          </div>
        )}
        {data?.dropped ? (
          <div className="mt-3 flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            <AlertCircle className="size-3.5 shrink-0" />
            监测后台恢复期间有 {data.dropped} 条记录超出缓冲上限，当前区间统计可能略有缺失。
          </div>
        ) : null}
      </section>

      {summary && (
        <>
          {/* 4 Workflow Outcome KPI Cards */}
          <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="rounded-xl border border-[#DBEAFE] bg-white p-4 shadow-xs">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>观察到的流程</span>
                <GitBranch className="size-4 text-[#1E40AF]" />
              </div>
              <div className="mt-2 font-mono text-2xl font-bold text-[#1E3A8A] tabular-nums">{summary.workflows.observed}</div>
              <p className="mt-1 text-[11px] text-slate-400">按已关联流程编号统计，可能含仅完成部分步骤的流程</p>
            </div>

            <div className="rounded-xl border border-[#DBEAFE] bg-white p-4 shadow-xs">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>明确完成</span>
                <CheckCircle2 className="size-4 text-emerald-600" />
              </div>
              <div className="mt-2 font-mono text-2xl font-bold text-emerald-700 tabular-nums">{summary.workflows.completed}</div>
              <p className="mt-1 text-[11px] text-slate-400">已观测到最终成品输出</p>
            </div>

            <div className="rounded-xl border border-[#DBEAFE] bg-white p-4 shadow-xs">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>失败后恢复完成</span>
                <RotateCcw className="size-4 text-[#3B82F6]" />
              </div>
              <div className="mt-2 font-mono text-2xl font-bold text-[#1E40AF] tabular-nums">{summary.workflows.recovered}</div>
              <p className="mt-1 text-[11px] text-slate-400">同流程重试后最终成功</p>
            </div>

            <div className="rounded-xl border border-[#DBEAFE] bg-white p-4 shadow-xs">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>尚未确认完成</span>
                <HelpCircle className="size-4 text-amber-600" />
              </div>
              <div className="mt-2 font-mono text-2xl font-bold text-amber-700 tabular-nums">{summary.workflows.unresolved}</div>
              <p className="mt-1 text-[11px] text-slate-400">含失败、取消、处理中与待确认，不能全部当作故障</p>
            </div>
          </section>

          {summary.workflowByModule && summary.workflowByModule.length > 0 && (
            <section className="rounded-xl border border-[#DBEAFE] bg-white p-4 shadow-xs">
              <h3 className="text-sm font-bold text-[#1E3A8A]">流程最终结果</h3>
              <p className="mt-1 text-xs text-slate-500">按同流程最新成品尝试区分结果；步骤失败和重试另看下方操作统计，完成不代表成片满意。</p>
              <div className="mt-3 space-y-2 text-xs text-slate-600">
                {summary.workflowByModule.map(m => (
                  <div key={m.id} className="flex flex-wrap justify-between gap-2 border-b border-slate-100 pb-2">
                    <span className="font-semibold text-slate-800">{m.label} · {m.observed} 条流程</span>
                    <span>完成 {m.completed} · 最终失败 {m.failed} · 取消 {m.cancelled} · 处理中 {m.inProgress} · 待确认 {m.unknown}</span>
                  </div>
                ))}
              </div>
              {summary.unknownBreakdown && (
                <details className="mt-3 text-xs leading-6 text-slate-500">
                  <summary className="cursor-pointer font-semibold text-[#1E40AF]">未知操作的原因与关联结果</summary>
                  <p>共 {summary.unknownBreakdown.total} 条未知操作。其中已有对应流程最终结果 {summary.unknownBreakdown.linkedToFinalResult} 条，重启后待确认 {summary.unknownBreakdown.serviceRestarted} 条，连接中断 {summary.unknownBreakdown.responseInterrupted} 条，流式完成未确认 {summary.unknownBreakdown.streamIncomplete} 条，远端结果超时未观测 {summary.unknownBreakdown.resultNotObserved} 条，历史或原因未分类 {summary.unknownBreakdown.unclassified} 条。</p>
                  <p>另有排队/已受理操作 {summary.unknownBreakdown.queuedOperations} 条、执行中操作 {summary.unknownBreakdown.runningOperations} 条，不计为未知故障。该明细是操作数，不能当作不同任务数。</p>
                </details>
              )}
              {!!summary.measurement?.zeroDurationFailureRecords && <p className="mt-3 text-xs text-amber-700">存在 {summary.measurement.zeroDurationFailureRecords} 条零耗时失败操作，可能包含旧版重复记录，也可能是立即失败；应结合任务编号核查，未自动删除。</p>}
            </section>
          )}

          {/* Module Operations Table */}
          <section className="rounded-xl border border-[#DBEAFE] bg-white shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
              <div>
                <h3 className="text-sm font-bold text-[#1E3A8A]">各模块关键操作性能</h3>
                <p className="text-xs text-slate-500">含接口请求、后台步骤和重试，不能当作不同视频数；耗时为已记录操作的95分位</p>
              </div>
              {summary.eventCoverageFrom && (
                <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-500">
                  最早行为覆盖 {summary.eventCoverageFrom}
                </span>
              )}
            </div>
            {summary.modules.length === 0 ? (
              <div className="px-4 py-10 text-center text-xs text-slate-500">
                当前时间范围内还没有关键操作记录，正常使用各模块后会自动积累。
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-100 bg-slate-50/80 text-slate-600">
                      <th className="px-4 py-2.5 font-semibold">模块</th>
                      <th className="px-3 py-2.5 text-right font-semibold">操作次数</th>
                      <th className="px-3 py-2.5 text-right font-semibold">成功 / 失败</th>
                      <th className="px-3 py-2.5 text-right font-semibold">未知 / 等待 / 执行</th>
                      <th className="px-3 py-2.5 text-right font-semibold">接口成功率</th>
                      <th className="px-3 py-2.5 text-right font-semibold">P95 耗时</th>
                      <th className="px-4 py-2.5 text-right font-semibold">P95 排队</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {summary.modules.map((m) => {
                      const ratePct = m.successRate === null ? null : m.successRate * 100;
                      const rateCls =
                        ratePct === null
                          ? 'text-slate-400'
                          : ratePct >= 95
                            ? 'text-emerald-700 font-bold'
                            : ratePct >= 80
                              ? 'text-amber-700 font-bold'
                              : 'text-[#DC2626] font-bold';
                      return (
                        <tr key={m.id} className="transition-colors hover:bg-blue-50/35">
                          <td className="px-4 py-2.5 font-semibold text-slate-900">{m.label}</td>
                          <td className="px-3 py-2.5 text-right font-mono font-semibold text-slate-800 tabular-nums">{m.calls}</td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                            <span className="font-semibold text-emerald-700">{m.succeeded}</span>
                            <span className="mx-1 text-slate-300">/</span>
                            <span className={m.failed > 0 ? 'font-semibold text-[#DC2626]' : 'text-slate-400'}>{m.failed}</span>
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono text-slate-500 tabular-nums">{m.unknown} / {m.queued ?? 0} / {m.running ?? 0}</td>
                          <td className={`px-3 py-2.5 text-right font-mono tabular-nums ${rateCls}`}>
                            {ratePct === null ? '暂无样本' : `${ratePct.toFixed(1)}%`}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono text-slate-700 tabular-nums">{duration(m.p95Ms)}</td>
                          <td className="px-4 py-2.5 text-right font-mono text-slate-500 tabular-nums">{duration(m.queueP95Ms)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Structured Usage Habits Card */}
          <section className="rounded-xl border border-[#DBEAFE] bg-white p-5 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Activity className="size-4 text-[#1E40AF]" />
                <h3 className="text-sm font-bold text-[#1E3A8A]">团队操作习惯</h3>
              </div>
              <span className="text-[11px] text-slate-400">仅统计行为频次与修订字数范围，不记录输入正文或按键</span>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
              {[
                { label: '进入模块', value: `${summary.habits.visits} 次`, icon: Eye },
                { label: '估计活跃时长', value: duration(summary.habits.estimatedActiveMs), icon: Clock },
                { label: '试听播放', value: `${summary.habits.plays} 次`, icon: Play },
                { label: '下载点击', value: `${summary.habits.downloads} 次`, icon: Download },
                { label: '文本修订', value: `${summary.habits.revisions} 次`, sub: summary.habits.estimatedChangedChars > 0 ? `约 ${summary.habits.estimatedChangedChars} 字` : undefined, icon: Edit3 },
                { label: '刷新 / 重试', value: `${summary.habits.reloads} / ${summary.habits.observedRetries}`, icon: RotateCcw },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <div key={item.label} className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
                    <div className="flex items-center justify-between text-[11px] font-medium text-slate-500">
                      <span>{item.label}</span>
                      <Icon className="size-3.5 text-slate-400" />
                    </div>
                    <div className="mt-1.5 font-mono text-base font-bold text-slate-900 tabular-nums">{item.value}</div>
                    {item.sub && <div className="mt-0.5 font-mono text-[10px] text-slate-400">{item.sub}</div>}
                  </div>
                );
              })}
            </div>

            {(sortedVisits.length > 0 || sortedTransitions.length > 0) && (
              <div className="mt-4 grid gap-4 border-t border-slate-100 pt-4 md:grid-cols-2">
                <div>
                  <div className="mb-2 text-xs font-semibold text-slate-600">模块访问分布</div>
                  <div className="flex flex-wrap gap-1.5">
                    {sortedVisits.map(([id, count]) => (
                      <span
                        key={id}
                        className="inline-flex items-center gap-1.5 rounded-full border border-blue-100 bg-blue-50/60 px-2.5 py-1 text-xs font-medium text-[#1E3A8A]"
                      >
                        <span>{moduleLabels[id] || id}</span>
                        <span className="font-mono font-bold text-[#1E40AF] tabular-nums">{count}</span>
                      </span>
                    ))}
                  </div>
                </div>
                {sortedTransitions.length > 0 && (
                  <div>
                    <div className="mb-2 text-xs font-semibold text-slate-600">高频跨模块流转</div>
                    <div className="flex flex-wrap gap-1.5">
                      {sortedTransitions.map(([key, count]) => {
                        const [fromMod, toMod] = key.split(' → ');
                        return (
                          <span
                            key={key}
                            className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-700"
                          >
                            <span>{moduleLabels[fromMod] || fromMod}</span>
                            <ArrowRight className="size-3 text-slate-400" />
                            <span>{moduleLabels[toMod] || toMod}</span>
                            <span className="ml-1 font-mono font-semibold text-[#1E40AF] tabular-nums">{count}</span>
                          </span>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>
        </>
      )}

      {/* Improvement Suggestions & Review Log */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-bold text-[#1E3A8A]">改进建议与验证记录</h3>
            <span className="font-mono text-xs text-slate-400">共 {visibleReports.length} 份报告</span>
          </div>
          <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setReportScope('all')}
              className={`cursor-pointer rounded-md px-2.5 py-1 font-semibold transition-colors ${
                reportScope === 'all' ? 'bg-white text-[#1E40AF] shadow-2xs' : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              全部报告 ({data?.reports.length || 0})
            </button>
            <button
              type="button"
              onClick={() => setReportScope('range')}
              className={`cursor-pointer rounded-md px-2.5 py-1 font-semibold transition-colors ${
                reportScope === 'range' ? 'bg-white text-[#1E40AF] shadow-2xs' : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              仅当前范围
            </button>
          </div>
        </div>

        {visibleReports.length === 0 && (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white/80 p-10 text-center text-xs text-slate-500">
            {reportScope === 'range'
              ? '当前所选日期范围暂无对应报告，可以切换查看全部报告或点击上方「生成改进建议」。'
              : '积累业务数据后会自动生成日报和周报，也可以随时点击上方「生成改进建议」手动触发分析。'}
          </div>
        )}

        {visibleReports.map((report) => (
          <div key={report.id} className="rounded-xl border border-[#DBEAFE] bg-white p-5 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-md bg-blue-50 px-2 py-0.5 text-xs font-bold text-[#1E40AF]">
                  {{ daily: '自动日报', weekly: '自动周报', manual: '手动分析' }[report.kind] || report.kind}
                </span>
                <span className="font-mono text-xs font-semibold text-slate-800">
                  {report.from_day === report.to_day ? report.from_day : `${report.from_day} 至 ${report.to_day}`}
                </span>
              </div>
              <div className="flex items-center gap-2 text-xs">
                <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${statusBadgeClass(report.status)}`}>
                  {(report.status === 'running' || report.status === 'queued') && (
                    <LoaderCircle className="size-3 animate-spin motion-reduce:animate-none" />
                  )}
                  {states[report.status] || report.status}
                </span>
                <span className="font-mono text-[11px] text-slate-400">{formatTimeShort(report.updated)}</span>
              </div>
            </div>

            {report.error && (
              <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs font-medium text-red-700">{report.error}</p>
            )}
            {report.status === 'ready' && !report.snapshot.measurement && (
              <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">历史报告使用旧统计口径；失败操作可能含重试或重复，建议与可信度需重新核查。旧证据和评审记录保持原样。</p>
            )}
            {report.status === 'ready' && !report.suggestions.length && (
              <p className="mt-3 text-xs text-slate-500">本次范围内暂无需要优先介入的新问题建议。</p>
            )}

            <div className="mt-4 space-y-3">
              {report.suggestions.map((s) => {
                const conf = confidenceMeta[s.content.confidence] || { label: '待核查', cls: 'border-slate-200 bg-slate-100 text-slate-600' };
                return (
                  <article key={s.id} className="rounded-xl border border-slate-200/80 bg-slate-50/40 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <h4 className="text-sm font-bold text-slate-900">{s.content.title}</h4>
                      <span className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${conf.cls}`}>
                        {conf.label}
                      </span>
                    </div>

                    <div className="mt-3 grid gap-2 text-xs leading-6 text-slate-600">
                      <div className="rounded-lg bg-white px-3 py-2 ring-1 ring-slate-200/70">
                        <span className="font-semibold text-slate-800">影响：</span>
                        {s.content.impact}
                      </div>
                      <div className="rounded-lg bg-white px-3 py-2 ring-1 ring-slate-200/70">
                        <span className="font-semibold text-[#1E40AF]">建议行动：</span>
                        {s.content.action}
                      </div>
                      <div className="rounded-lg bg-white px-3 py-2 ring-1 ring-slate-200/70">
                        <span className="font-semibold text-emerald-700">验证方式：</span>
                        {s.content.validation}
                      </div>
                    </div>

                    {(s.content.existingCapability || s.content.gap || s.content.missingEvidence) && (
                      <div className="mt-3 space-y-1 text-xs leading-6 text-slate-600">
                        <p><span className="font-semibold text-slate-800">已有能力：</span>{s.content.existingCapability || '旧报告未记录'}</p>
                        <p><span className="font-semibold text-slate-800">具体不足：</span>{s.content.gap || '旧报告未记录'}</p>
                        <p><span className="font-semibold text-slate-800">待补证据：</span>{s.content.missingEvidence || '旧报告未记录'}</p>
                      </div>
                    )}

                    <details className="mt-3 text-xs text-slate-500">
                      <summary className="cursor-pointer font-medium text-[#1E40AF] hover:underline">
                        查看数据依据（{s.content.evidenceIds.length} 项证据）
                      </summary>
                      <div className="mt-2 space-y-2">
                        {s.content.evidenceIds.map((id) => {
                          const fact = report.snapshot.facts?.find((f) => f.id === id);
                          return (
                            <pre key={id} className="overflow-x-auto whitespace-pre-wrap rounded-lg border border-slate-200 bg-white p-3 font-mono text-[11px] text-slate-600">
                              {JSON.stringify(fact || { id, note: '证据快照缺失' }, null, 2)}
                            </pre>
                          );
                        })}
                      </div>
                    </details>

                    <div className="mt-3.5 flex flex-wrap items-center gap-2 border-t border-slate-200/70 pt-3">
                      <select
                        aria-label="建议状态"
                        disabled={busy}
                        value={s.decision}
                        onChange={(e) => void decide(s, e.target.value)}
                        className="h-8 cursor-pointer rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 outline-none focus:border-[#1E40AF]"
                      >
                        {Object.entries(decisions).map(([id, label]) => (
                          <option key={id} value={id}>
                            {label}
                          </option>
                        ))}
                      </select>
                      <input
                        aria-label="验证备注"
                        value={notes[s.id] ?? s.note}
                        onChange={(e) => setNotes((n) => ({ ...n, [s.id]: e.target.value }))}
                        placeholder="记录改动方案和验证效果…"
                        maxLength={1000}
                        className="h-8 min-w-48 flex-1 rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-800 outline-none focus:border-[#1E40AF]"
                      />
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void decide(s, s.decision)}
                        className="h-8 cursor-pointer rounded-lg bg-[#1E40AF] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-blue-800 disabled:opacity-40"
                      >
                        保存备注
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        ))}
      </section>

      {/* Step Latency Breakdown & Recent Task Timeline */}
      {summary && (
        <div className="grid gap-4 lg:grid-cols-2">
          {summary.phases.length > 0 && (
            <details className="rounded-xl border border-[#DBEAFE] bg-white p-4 shadow-xs" open>
              <summary className="flex cursor-pointer items-center gap-2 text-xs font-bold text-[#1E3A8A]">
                <Layers className="size-3.5 text-[#1E40AF]" />
                各处理步骤耗时（{summary.phases.length} 个阶段）
              </summary>
              <div className="mt-3 divide-y divide-slate-100 text-xs">
                {summary.phases.map((p) => (
                  <div key={p.id} className="flex items-center justify-between gap-2 py-2">
                    <div className="min-w-0 truncate">
                      <span className="mr-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                        {moduleLabels[p.module] || p.module}
                      </span>
                      <span className="font-medium text-slate-800">{p.stage}</span>
                    </div>
                    <span className="shrink-0 font-mono text-[11px] text-slate-600 tabular-nums">
                      {p.count} 次 · P95 {duration(p.p95Ms)}
                    </span>
                  </div>
                ))}
              </div>
            </details>
          )}

          <details className={`rounded-xl border border-[#DBEAFE] bg-white p-4 shadow-xs ${summary.phases.length === 0 ? 'lg:col-span-2' : ''}`}>
            <summary className="flex cursor-pointer items-center gap-2 text-xs font-bold text-[#1E3A8A]">
              <Clock className="size-3.5 text-[#1E40AF]" />
              最近任务操作与关联编号（最近 {summary.recent.length} 条）
            </summary>
            {summary.recent.length === 0 ? (
              <p className="mt-3 text-xs text-slate-500">暂无任务明细。</p>
            ) : (
              <div className="mt-3 max-h-96 space-y-2.5 overflow-y-auto pr-1 text-xs">
                {summary.recent.map((row) => (
                  <div key={row.id} className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#1E40AF]">
                          {moduleLabels[row.module] || row.module}
                        </span>
                        <span className="font-semibold text-slate-900">{row.stage}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${statusBadgeClass(row.status)}`}>
                          {states[row.status] || row.status}
                        </span>
                        <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                          {duration(row.ended ? row.ended - row.started : 0)}
                        </span>
                      </div>
                    </div>

                    {row.stages && row.stages.length > 0 && (
                      <div className="mt-2 flex flex-wrap items-center gap-1 text-[11px] text-slate-600">
                        {row.stages.map((st, idx) => (
                          <span key={`${st.stage}-${idx}`} className="inline-flex items-center gap-1">
                            <span className={`rounded px-1.5 py-0.5 ${st.kind === 'retry' ? 'bg-amber-50 text-amber-800' : 'bg-white ring-1 ring-slate-200/80'}`}>
                              {st.stage}
                            </span>
                            {idx < row.stages!.length - 1 && <ArrowRight className="size-2.5 text-slate-300" />}
                          </span>
                        ))}
                      </div>
                    )}

                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] text-slate-400">
                      <span className="truncate">流程 {row.workflow.slice(0, 16)} · 操作 {row.id.slice(0, 16)}</span>
                      <span>{formatTimeShort(row.started)}</span>
                    </div>

                    <details className="mt-1.5 text-[11px] text-slate-500">
                      <summary className="cursor-pointer hover:text-[#1E40AF]">展开原始诊断明细</summary>
                      <pre className="mt-1.5 overflow-x-auto rounded-lg border border-slate-200 bg-white p-2.5 font-mono text-[10px] text-slate-600">
                        {JSON.stringify({ workflow: row.workflow, operation: row.id, queuedMs: row.queued, ...row.data, steps: row.stages }, null, 2)}
                      </pre>
                    </details>
                  </div>
                ))}
              </div>
            )}
          </details>
        </div>
      )}

      {summary && (
        <p className="px-1 text-[11px] leading-5 text-slate-400">
          口径说明：{summary.coverage}
        </p>
      )}
    </div>
  );
}
