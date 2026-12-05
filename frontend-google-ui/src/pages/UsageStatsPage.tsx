import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  FileText,
  Image as ImageIcon,
  Mic,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Video,
  Wrench,
  X,
  XCircle,
} from 'lucide-react';
import UsageInsightsPanel from '../components/UsageInsightsPanel';
import ModuleQuickNav, { type ModuleId } from '../components/ModuleQuickNav';
import {
  fetchErrorStats,
  fetchPricingConfig,
  fetchUsageStats,
  savePricingOverrides,
  type ErrorStatsResponse,
  type PricingConfigItem,
  type UsageCategoryId,
  type UsageRange,
  type UsageStatsResponse,
} from '../lib/usageStats';

interface UsageStatsPageProps {
  onBack: () => void;
  onNavigate?: (module: ModuleId) => void;
}

const RANGE_OPTIONS: Array<{ id: UsageRange; label: string }> = [
  { id: 'today', label: '今日' },
  { id: 'yesterday', label: '昨日' },
  { id: '7d', label: '近 7 天' },
  { id: 'month', label: '本月' },
  { id: 'custom', label: '自定义' },
];

const CATEGORY_META: Record<
  UsageCategoryId,
  {
    icon: React.ComponentType<{ className?: string }>;
    accentBg: string;
    accentText: string;
    barColor: string;
    ringColor: string;
  }
> = {
  video: {
    icon: Video,
    accentBg: 'bg-blue-50',
    accentText: 'text-[#1E40AF]',
    barColor: 'bg-[#1E40AF]',
    ringColor: 'ring-[#1E40AF]',
  },
  image: {
    icon: ImageIcon,
    accentBg: 'bg-sky-50',
    accentText: 'text-sky-700',
    barColor: 'bg-[#3B82F6]',
    ringColor: 'ring-[#3B82F6]',
  },
  audio: {
    icon: Mic,
    accentBg: 'bg-amber-50',
    accentText: 'text-[#B45309]',
    barColor: 'bg-[#D97706]',
    ringColor: 'ring-[#D97706]',
  },
  text: {
    icon: FileText,
    accentBg: 'bg-indigo-50',
    accentText: 'text-indigo-700',
    barColor: 'bg-indigo-600',
    ringColor: 'ring-indigo-600',
  },
  media: {
    icon: Wrench,
    accentBg: 'bg-slate-100',
    accentText: 'text-slate-700',
    barColor: 'bg-slate-600',
    ringColor: 'ring-slate-600',
  },
};

function formatCny(amount: number): string {
  const n = Number(amount) || 0;
  if (n === 0) return '¥0.00';
  if (n < 0.01) return `¥${n.toFixed(4)}`;
  return `¥${n.toFixed(2)}`;
}

function formatDuration(seconds: number): string {
  const s = Math.round(Number(seconds) || 0);
  if (s <= 0) return '0s';
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return rem ? `${m}分${rem}秒` : `${m}分`;
}

function formatTokens(tokens: number): string {
  const n = Number(tokens) || 0;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M tok`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}K tok`;
  return `${n} tok`;
}

function formatTimeHm(ts: number): string {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

function beijingDay(ts = Date.now()): string {
  return new Date(ts + 8 * 3600 * 1000).toISOString().slice(0, 10);
}

function resolveBeijingRange(range: UsageRange, customFrom: string, customTo: string): { from: string; to: string } {
  const now = Date.now();
  const today = beijingDay(now);
  if (range === 'today') return { from: today, to: today };
  if (range === 'yesterday') {
    const y = beijingDay(now - 86400 * 1000);
    return { from: y, to: y };
  }
  if (range === '7d') return { from: beijingDay(now - 6 * 86400 * 1000), to: today };
  if (range === 'month') return { from: `${today.slice(0, 7)}-01`, to: today };
  const from = customFrom || today;
  const to = customTo && customTo >= from ? customTo : from;
  return { from, to };
}

export default function UsageStatsPage({ onBack, onNavigate }: UsageStatsPageProps) {
  const [activeTab, setActiveTab] = useState<'usage' | 'errors' | 'insights'>('usage');
  const [range, setRange] = useState<UsageRange>('today');
  const [customFrom, setCustomFrom] = useState(() => beijingDay());
  const [customTo, setCustomTo] = useState(() => beijingDay());
  const [insightsRefreshNonce, setInsightsRefreshNonce] = useState(0);
  const [selectedCategory, setSelectedCategory] = useState<UsageCategoryId | 'all'>('all');
  const [selectedErrorModule, setSelectedErrorModule] = useState<string>('all');
  const [exporting, setExporting] = useState(false);
  const [exportNotice, setExportNotice] = useState('');
  const [copiedId, setCopiedId] = useState<string>('');
  const [stats, setStats] = useState<UsageStatsResponse | null>(null);
  const [errorStats, setErrorStats] = useState<ErrorStatsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [lastUpdated, setLastUpdated] = useState<number>(Date.now());

  // Pricing drawer state
  const [pricingOpen, setPricingOpen] = useState(false);
  const [pricingItems, setPricingItems] = useState<PricingConfigItem[]>([]);
  const [pricingDraft, setPricingDraft] = useState<Record<string, string>>({});
  const [pricingSaving, setPricingSaving] = useState(false);
  const [pricingMsg, setPricingMsg] = useState('');

  const loadStats = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      setError('');
      try {
        const [usageData, errData] = await Promise.all([
          fetchUsageStats({ range, from: customFrom, to: customTo }),
          fetchErrorStats({ range, from: customFrom, to: customTo }),
        ]);
        setStats(usageData);
        setErrorStats(errData);
        setLastUpdated(Date.now());
      } catch (err) {
        setError(err instanceof Error ? err.message : '加载动态统计失败');
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [range, customFrom, customTo],
  );

  const exportDiagnostics = async (download = false) => {
    setExporting(true); setExportNotice('正在整理故障与使用洞察…');
    try {
      const response = await fetch(`/api/usage-insights/export?${new URLSearchParams({ range, from: customFrom, to: customTo })}`, { credentials: 'include' });
      const bundle = await response.json();
      if (!response.ok) throw new Error(bundle.error || '诊断包生成失败');
      const suffix = bundle.faultCompleteness?.truncated || bundle.insights?.completeness?.truncated || bundle.insights?.incomplete || bundle.insights?.dropped ? ' 包内已标注数据缺失或截取情况，缩小日期可补充明细。' : '';
      const text = JSON.stringify(bundle, null, 2);
      const blob = new Blob([text], { type: 'application/json;charset=utf-8' });
      const saveFile = () => {
        const url = URL.createObjectURL(blob), anchor = document.createElement('a');
        anchor.href = url; anchor.download = `AI工作平台-诊断包-${bundle.range.from}_${bundle.range.to}.json`;
        document.body.appendChild(anchor); anchor.click(); anchor.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 30000);
      };
      if (download || blob.size > 600000) {
        saveFile(); setExportNotice((download ? '诊断包已下载，把这一个文件发给我即可。' : '信息较多，已自动下载诊断包。把这一个文件发给我即可，无需截图或逐条复制。') + suffix);
      } else {
        try { await navigator.clipboard.writeText(text); setExportNotice('诊断包已复制，直接粘贴给我即可。无需另行截图或逐条复制。' + suffix); }
        catch { saveFile(); setExportNotice('浏览器未允许复制，已改为下载诊断包，把这个文件发给我即可。' + suffix); }
      }
    } catch (err) { setExportNotice(err instanceof Error ? err.message : '导出失败，请稍后重试'); }
    finally { setExporting(false); }
  };

  const handleCopyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(key);
      window.setTimeout(() => setCopiedId((cur) => (cur === key ? '' : cur)), 1800);
    } catch {}
  };

  useEffect(() => {
    void loadStats(false);
  }, [loadStats]);

  // 30s lightweight auto-refresh for near real-time monitoring
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!document.hidden && !pricingOpen) {
        void loadStats(true);
      }
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [loadStats, pricingOpen]);

  const openPricingModal = async () => {
    setPricingOpen(true);
    setPricingMsg('');
    try {
      const items = await fetchPricingConfig();
      setPricingItems(items);
      const draft: Record<string, string> = {};
      for (const item of items) {
        draft[item.key] = String(item.currentPrice);
      }
      setPricingDraft(draft);
    } catch (err) {
      setPricingMsg(err instanceof Error ? err.message : '读取单价配置失败');
    }
  };

  const handleSavePricing = async () => {
    setPricingSaving(true);
    setPricingMsg('');
    try {
      const overrides: Record<string, number | null> = {};
      for (const item of pricingItems) {
        const raw = (pricingDraft[item.key] ?? '').trim();
        if (raw === '') {
          overrides[item.key] = null;
        } else {
          const parsed = Number(raw);
          if (Number.isFinite(parsed) && parsed >= 0) {
            overrides[item.key] = parsed;
          }
        }
      }
      const updated = await savePricingOverrides(overrides);
      setPricingItems(updated);
      setPricingMsg('单价已保存并实时重算统计结果');
      await loadStats(true);
    } catch (err) {
      setPricingMsg(err instanceof Error ? err.message : '保存失败');
    } finally {
      setPricingSaving(false);
    }
  };

  const handleResetAllPricing = async () => {
    setPricingSaving(true);
    setPricingMsg('');
    try {
      const overrides: Record<string, null> = {};
      for (const item of pricingItems) overrides[item.key] = null;
      const updated = await savePricingOverrides(overrides);
      setPricingItems(updated);
      const draft: Record<string, string> = {};
      for (const item of updated) draft[item.key] = String(item.currentPrice);
      setPricingDraft(draft);
      setPricingMsg('已恢复全部官方默认单价');
      await loadStats(true);
    } catch (err) {
      setPricingMsg(err instanceof Error ? err.message : '重置失败');
    } finally {
      setPricingSaving(false);
    }
  };

  const filteredModels = useMemo(() => {
    const list = stats?.models || [];
    if (selectedCategory === 'all') return list;
    return list.filter((m) => m.category === selectedCategory);
  }, [stats, selectedCategory]);

  const filteredEvents = useMemo(() => {
    const list = stats?.recentEvents || [];
    if (selectedCategory === 'all') return list;
    return list.filter((e) => e.category === selectedCategory);
  }, [stats, selectedCategory]);

  const maxDailyCost = useMemo(() => {
    const days = stats?.dailyTrend || [];
    return Math.max(0.01, ...days.map((d) => d.totalCostCny));
  }, [stats]);

  const resolvedRange = useMemo(
    () => resolveBeijingRange(range, customFrom, customTo),
    [range, customFrom, customTo],
  );

  const summary = stats?.summary;

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900">
      {/* Top Header */}
      <header className="sticky top-0 z-30 border-b border-[#DBEAFE] bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 transition-colors duration-150 hover:border-[#3B82F6] hover:bg-blue-50/60 hover:text-[#1E40AF] focus:outline-none focus:ring-2 focus:ring-[#1E40AF]/30"
            >
              <ArrowLeft className="h-4 w-4" />
              返回主页
            </button>
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#1E40AF] text-white">
                <BarChart3 className="h-4 w-4" />
              </div>
              <div>
                <h1 className="text-base font-bold tracking-tight text-[#1E3A8A]">动态统计</h1>
                <p className="text-xs text-slate-500">模型消耗估算、异常报错监控与使用洞察</p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onNavigate && <ModuleQuickNav current="collection" onNavigate={onNavigate} />}
            <div className="inline-flex overflow-hidden rounded-lg border border-[#1E40AF]/20 shadow-2xs">
              <button
                type="button"
                disabled={exporting}
                onClick={() => void exportDiagnostics()}
                className="inline-flex cursor-pointer items-center gap-1.5 bg-[#1E40AF] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Copy className="size-3.5" />
                {exporting ? '整理中…' : '一键复制诊断包'}
              </button>
              <button
                type="button"
                disabled={exporting}
                onClick={() => void exportDiagnostics(true)}
                title="直接下载 JSON 诊断包"
                aria-label="下载诊断包"
                className="inline-flex cursor-pointer items-center gap-1 border-l border-white/20 bg-blue-50/90 px-2.5 py-1.5 text-xs font-semibold text-[#1E40AF] transition-colors hover:bg-blue-100 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Download className="size-3.5" />
                <span className="hidden md:inline">下载</span>
              </button>
            </div>
            <button
              type="button"
              onClick={openPricingModal}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#DBEAFE] bg-blue-50/70 px-3 py-1.5 text-xs font-semibold text-[#1E40AF] transition-colors duration-150 hover:bg-blue-100 focus:outline-none focus:ring-2 focus:ring-[#1E40AF]/30"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              单价配置
            </button>
            <button
              type="button"
              onClick={() => {
                void loadStats(false);
                setInsightsRefreshNonce((n) => n + 1);
              }}
              disabled={loading}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors duration-150 hover:border-[#3B82F6] hover:text-[#1E40AF] disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              刷新
            </button>
          </div>
        </div>
      </header>
      {exportNotice && (
        <div role="status" className="mx-auto max-w-7xl px-4 pt-3 sm:px-6">
          <div className="flex items-center justify-between gap-2 rounded-xl border border-blue-200 bg-blue-50/80 px-3.5 py-2 text-xs font-medium text-[#1E40AF]">
            <span>{exportNotice}</span>
            <button type="button" onClick={() => setExportNotice('')} className="cursor-pointer text-blue-600 hover:text-blue-900" aria-label="关闭导出提示">
              <X className="size-3.5" />
            </button>
          </div>
        </div>
      )}

      <main className="mx-auto max-w-7xl space-y-5 px-4 py-5 sm:px-6">
        {/* Primary View Tabs + Range Filter Bar */}
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#DBEAFE] bg-white px-4 py-3 shadow-xs">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg bg-slate-100 p-0.5">
              <button
                type="button"
                onClick={() => setActiveTab('usage')}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                  activeTab === 'usage' ? 'bg-white text-[#1E40AF] shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <BarChart3 className="h-3.5 w-3.5" />
                消费与产出
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('errors')}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                  activeTab === 'errors' ? 'bg-white text-[#DC2626] shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <ShieldAlert className="h-3.5 w-3.5" />
                异常与报错监控
                {(errorStats?.summary.totalErrors || 0) > 0 && (
                  <span className="rounded-full bg-red-100 px-1.5 py-0.2 font-mono text-[10px] font-bold text-[#DC2626]">
                    {errorStats?.summary.totalErrors}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('insights')}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                  activeTab === 'insights' ? 'bg-white text-[#1E40AF] shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Sparkles className="h-3.5 w-3.5" />
                使用洞察
              </button>
            </div>
            <span className="hidden h-4 w-px bg-slate-200 sm:inline-block" />
            <div className="flex flex-wrap items-center gap-1.5">
              {RANGE_OPTIONS.map((opt) => {
                const active = range === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setRange(opt.id)}
                    className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors duration-150 focus:outline-none focus:ring-2 focus:ring-[#1E40AF]/30 ${
                      active
                        ? 'bg-[#1E40AF] text-white shadow-xs'
                        : 'bg-slate-100 text-slate-700 hover:bg-blue-50 hover:text-[#1E40AF]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
              {range === 'custom' && (
                <div className="ml-1 flex items-center gap-1.5">
                  <input
                    type="date"
                    value={customFrom}
                    onChange={(e) => setCustomFrom(e.target.value)}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-mono text-slate-800 focus:border-[#1E40AF] focus:outline-none"
                  />
                  <span className="text-xs text-slate-400">至</span>
                  <input
                    type="date"
                    value={customTo}
                    onChange={(e) => setCustomTo(e.target.value)}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-mono text-slate-800 focus:border-[#1E40AF] focus:outline-none"
                  />
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-3 text-xs text-slate-500">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-emerald-500" />
              每 30 秒自动刷新 · 更新于 <span className="font-mono">{formatTimeHm(lastUpdated)}</span>
            </span>
            {stats?.range && (
              <span className="hidden rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-600 sm:inline">
                {stats.range.from === stats.range.to ? stats.range.from : `${stats.range.from} ~ ${stats.range.to}`}
              </span>
            )}
          </div>
        </section>

        {error && (
          <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {activeTab === 'insights' ? <UsageInsightsPanel from={resolvedRange.from} to={resolvedRange.to} refreshNonce={insightsRefreshNonce} /> : activeTab === 'usage' ? (
        <>
        {/* Top Hero KPI Cards */}
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-[#DBEAFE] bg-white p-4 shadow-xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500">区间总预估花费</span>
              <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-[#B45309]">
                仅计成功任务
              </span>
            </div>
            <div className="mt-2 font-mono text-3xl font-bold tracking-tight text-[#1E3A8A] tabular-nums">
              {formatCny(summary?.totalCostCny || 0)}
            </div>
            <p className="mt-1.5 text-[11px] text-slate-500">
              按当前单价表实时估算，实际扣费以各云平台账单为准
            </p>
          </div>

          <div className="rounded-xl border border-[#DBEAFE] bg-white p-4 shadow-xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500">视频制作产出</span>
              <Video className="h-4 w-4 text-[#1E40AF]" />
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="font-mono text-3xl font-bold text-slate-900 tabular-nums">
                {summary?.totalVideos || 0}
              </span>
              <span className="text-xs font-medium text-slate-500">条视频</span>
            </div>
            <p className="mt-1.5 font-mono text-xs text-slate-500 tabular-nums">
              累计时长 {formatDuration(summary?.totalVideoSeconds || 0)}
            </p>
          </div>

          <div className="rounded-xl border border-[#DBEAFE] bg-white p-4 shadow-xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500">图片 / 语音 / 文本产出</span>
              <Activity className="h-4 w-4 text-[#3B82F6]" />
            </div>
            <div className="mt-2 grid grid-cols-3 gap-2 pt-0.5">
              <div>
                <div className="font-mono text-xl font-bold text-slate-900 tabular-nums">{summary?.totalImages || 0}</div>
                <div className="text-[11px] text-slate-500">生图(张)</div>
              </div>
              <div>
                <div className="font-mono text-xl font-bold text-slate-900 tabular-nums">{summary?.totalAudioCalls || 0}</div>
                <div className="text-[11px] text-slate-500">语音(次)</div>
              </div>
              <div>
                <div className="font-mono text-xl font-bold text-slate-900 tabular-nums">{summary?.totalTextCalls || 0}</div>
                <div className="text-[11px] text-slate-500">文字(次)</div>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-[#DBEAFE] bg-white p-4 shadow-xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500">调用成功率监控</span>
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            </div>
            <div className="mt-2 flex items-baseline gap-3">
              <span className="font-mono text-3xl font-bold text-slate-900 tabular-nums">
                {summary?.totalSuccessCount || 0}
              </span>
              <span className="text-xs text-slate-500">成功</span>
              {(summary?.totalFailedCount || 0) > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 font-mono text-xs font-semibold text-[#DC2626]">
                  <XCircle className="h-3 w-3" />
                  {summary?.totalFailedCount} 失败
                </span>
              )}
            </div>
            <p className="mt-1.5 text-[11px] text-slate-500">
              含媒体处理工具 {summary?.totalMediaCalls || 0} 次 · 失败任务不计入费用
            </p>
          </div>
        </section>

        {/* 5 Category Cards (Interactive Filter) */}
        <section>
          <div className="mb-2.5 flex items-center justify-between">
            <h2 className="text-sm font-bold text-[#1E3A8A]">五大业务分类消费拆解</h2>
            {selectedCategory !== 'all' && (
              <button
                type="button"
                onClick={() => setSelectedCategory('all')}
                className="cursor-pointer text-xs font-semibold text-[#1E40AF] hover:underline"
              >
                显示全部分类
              </button>
            )}
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {(stats?.categories || []).map((cat) => {
              const meta = CATEGORY_META[cat.id];
              const Icon = meta.icon;
              const isSelected = selectedCategory === cat.id;
              const volumeText =
                cat.id === 'video'
                  ? `${cat.successCount} 条 · ${formatDuration(cat.totalDurationSeconds)}`
                  : cat.id === 'image'
                    ? `${cat.totalImages} 张`
                    : cat.id === 'audio'
                      ? `${cat.successCount} 次${cat.totalChars ? ` · ${cat.totalChars}字` : ''}`
                      : cat.id === 'text'
                        ? `${cat.successCount} 次 · ${formatTokens(cat.totalTokens)}`
                        : `${cat.successCount} 次 · ${formatDuration(cat.totalDurationSeconds)}`;

              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelectedCategory(isSelected ? 'all' : cat.id)}
                  className={`cursor-pointer rounded-xl border bg-white p-3.5 text-left transition-all duration-150 focus:outline-none focus:ring-2 focus:ring-[#1E40AF]/30 ${
                    isSelected
                      ? `border-[#1E40AF] ring-2 ${meta.ringColor}/25 shadow-sm`
                      : 'border-[#DBEAFE] hover:border-[#3B82F6] hover:shadow-xs'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-semibold ${meta.accentBg} ${meta.accentText}`}>
                      <Icon className="h-3.5 w-3.5" />
                      {cat.label}
                    </span>
                    <span className="font-mono text-[11px] font-semibold text-slate-500 tabular-nums">
                      {cat.sharePct.toFixed(1)}%
                    </span>
                  </div>
                  <div className="mt-2.5 font-mono text-xl font-bold text-slate-900 tabular-nums">
                    {formatCny(cat.totalCostCny)}
                  </div>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className={`h-full rounded-full ${meta.barColor} transition-all duration-300`}
                      style={{ width: `${Math.min(100, Math.max(cat.totalCostCny > 0 ? 4 : 0, cat.sharePct))}%` }}
                    />
                  </div>
                  <div className="mt-2 flex items-center justify-between text-[11px] text-slate-600">
                    <span className="truncate font-mono tabular-nums">{volumeText}</span>
                    {cat.failedCount > 0 && (
                      <span className="shrink-0 font-mono font-semibold text-[#DC2626]">
                        {cat.failedCount}失败
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Daily Spend Trend (shown for multi-day ranges from 2026-12-04 onwards) */}
        {range !== 'today' && (stats?.dailyTrend?.length || 0) >= 1 && (
          <section className="rounded-xl border border-[#DBEAFE] bg-white p-4 shadow-xs">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-[#1E3A8A]">每日消费趋势</h2>
              <span className="text-xs text-slate-500">统计自 2026-12-04 起 · 悬停柱条可查看视频与生图数量</span>
            </div>
            <div className="flex h-44 items-end gap-3 overflow-x-auto pb-1 pt-2">
              {stats!.dailyTrend.map((day) => {
                const heightPct = Math.max(day.totalCostCny > 0 ? 10 : 3, (day.totalCostCny / maxDailyCost) * 100);
                const amountLabel = day.totalCostCny > 0 ? formatCny(day.totalCostCny) : '¥0';
                return (
                  <div key={day.date} className="group flex w-[68px] shrink-0 flex-col items-center gap-1.5">
                    <div className="flex h-32 w-full flex-col items-center justify-end gap-1 border-b border-slate-100">
                      <span
                        className={`shrink-0 whitespace-nowrap font-mono text-[11px] leading-none tabular-nums ${
                          day.totalCostCny > 0 ? 'font-bold text-[#1E3A8A]' : 'font-medium text-slate-400'
                        }`}
                      >
                        {amountLabel}
                      </span>
                      <div className="flex w-full flex-1 items-end justify-center">
                        <div
                          title={`${day.date}：${formatCny(day.totalCostCny)}（视频 ${day.videoCount} 条，生图 ${day.imageCount} 张）`}
                          className="w-9 rounded-t-md bg-[#3B82F6]/85 transition-colors duration-150 group-hover:bg-[#1E40AF]"
                          style={{ height: `${heightPct}%` }}
                        />
                      </div>
                    </div>
                    <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                      {day.date.slice(5)}
                    </span>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Model Breakdown Table */}
        <section className="rounded-xl border border-[#DBEAFE] bg-white shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
            <div>
              <h2 className="text-sm font-bold text-[#1E3A8A]">
                各模型产出与费用明细
                {selectedCategory !== 'all' && (
                  <span className="ml-2 rounded bg-blue-50 px-2 py-0.5 text-xs font-semibold text-[#1E40AF]">
                    {stats?.categories.find((c) => c.id === selectedCategory)?.label}
                  </span>
                )}
              </h2>
              <p className="text-xs text-slate-500">按预估消费金额降序排列，可点击上方分类卡片筛选</p>
            </div>
            <span className="font-mono text-xs text-slate-500">共 {filteredModels.length} 个模型</span>
          </div>

          {filteredModels.length === 0 ? (
            <div className="px-4 py-10 text-center text-sm text-slate-500">
              当前时间范围内暂无调用记录，使用任意创作/生图/配音模块后将实时出现在这里。
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-100 bg-slate-50/80 text-slate-600">
                    <th className="px-4 py-2.5 font-semibold">模型名称</th>
                    <th className="px-3 py-2.5 font-semibold">所属模块</th>
                    <th className="px-3 py-2.5 font-semibold">所属平台</th>
                    <th className="px-3 py-2.5 font-semibold">分类</th>
                    <th className="px-3 py-2.5 text-right font-semibold">成功产出</th>
                    <th className="px-3 py-2.5 text-right font-semibold">用量明细</th>
                    <th className="px-3 py-2.5 text-right font-semibold">失败次数</th>
                    <th className="px-4 py-2.5 text-right font-semibold">预估花费</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredModels.map((row) => {
                    const usageDetail =
                      row.category === 'video'
                        ? `${formatDuration(row.totalDurationSeconds)}${
                            Object.keys(row.resolutions).length
                              ? ` (${Object.entries(row.resolutions).map(([k, v]) => `${k.toUpperCase()}×${v}`).join(', ')})`
                              : ''
                          }`
                        : row.category === 'image'
                          ? `${row.totalImages} 张`
                          : row.category === 'audio'
                            ? row.totalChars > 0
                              ? `${row.totalChars} 字`
                              : row.totalDurationSeconds > 0
                                ? formatDuration(row.totalDurationSeconds)
                                : `${row.successCount} 次`
                            : row.category === 'text'
                              ? `入 ${formatTokens(row.totalInputTokens)} / 出 ${formatTokens(row.totalOutputTokens)}`
                              : formatDuration(row.totalDurationSeconds);

                    return (
                      <tr key={`${row.category}-${row.provider}-${row.model}`} className="transition-colors hover:bg-blue-50/40">
                        <td className="px-4 py-2.5">
                          <div className="font-semibold text-slate-900">{row.modelLabel}</div>
                          <div className="font-mono text-[11px] text-slate-400">{row.model}</div>
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex flex-wrap gap-1">
                            {(row.moduleLabels && row.moduleLabels.length > 0 ? row.moduleLabels : ['其他模块']).map((modLabel) => (
                              <span
                                key={modLabel}
                                className="rounded bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-[#1E40AF]"
                              >
                                {modLabel}
                              </span>
                            ))}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-slate-700">{row.providerLabel}</td>
                        <td className="px-3 py-2.5">
                          <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                            {row.categoryLabel}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-semibold text-slate-900 tabular-nums">
                          {row.category === 'image' ? `${row.totalImages} 张` : `${row.successCount} ${row.category === 'video' ? '条' : '次'}`}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-slate-600 tabular-nums">{usageDetail}</td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                          {row.failedCount > 0 ? (
                            <span className="rounded bg-red-50 px-1.5 py-0.5 font-semibold text-[#DC2626]">{row.failedCount}</span>
                          ) : (
                            <span className="text-slate-400">0</span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono font-bold text-[#1E3A8A] tabular-nums">
                          {formatCny(row.totalCostCny)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Recent Real-Time Activity Feed */}
        <section className="rounded-xl border border-[#DBEAFE] bg-white shadow-xs">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <div className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-[#1E40AF]" />
              <h2 className="text-sm font-bold text-[#1E3A8A]">
                {stats?.range.from && stats.range.from === stats.range.to
                  ? `当天全部实时动态（共 ${filteredEvents.length} 条）`
                  : `区间全部实时动态（共 ${filteredEvents.length} 条）`}
              </h2>
            </div>
          </div>
          {filteredEvents.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-slate-500">暂无近期流水</div>
          ) : (
            <div className="max-h-[420px] overflow-y-auto divide-y divide-slate-100">
              {filteredEvents.map((ev) => (
                <div key={ev.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-xs hover:bg-slate-50">
                  <div className="flex items-center gap-2.5">
                    <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                      {ev.createdDate.slice(5)} {formatTimeHm(ev.createdAt)}
                    </span>
                    <span
                      className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                        ev.status === 'succeeded' ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-[#DC2626]'
                      }`}
                    >
                      {ev.status === 'succeeded' ? '成功' : '失败'}
                    </span>
                    {ev.moduleLabel && (
                      <span className="inline-flex items-center rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#1E40AF]">
                        {ev.moduleLabel}
                      </span>
                    )}
                    <span className="font-semibold text-slate-800">{ev.modelLabel}</span>
                    <span className="text-slate-400">· {ev.providerLabel}</span>
                    {ev.resolution && (
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600">
                        {ev.resolution.toUpperCase()}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-3 font-mono tabular-nums">
                    <span className="text-slate-500">
                      {ev.category === 'video' || ev.category === 'media'
                        ? formatDuration(ev.durationSeconds)
                        : ev.category === 'image'
                          ? `${ev.quantity}张`
                          : ev.category === 'text'
                            ? formatTokens(ev.inputTokens + ev.outputTokens)
                            : ev.unit === 'char'
                              ? `${ev.quantity}字`
                              : formatDuration(ev.durationSeconds)}
                    </span>
                    <span className="w-16 text-right font-semibold text-[#1E3A8A]">
                      {ev.status === 'succeeded' ? formatCny(ev.costCny) : '¥0.00'}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
        </>
        ) : (
        <>
        {/* Error Monitoring View */}
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="rounded-xl border border-red-200 bg-white p-4 shadow-xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500">区间总报错次数</span>
              <ShieldAlert className="h-4 w-4 text-[#DC2626]" />
            </div>
            <div className="mt-2 font-mono text-3xl font-bold text-[#DC2626] tabular-nums">
              {errorStats?.summary.totalErrors || 0}
            </div>
            <p className="mt-1 text-[11px] text-slate-500">
              涉及 {errorStats?.summary.affectedModules || 0} 个工作模块
            </p>
          </div>
          <div className="rounded-xl border border-[#DBEAFE] bg-white p-4 shadow-xs">
            <div className="text-xs font-semibold text-slate-500">最高频报错模块</div>
            <div className="mt-2 truncate text-lg font-bold text-slate-900">
              {errorStats?.summary.topModuleLabel || '无'}
            </div>
            <p className="mt-1 font-mono text-xs text-slate-500 tabular-nums">
              共 {errorStats?.summary.topModuleCount || 0} 次异常
            </p>
          </div>
          <div className="rounded-xl border border-[#DBEAFE] bg-white p-4 shadow-xs">
            <div className="text-xs font-semibold text-slate-500">头号共性问题</div>
            <div className="mt-2 truncate text-sm font-bold text-slate-900" title={errorStats?.summary.topSignature || '无'}>
              {errorStats?.summary.topSignature || '无'}
            </div>
            <p className="mt-1 font-mono text-xs text-slate-500 tabular-nums">
              出现 {errorStats?.summary.topSignatureCount || 0} 次
            </p>
          </div>
        </section>

        {/* By Module Error Counts */}
        <section className="rounded-xl border border-[#DBEAFE] bg-white p-4 shadow-xs">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-bold text-[#1E3A8A]">各工作模块报错分布（点击筛选明细）</h2>
            {selectedErrorModule !== 'all' && (
              <button
                type="button"
                onClick={() => setSelectedErrorModule('all')}
                className="cursor-pointer text-xs font-semibold text-[#1E40AF] hover:underline"
              >
                显示全部模块
              </button>
            )}
          </div>
          {(errorStats?.byModule?.length || 0) === 0 ? (
            <div className="py-6 text-center text-xs text-slate-500">当前时间范围内暂无模块报错记录，系统运行平稳。</div>
          ) : (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              {errorStats!.byModule.map((mod) => {
                const active = selectedErrorModule === mod.module;
                return (
                  <button
                    key={mod.module}
                    type="button"
                    onClick={() => setSelectedErrorModule(active ? 'all' : mod.module)}
                    className={`cursor-pointer rounded-lg border p-3 text-left transition-colors ${
                      active ? 'border-[#DC2626] bg-red-50/40 ring-1 ring-[#DC2626]/30' : 'border-slate-200 hover:border-red-300'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-800">{mod.moduleLabel}</span>
                      <span className="font-mono font-bold text-[#DC2626] tabular-nums">{mod.count} 次</span>
                    </div>
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                      <div className="h-full rounded-full bg-[#DC2626]" style={{ width: `${Math.max(6, mod.sharePct)}%` }} />
                    </div>
                    <div className="mt-1.5 flex items-center justify-between font-mono text-[10px] text-slate-500">
                      <span>占比 {mod.sharePct}%</span>
                      <span>最近 {formatTimeHm(mod.latestAt)}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Top Recurring Signatures */}
        <section className="rounded-xl border border-[#DBEAFE] bg-white shadow-xs">
          <div className="border-b border-slate-100 px-4 py-3">
            <h2 className="text-sm font-bold text-[#1E3A8A]">高频共性问题排行（Top 15）</h2>
            <p className="text-xs text-slate-500">自动归类相同根因，方便优先优化最高频的故障点</p>
          </div>
          {(errorStats?.topSignatures?.length || 0) === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-slate-500">暂无高频共性报错</div>
          ) : (
            <div className="divide-y divide-slate-100">
              {errorStats!.topSignatures.map((sig, idx) => {
                const copyKey = `sig-${idx}`;
                const diagText = `【高频报错】${sig.signature}\n出现次数：${sig.count}\n涉及模块：${sig.modules.join('、')}\n涉及模型：${sig.models.join('、') || '无'}\n最新报错：${sig.latestMessage}\n诊断：${JSON.stringify(sig.diagnostic || {})}\n本组明细（最近${sig.occurrences?.length || 0}次，最多10次）：\n${JSON.stringify(sig.occurrences || [], null, 2)}`;
                return (
                  <div key={sig.signature} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3 text-xs hover:bg-slate-50">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex h-5 w-5 items-center justify-center rounded bg-red-50 font-mono text-[11px] font-bold text-[#DC2626]">
                          {idx + 1}
                        </span>
                        <span className="font-bold text-slate-900">{sig.signature}</span>
                        <span className="rounded-full bg-red-100 px-2 py-0.5 font-mono text-[11px] font-bold text-[#DC2626]">
                          {sig.count} 次
                        </span>
                        {sig.modules.map((m) => (
                          <span key={m} className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                            {m}
                          </span>
                        ))}
                      </div>
                      <p className="truncate font-mono text-[11px] text-slate-500" title={sig.latestMessage}>
                        示例：{sig.latestMessage}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleCopyText(copyKey, diagText)}
                      className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:border-[#1E40AF] hover:text-[#1E40AF]"
                    >
                      {copiedId === copyKey ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                      {copiedId === copyKey ? '已复制' : '复制排查'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Recent Error Logs */}
        <section className="rounded-xl border border-[#DBEAFE] bg-white shadow-xs">
          <div className="border-b border-slate-100 px-4 py-3">
            <h2 className="text-sm font-bold text-[#1E3A8A]">最近错误记录明细（最新 50 条）</h2>
          </div>
          {((errorStats?.recentErrors || []).filter((e) => selectedErrorModule === 'all' || e.module === selectedErrorModule)).length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-slate-500">暂无错误明细</div>
          ) : (
            <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
              {(errorStats?.recentErrors || [])
                .filter((e) => selectedErrorModule === 'all' || e.module === selectedErrorModule)
                .map((item) => {
                  const copyKey = `err-${item.id}`;
                  const diagText = `时间：${item.createdDate} ${formatTimeHm(item.createdAt)}\n模块：${item.moduleLabel}\n模型：${item.modelLabel || item.model || '无'}\n阶段：${item.stage || '无'}\nHTTP：${item.httpStatus || '无'}\n错误：${item.message}\n诊断：${JSON.stringify(item.diagnostic || {})}`;
                  return (
                    <div key={item.id} className="flex flex-wrap items-start justify-between gap-2 px-4 py-2.5 text-xs hover:bg-slate-50">
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-[11px] text-slate-400">
                            {item.createdDate.slice(5)} {formatTimeHm(item.createdAt)}
                          </span>
                          <span className="rounded bg-red-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#DC2626]">
                            {item.moduleLabel}
                          </span>
                          {item.modelLabel && <span className="font-semibold text-slate-700">{item.modelLabel}</span>}
                          {item.httpStatus > 0 && (
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600">
                              HTTP {item.httpStatus}
                            </span>
                          )}
                          {item.stage && <span className="font-mono text-[10px] text-slate-400">stage: {item.stage}</span>}
                        </div>
                        <div className="break-all font-mono text-[11px] text-slate-600">{item.message}</div>
                        {item.diagnostic?.hint && <div className="text-[11px] leading-5 text-slate-500">{item.diagnostic.hint}</div>}
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleCopyText(copyKey, diagText)}
                        className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded border border-slate-200 px-2 py-0.5 text-[10px] font-semibold text-slate-500 hover:border-[#1E40AF] hover:text-[#1E40AF]"
                      >
                        {copiedId === copyKey ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                        {copiedId === copyKey ? '已复制' : '复制'}
                      </button>
                    </div>
                  );
                })}
            </div>
          )}
        </section>
        </>
        )}
      </main>

      {/* Pricing Configuration Modal */}
      {pricingOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-xs">
          <div className="flex max-h-[85vh] w-full max-w-3xl flex-col rounded-2xl border border-[#DBEAFE] bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
              <div>
                <h3 className="text-base font-bold text-[#1E3A8A]">模型单价配置（可随时校准）</h3>
                <p className="text-xs text-slate-500">修改后立即按新单价重新核算今日及历史统计金额</p>
              </div>
              <button
                type="button"
                onClick={() => setPricingOpen(false)}
                className="cursor-pointer rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-3">
              {pricingMsg && (
                <div className="mb-3 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-medium text-[#1E40AF]">
                  {pricingMsg}
                </div>
              )}
              <div className="divide-y divide-slate-100">
                {pricingItems.map((item) => (
                  <div key={item.key} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs">
                    <div>
                      <div className="font-semibold text-slate-900">
                        {item.label}
                        {item.isOverridden && (
                          <span className="ml-1.5 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#B45309]">
                            已自定义
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {item.provider} · 官方默认 {item.defaultPrice} {item.unitLabel}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-slate-400">¥</span>
                      <input
                        type="number"
                        step="0.001"
                        min="0"
                        value={pricingDraft[item.key] ?? ''}
                        onChange={(e) => setPricingDraft((prev) => ({ ...prev, [item.key]: e.target.value }))}
                        className="w-24 rounded-lg border border-slate-200 px-2.5 py-1 text-right font-mono text-xs text-slate-900 focus:border-[#1E40AF] focus:outline-none"
                      />
                      <span className="w-16 text-[11px] text-slate-500">{item.unitLabel}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-slate-100 px-5 py-3">
              <button
                type="button"
                onClick={() => void handleResetAllPricing()}
                disabled={pricingSaving}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                恢复全部默认
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPricingOpen(false)}
                  className="cursor-pointer rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  关闭
                </button>
                <button
                  type="button"
                  onClick={() => void handleSavePricing()}
                  disabled={pricingSaving}
                  className="cursor-pointer rounded-lg bg-[#1E40AF] px-4 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-blue-800 disabled:opacity-50"
                >
                  {pricingSaving ? '保存中...' : '保存并重算'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
