import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  CalendarDays,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Cloud,
  Layers,
  Network,
  Radio,
  Workflow,
  Coins,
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
  Wallet,
  Wrench,
  X,
  XCircle,
} from 'lucide-react';
import '../components/glacier-glass.css';
import GlacierDialog from '../components/GlacierDialog';
import UsageInsightsPanel from '../components/UsageInsightsPanel';
import HomeBackButton from '../components/HomeBackButton';
import ModuleQuickNav, { type ModuleId } from '../components/ModuleQuickNav';
import {
  fetchAccountBalances,
  fetchErrorStats,
  fetchPricingConfig,
  fetchUsageStats,
  savePricingOverrides,
  type AccountBalancesResponse,
  type ErrorStatsResponse,
  type PricingConfigItem,
  type UsageCategoryId,
  type UsageModelBreakdown,
  type UsageRange,
  type UsageStatsResponse,
} from '../lib/usageStats';

interface UsageStatsPageProps {
  onBack: () => void;
  onNavigate?: (module: ModuleId) => void;
}

const PROVIDER_LOGOS = new Map([
  // Original site icons from volcengine.com and qwenlm.github.io.
  ['volcengine', 'volcengine.png'],
  ['aliyun', 'qwen.png'],
  // ICON.svg from DeepSeek's official awesome-deepseek-integration repository.
  ['deepseek', 'deepseek.svg'],
]);

const PROVIDER_MARKS = new Map([
  ['apimart', { Icon: Workflow, tone: 'indigo' }],
  ['minimax', { Icon: Radio, tone: 'purple' }],
  ['zhipu', { Icon: Network, tone: 'teal' }],
  ['siliconflow', { Icon: Layers, tone: 'teal' }],
]);

function UsageProviderIcon({ provider, compact = false }: { provider: string; compact?: boolean }) {
  const id = provider.trim().toLowerCase();
  const logo = PROVIDER_LOGOS.get(id);
  const { Icon, tone } = PROVIDER_MARKS.get(id) ?? { Icon: Cloud, tone: 'neutral' };
  return (
    <span className={`stats-provider-icon${compact ? ' stats-provider-icon-compact' : ''}`} data-tone={logo ? 'brand' : tone} aria-hidden="true">
      {logo ? <img src={`${import.meta.env.BASE_URL}provider-logos/${logo}`} alt="" /> : <Icon strokeWidth={1.8} />}
    </span>
  );
}

function groupUsageProviders(models: UsageModelBreakdown[]) {
  const groups = new Map<string, { id: string; label: string; cost: number; calls: number }>();
  for (const model of models) {
    const id = model.provider.trim().toLowerCase();
    const group = groups.get(id) ?? { id, label: model.providerLabel || model.provider || '其他平台', cost: 0, calls: 0 };
    group.cost += model.totalCostCny;
    group.calls += model.successCount + model.failedCount;
    groups.set(id, group);
  }
  return [...groups.values()].sort((a, b) => b.cost - a.cost || b.calls - a.calls || a.label.localeCompare(b.label, 'zh-CN'));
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
    accentBg: 'bg-(--stats-tint)',
    accentText: 'text-(--stats-cyan)',
    barColor: 'bg-(--stats-cyan)',
    ringColor: 'ring-(--stats-cyan)',
  },
  image: {
    icon: ImageIcon,
    accentBg: 'bg-(--stats-sky-tint)',
    accentText: 'text-(--stats-sky)',
    barColor: 'bg-(--stats-sky)',
    ringColor: 'ring-(--stats-sky)',
  },
  audio: {
    icon: Mic,
    accentBg: 'bg-(--stats-amber-tint)',
    accentText: 'text-(--stats-amber)',
    barColor: 'bg-(--stats-amber)',
    ringColor: 'ring-(--stats-amber)',
  },
  text: {
    icon: FileText,
    accentBg: 'bg-(--stats-indigo-tint)',
    accentText: 'text-(--stats-indigo)',
    barColor: 'bg-(--stats-indigo)',
    ringColor: 'ring-(--stats-indigo)',
  },
  media: {
    icon: Wrench,
    accentBg: 'bg-(--stats-raised)',
    accentText: 'text-(--stats-secondary)',
    barColor: 'bg-(--stats-muted)',
    ringColor: 'ring-(--stats-muted)',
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
  const [balances, setBalances] = useState<AccountBalancesResponse | null>(null);
  const [balancesLoading, setBalancesLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);
  const latestRequest = useRef(0);

  // Pricing drawer state
  const [pricingOpen, setPricingOpen] = useState(false);
  const [pricingItems, setPricingItems] = useState<PricingConfigItem[]>([]);
  const [pricingDraft, setPricingDraft] = useState<Record<string, string>>({});
  const [pricingSaving, setPricingSaving] = useState(false);
  const [pricingMsg, setPricingMsg] = useState('');

  const loadStats = useCallback(
    async (silent = false) => {
      const requestId = ++latestRequest.current;
      if (!silent) {
        setLoading(true);
        setError('');
      }
      try {
        const [usageData, errData] = await Promise.all([
          fetchUsageStats({ range, from: customFrom, to: customTo }),
          fetchErrorStats({ range, from: customFrom, to: customTo }),
        ]);
        if (requestId !== latestRequest.current) return;
        setError('');
        setStats(usageData);
        setErrorStats(errData);
        setLastUpdated(Date.now());
      } catch (err) {
        if (requestId === latestRequest.current) setError(err instanceof Error ? err.message : '加载动态统计失败');
      } finally {
        if (requestId === latestRequest.current) setLoading(false);
      }
    },
    [range, customFrom, customTo],
  );

  const loadBalances = useCallback(async (forceRefresh = false) => {
    setBalancesLoading(true);
    try {
      const data = await fetchAccountBalances(forceRefresh);
      setBalances(data);
    } catch {
      // Keep previous balance snapshot on transient errors.
    } finally {
      setBalancesLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadBalances(false);
  }, [loadBalances]);

  const exportDiagnostics = async (download = false) => {
    setExporting(true); setExportNotice('正在整理故障与使用洞察…');
    try {
      const response = await fetch(`/api/usage-insights/export?${new URLSearchParams({ range, from: customFrom, to: customTo })}`, { credentials: 'include' });
      const bundle = await response.json();
      if (!response.ok) throw new Error(bundle.error || '诊断包生成失败');
      const suffix = bundle.faultCompleteness?.truncated || bundle.insights?.completeness?.truncated || bundle.insights?.incomplete || bundle.insights?.dropped || bundle.learningReferences?.incomplete || bundle.learningReferences?.truncated || bundle.learningReferences?.dropped || bundle.learningReferences?.pending ? ' 包内已标注数据缺失或截取情况，缩小日期可补充明细。' : '';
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

  const providers = useMemo(() => groupUsageProviders(filteredModels), [filteredModels]);
  const providerTotal = providers.reduce((total, provider) => total + provider.cost, 0);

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
    <div className="stats-console min-h-dvh">
      {/* Top Header */}
      <header className="stats-toolbar sticky top-0 z-30 flex min-h-14 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-(--stats-line) bg-(--stats-panel) px-4 py-2 backdrop-blur-md md:px-6">
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          <HomeBackButton onClick={onBack} />
          {onNavigate && <ModuleQuickNav current="collection" onNavigate={onNavigate} className="glacier-nav" />}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex overflow-hidden rounded-lg border border-(--stats-cyan) shadow-2xs">
              <button
                type="button"
                disabled={exporting}
                onClick={() => void exportDiagnostics()}
                className="inline-flex cursor-pointer items-center gap-1.5 bg-(--stats-cyan) px-3 py-1.5 text-xs font-semibold text-(--stats-on-accent) transition-colors hover:bg-(--stats-cyan-hover) disabled:cursor-not-allowed disabled:opacity-50"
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
                className="inline-flex cursor-pointer items-center gap-1 border-l border-(--stats-line) bg-(--stats-tint) px-2.5 py-1.5 text-xs font-semibold text-(--stats-cyan) transition-colors hover:bg-(--stats-raised) disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Download className="size-3.5" />
                <span className="hidden md:inline">下载</span>
              </button>
            </div>
            <button
              type="button"
              onClick={openPricingModal}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-(--stats-line) bg-(--stats-tint) px-3 py-1.5 text-xs font-semibold text-(--stats-cyan) transition-colors duration-150 hover:bg-(--stats-raised) focus:outline-none focus:ring-2 focus:ring-(--stats-cyan)/30"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              单价配置
            </button>
            <button
              type="button"
              onClick={() => {
                void loadStats(false);
                void loadBalances(true);
                setInsightsRefreshNonce((n) => n + 1);
              }}
              disabled={loading}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-(--stats-line) bg-(--stats-panel) px-3 py-1.5 text-xs font-semibold text-(--stats-secondary) transition-colors duration-150 hover:border-(--stats-sky) hover:text-(--stats-cyan) disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              刷新
            </button>
        </div>
      </header>
      {exportNotice && (
        <div role="status" className="mx-auto max-w-[74rem] px-4 pt-3 sm:px-6">
          <div className="flex items-center justify-between gap-2 rounded-xl border border-(--stats-line) bg-(--stats-tint) px-3.5 py-2 text-xs font-medium text-(--stats-cyan)">
            <span>{exportNotice}</span>
            <button type="button" onClick={() => setExportNotice('')} className="cursor-pointer text-(--stats-cyan) hover:text-(--stats-cyan-hover)" aria-label="关闭导出提示">
              <X className="size-3.5" />
            </button>
          </div>
        </div>
      )}

      <main className="mx-auto max-w-[74rem] space-y-5 px-4 pb-24 pt-6 sm:px-6">
        <div className="stats-heading flex items-center gap-3.5">
          <span className="stats-heading-icon" aria-hidden="true"><Activity className="size-5" /></span>
          <h1 className="text-[clamp(1.65rem,3vw,2.45rem)] font-bold tracking-[-0.03em]">动态统计</h1>
        </div>
        {/* Primary View Tabs + Range Filter Bar */}
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-(--stats-line) bg-(--stats-panel) px-4 py-3 shadow-xs">
          <div className="flex flex-wrap items-center gap-2">
            <div className="stats-tabs inline-flex flex-wrap gap-1" role="group" aria-label="统计视图">
              <button
                type="button"
                aria-pressed={activeTab === 'usage'}
                onClick={() => setActiveTab('usage')}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                  activeTab === 'usage' ? 'stats-tab-active text-(--stats-cyan)' : 'text-(--stats-secondary) hover:text-(--stats-ink)'
                }`}
              >
                <BarChart3 className="h-3.5 w-3.5" />
                消费与产出
              </button>
              <button
                type="button"
                aria-pressed={activeTab === 'errors'}
                onClick={() => setActiveTab('errors')}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                  activeTab === 'errors' ? 'stats-tab-active text-(--stats-red)' : 'text-(--stats-secondary) hover:text-(--stats-ink)'
                }`}
              >
                <ShieldAlert className="h-3.5 w-3.5" />
                异常与报错监控
                {(errorStats?.summary.totalErrors || 0) > 0 && (
                  <span className="rounded-full bg-(--stats-red-tint) px-1.5 py-0.2 font-mono text-[10px] font-bold text-(--stats-red)">
                    {errorStats?.summary.totalErrors}
                  </span>
                )}
              </button>
              <button
                type="button"
                aria-pressed={activeTab === 'insights'}
                onClick={() => setActiveTab('insights')}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                  activeTab === 'insights' ? 'stats-tab-active text-(--stats-cyan)' : 'text-(--stats-secondary) hover:text-(--stats-ink)'
                }`}
              >
                <Sparkles className="h-3.5 w-3.5" />
                使用洞察
              </button>
            </div>
            <span className="hidden h-4 w-px bg-(--stats-raised) sm:inline-block" />
            <div className="flex min-w-0 flex-wrap items-center gap-1.5" role="group" aria-label="统计日期范围">
              <CalendarDays className="mr-0.5 size-4 text-(--stats-sky)" aria-hidden="true" />
              {RANGE_OPTIONS.map((opt) => {
                const active = range === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setRange(opt.id)}
                    className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors duration-150 focus:outline-none focus:ring-2 focus:ring-(--stats-cyan)/30 ${
                      active
                        ? 'bg-(--stats-cyan) text-(--stats-on-accent) shadow-xs'
                        : 'bg-(--stats-raised) text-(--stats-secondary) hover:bg-(--stats-tint) hover:text-(--stats-cyan)'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
              {range === 'custom' && (
                <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                  <input
                    type="date"
                    aria-label="起始日期"
                    value={customFrom}
                    onChange={(event) => {
                      const date = event.target.value;
                      setCustomFrom(date);
                      if (date && (!customTo || customTo < date)) setCustomTo(date);
                    }}
                    className="rounded-lg border border-(--stats-line) bg-(--stats-panel) px-2.5 py-1 text-xs font-mono text-(--stats-ink) focus:border-(--stats-cyan) focus:outline-none"
                  />
                  <span className="text-xs text-(--stats-muted)">至</span>
                  <input
                    type="date"
                    aria-label="结束日期"
                    value={customTo}
                    onChange={(event) => {
                      const date = event.target.value;
                      setCustomTo(date);
                      if (date && (!customFrom || customFrom > date)) setCustomFrom(date);
                    }}
                    className="rounded-lg border border-(--stats-line) bg-(--stats-panel) px-2.5 py-1 text-xs font-mono text-(--stats-ink) focus:border-(--stats-cyan) focus:outline-none"
                  />
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs text-(--stats-muted)">
            <span className="inline-flex min-h-7 items-center gap-1.5 rounded-full border border-(--stats-line-subtle) bg-white/70 px-2.5">
              {loading
                ? <><RefreshCw className="size-3 animate-spin" aria-hidden="true" />正在刷新</>
                : error
                  ? <><AlertTriangle className="size-3 text-(--stats-amber)" aria-hidden="true" />刷新失败{lastUpdated ? ` · 上次 ${formatTimeHm(lastUpdated)}` : ''}</>
                  : <><span className="size-1.5 rounded-full bg-(--stats-green)" aria-hidden="true" />每 30 秒自动刷新{lastUpdated ? ` · 更新于 ${formatTimeHm(lastUpdated)}` : ''}</>}
            </span>
            {stats?.range && (
              <span className="hidden rounded bg-(--stats-raised) px-2 py-0.5 font-mono text-[11px] text-(--stats-secondary) sm:inline">
                {stats.range.from === stats.range.to ? stats.range.from : `${stats.range.from} ~ ${stats.range.to}`}
              </span>
            )}
          </div>
        </section>

        {error && (
          <div role="alert" className="flex items-center gap-2 rounded-xl border border-(--stats-red-line) bg-(--stats-red-tint) px-4 py-3 text-sm text-(--stats-red)">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {activeTab === 'insights' ? <div className="stats-insights"><UsageInsightsPanel from={resolvedRange.from} to={resolvedRange.to} refreshNonce={insightsRefreshNonce} /></div> : activeTab === 'usage' ? (
        <>
        {/* Cloud Account Balances */}
        {balances && balances.accounts.length > 0 && (
          <section className="grid grid-cols-1 gap-3 sm:grid-cols-2" aria-label="云平台账户余额">
            {balances.accounts.map((acc) => {
              const amount = Number(acc.availableBalance ?? 0);
              const isCritical = acc.status === 'ok' && (amount < 30 || Number(acc.arrearsBalance || 0) > 0);
              const isLow = acc.status === 'ok' && !isCritical && amount < 100;
              return (
                <div
                  key={acc.provider}
                  className={`stats-glass-card flex items-center justify-between gap-3 rounded-2xl border px-4 py-3 ${
                    isCritical
                      ? 'border-(--stats-red-line) bg-(--stats-red-tint)'
                      : isLow
                        ? 'border-(--stats-amber-line) bg-(--stats-amber-tint)'
                        : 'border-(--stats-line) bg-(--stats-panel)'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <Wallet className={`size-4 shrink-0 ${isCritical ? 'text-(--stats-red)' : isLow ? 'text-(--stats-amber)' : 'text-(--stats-cyan)'}`} />
                      <span className="text-xs font-bold text-(--stats-ink)">{acc.label}账户余额</span>
                      {acc.status === 'ok' && (
                        <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                          isCritical
                            ? 'bg-(--stats-red) text-white'
                            : isLow
                              ? 'bg-(--stats-amber) text-white'
                              : 'bg-(--stats-green-tint) text-(--stats-green)'
                        }`}>
                          {Number(acc.arrearsBalance || 0) > 0 ? '已欠费' : isCritical ? '余额告急' : isLow ? '余额偏低' : '余额充足'}
                        </span>
                      )}
                      {balancesLoading && <RefreshCw className="size-3 animate-spin text-(--stats-muted)" />}
                    </div>
                    {acc.status === 'unconfigured' && (
                      <p className="mt-1 truncate font-mono text-[11px] text-(--stats-muted)" title={acc.envHint}>
                        未配置只读密钥（{acc.envHint}）
                      </p>
                    )}
                    {acc.status === 'error' && (
                      <p className="mt-1 truncate text-[11px] text-(--stats-red)" title={acc.error}>
                        查询失败：{acc.error}
                      </p>
                    )}
                    {acc.status === 'ok' && (
                      <p className="mt-1 text-[11px] text-(--stats-muted)">
                        现金余额 {formatCny(acc.cashBalance ?? amount)}
                        {Number(acc.arrearsBalance || 0) > 0 ? ` · 欠费 ${formatCny(acc.arrearsBalance || 0)}` : ''}
                        {balances.fetchedAt ? ` · ${formatTimeHm(Date.parse(balances.fetchedAt))} 同步` : ''}
                      </p>
                    )}
                  </div>
                  <div className="shrink-0 text-right">
                    {acc.status === 'ok' ? (
                      <div className={`font-mono text-xl font-bold tabular-nums ${
                        isCritical ? 'text-(--stats-red)' : isLow ? 'text-(--stats-amber)' : 'text-(--stats-ink)'
                      }`}>
                        {formatCny(amount)}
                      </div>
                    ) : (
                      <span className="font-mono text-sm font-semibold text-(--stats-muted)">--</span>
                    )}
                  </div>
                </div>
              );
            })}
          </section>
        )}

        {/* Top Hero KPI Cards */}
        <section className="stats-kpis grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
          <div className="stats-primary-kpi rounded-2xl border p-4.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 text-xs font-semibold text-white">
                <span className="flex size-7 items-center justify-center rounded-xl bg-white/20 text-white backdrop-blur-xs">
                  <Coins className="size-4" />
                </span>
                区间总预估花费
              </span>
              <span className="rounded-full bg-white/18 px-2.5 py-0.5 text-[11px] font-semibold text-white backdrop-blur-xs">
                仅计成功任务
              </span>
            </div>
            <div className="mt-3 break-words font-mono text-[clamp(1.55rem,3vw,2.25rem)] font-bold tracking-tight text-white tabular-nums">
              {formatCny(summary?.totalCostCny || 0)}
            </div>
            <p className="mt-1.5 text-[11px] text-(--stats-secondary)">
              按当前单价表实时估算，实际扣费以各云平台账单为准
            </p>
          </div>

          <div className="rounded-2xl border p-4.5">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 text-xs font-semibold text-(--stats-secondary)">
                <span className="flex size-7 items-center justify-center rounded-xl bg-blue-50 text-blue-600 ring-1 ring-blue-100">
                  <Video className="size-4" />
                </span>
                视频制作产出
              </span>
            </div>
            <div className="mt-3 flex items-baseline gap-2">
              <span className="font-mono text-3xl font-bold text-(--stats-ink) tabular-nums">
                {summary?.totalVideos || 0}
              </span>
              <span className="text-xs font-medium text-(--stats-muted)">条视频</span>
            </div>
            <p className="mt-1.5 font-mono text-xs text-(--stats-muted) tabular-nums">
              累计时长 {formatDuration(summary?.totalVideoSeconds || 0)}
            </p>
          </div>

          <div className="rounded-2xl border p-4.5">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 text-xs font-semibold text-(--stats-secondary)">
                <span className="flex size-7 items-center justify-center rounded-xl bg-sky-50 text-sky-600 ring-1 ring-sky-100">
                  <Activity className="size-4" />
                </span>
                图片 / 语音 / 文本产出
              </span>
            </div>
            <div className="mt-3 grid grid-cols-3 gap-2 pt-0.5">
              <div>
                <div className="font-mono text-xl font-bold text-(--stats-ink) tabular-nums">{summary?.totalImages || 0}</div>
                <div className="text-[11px] text-(--stats-muted)">生图(张)</div>
              </div>
              <div>
                <div className="font-mono text-xl font-bold text-(--stats-ink) tabular-nums">{summary?.totalAudioCalls || 0}</div>
                <div className="text-[11px] text-(--stats-muted)">语音(次)</div>
              </div>
              <div>
                <div className="font-mono text-xl font-bold text-(--stats-ink) tabular-nums">{summary?.totalTextCalls || 0}</div>
                <div className="text-[11px] text-(--stats-muted)">文字(次)</div>
              </div>
            </div>
          </div>

          <div className="rounded-2xl border p-4.5">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 text-xs font-semibold text-(--stats-secondary)">
                <span className="flex size-7 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 ring-1 ring-emerald-100">
                  <CheckCircle2 className="size-4" />
                </span>
                调用成功率监控
              </span>
            </div>
            <div className="mt-3 flex items-baseline gap-3">
              <span className="font-mono text-3xl font-bold text-(--stats-ink) tabular-nums">
                {summary?.totalSuccessCount || 0}
              </span>
              <span className="text-xs text-(--stats-muted)">成功</span>
              {(summary?.totalFailedCount || 0) > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-(--stats-red-tint) px-2 py-0.5 font-mono text-xs font-semibold text-(--stats-red) ring-1 ring-(--stats-red-line)">
                  <XCircle className="h-3 w-3" />
                  {summary?.totalFailedCount} 失败
                </span>
              )}
            </div>
            <p className="mt-1.5 text-[11px] text-(--stats-muted)">
              含媒体处理工具 {summary?.totalMediaCalls || 0} 次 · 失败任务不计入费用
            </p>
          </div>
        </section>

        {/* 5 Category Cards (Interactive Filter) */}
        <section>
          <div className="mb-2.5 flex items-center justify-between">
            <h2 className="inline-flex items-center gap-2 text-sm font-bold text-(--stats-ink)"><Coins className="size-4 text-(--stats-cyan)" aria-hidden="true" />业务消费分布</h2>
            {selectedCategory !== 'all' && (
              <button
                type="button"
                onClick={() => setSelectedCategory('all')}
                className="cursor-pointer text-xs font-semibold text-(--stats-cyan) hover:underline"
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
                  aria-pressed={isSelected}
                  onClick={() => setSelectedCategory(isSelected ? 'all' : cat.id)}
                  className={`stats-glass-card cursor-pointer rounded-xl border bg-(--stats-panel) p-3.5 text-left transition-all duration-150 focus:outline-none focus:ring-2 focus:ring-(--stats-cyan)/30 ${
                    isSelected
                      ? `border-(--stats-cyan) ring-2 ${meta.ringColor}/25 shadow-sm`
                      : 'border-(--stats-line) hover:border-(--stats-sky) hover:shadow-xs'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-semibold ${meta.accentBg} ${meta.accentText}`}>
                      <Icon className="h-3.5 w-3.5" />
                      {cat.label}
                    </span>
                    <span className="font-mono text-[11px] font-semibold text-(--stats-muted) tabular-nums">
                      {cat.sharePct.toFixed(1)}%
                    </span>
                  </div>
                  <div className="mt-2.5 font-mono text-xl font-bold text-(--stats-ink) tabular-nums">
                    {formatCny(cat.totalCostCny)}
                  </div>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-(--stats-raised)">
                    <div
                      className={`h-full rounded-full ${meta.barColor} transition-all duration-300`}
                      style={{ width: `${Math.min(100, Math.max(cat.totalCostCny > 0 ? 4 : 0, cat.sharePct))}%` }}
                    />
                  </div>
                  <div className="mt-2 flex items-center justify-between text-[11px] text-(--stats-secondary)">
                    <span className="truncate font-mono tabular-nums">{volumeText}</span>
                    {cat.failedCount > 0 && (
                      <span className="shrink-0 font-mono font-semibold text-(--stats-red)">
                        {cat.failedCount}失败
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        <section aria-labelledby="stats-provider-heading">
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
            <h2 id="stats-provider-heading" className="inline-flex items-center gap-2 text-sm font-bold text-(--stats-ink)">
              <Cloud className="size-4 text-(--stats-cyan)" aria-hidden="true" /> 平台消耗汇总
            </h2>
            {stats && <span className="text-xs text-(--stats-muted)">
              {selectedCategory !== 'all' && `${stats.categories.find(category => category.id === selectedCategory)?.label ?? '当前分类'} · `}
              预估合计 <strong className="ml-1 font-mono text-(--stats-ink) tabular-nums">{formatCny(providerTotal)}</strong>
            </span>}
          </div>
          {providers.length > 0 ? <ul className="stats-provider-grid">
            {providers.map(provider => {
              const share = providerTotal > 0 ? (provider.cost / providerTotal) * 100 : 0;
              return (
                <li key={provider.id} className="stats-glass-card stats-provider-card">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <UsageProviderIcon provider={provider.id} />
                    <div className="min-w-0">
                      <p className="break-words text-xs font-semibold text-(--stats-secondary)">{provider.label}</p>
                      <p className="mt-1 break-words font-mono text-lg font-bold leading-tight text-(--stats-ink) tabular-nums">{formatCny(provider.cost)}</p>
                    </div>
                  </div>
                  {providerTotal > 0 && (
                    <div className="mt-2 flex items-center gap-2">
                      <span className="stats-provider-track" aria-hidden="true"><span style={{ width: `${share}%` }} /></span>
                      <span aria-label={`费用占比 ${share.toFixed(1)}%`} className="font-mono text-[11px] text-(--stats-muted) tabular-nums">{share.toFixed(1)}%</span>
                    </div>
                  )}
                </li>
              );
            })}
          </ul> : (
            <p className="stats-glass-card rounded-xl border border-(--stats-line) px-3.5 py-4 text-xs text-(--stats-muted)">
              {loading ? '正在读取平台用量…' : error ? '平台用量暂不可用' : '所选范围暂无平台用量'}
            </p>
          )}
        </section>

        {/* Daily Spend Trend (shown for multi-day ranges from 2026-12-04 onwards) */}
        {range !== 'today' && (stats?.dailyTrend?.length || 0) >= 1 && (
          <section className="rounded-xl border border-(--stats-line) bg-(--stats-panel) p-4 shadow-xs">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="inline-flex items-center gap-2 text-sm font-bold text-(--stats-ink)"><BarChart3 className="size-4 text-(--stats-cyan)" aria-hidden="true" />每日消费趋势</h2>
              <span className="text-xs text-(--stats-muted)">统计自 2026-12-04 起 · 悬停柱条可查看视频与生图数量</span>
            </div>
            <div className="stats-chart flex h-44 items-end gap-3 overflow-x-auto pb-1 pt-2">
              {stats!.dailyTrend.map((day) => {
                const heightPct = Math.max(day.totalCostCny > 0 ? 10 : 3, (day.totalCostCny / maxDailyCost) * 100);
                const amountLabel = day.totalCostCny > 0 ? formatCny(day.totalCostCny) : '¥0';
                return (
                  <div key={day.date} className="group flex w-[68px] shrink-0 flex-col items-center gap-1.5">
                    <div className="flex h-32 w-full flex-col items-center justify-end gap-1 border-b border-(--stats-line-subtle)">
                      <span
                        className={`shrink-0 whitespace-nowrap font-mono text-[11px] leading-none tabular-nums ${
                          day.totalCostCny > 0 ? 'font-bold text-(--stats-ink)' : 'font-medium text-(--stats-muted)'
                        }`}
                      >
                        {amountLabel}
                      </span>
                      <div className="flex w-full flex-1 items-end justify-center rounded-sm" role="img" tabIndex={0}
                        aria-label={`${day.date}：${formatCny(day.totalCostCny)}（视频 ${day.videoCount} 条，生图 ${day.imageCount} 张）`}>
                        <div
                          title={`${day.date}：${formatCny(day.totalCostCny)}（视频 ${day.videoCount} 条，生图 ${day.imageCount} 张）`}
                          className="stats-chart-bar w-9 rounded-t-md transition-colors duration-150"
                          style={{ height: `${heightPct}%` }}
                        />
                      </div>
                    </div>
                    <span className="font-mono text-[11px] text-(--stats-muted) tabular-nums">
                      {day.date.slice(5)}
                    </span>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Model Breakdown Table */}
        <section className="rounded-xl border border-(--stats-line) bg-(--stats-panel) shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-(--stats-line-subtle) px-4 py-3">
            <div>
              <h2 className="text-sm font-bold text-(--stats-ink)">
                各模型产出与费用明细
                {selectedCategory !== 'all' && (
                  <span className="ml-2 rounded bg-(--stats-tint) px-2 py-0.5 text-xs font-semibold text-(--stats-cyan)">
                    {stats?.categories.find((c) => c.id === selectedCategory)?.label}
                  </span>
                )}
              </h2>
              <p className="text-xs text-(--stats-muted)">按预估消费金额降序排列，可点击上方分类卡片筛选</p>
            </div>
            <span className="font-mono text-xs text-(--stats-muted)">共 {filteredModels.length} 个模型</span>
          </div>

          {filteredModels.length === 0 ? (
            <div className="px-4 py-10 text-center text-sm text-(--stats-muted)">
              当前时间范围内暂无调用记录，使用任意创作/生图/配音模块后将实时出现在这里。
            </div>
          ) : (
            <div className="overflow-x-auto" role="region" aria-label="模型产出与费用明细" tabIndex={0}>
              <table className="w-full min-w-max border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-(--stats-line-subtle) bg-(--stats-inset) text-(--stats-secondary)">
                    <th className="sticky left-0 z-20 bg-[#f0f7ff] px-4 py-2.5 font-semibold shadow-[2px_0_6px_-2px_rgba(37,99,235,0.12)]">模型名称</th>
                    <th className="px-3 py-2.5 font-semibold">所属模块</th>
                    <th className="px-3 py-2.5 font-semibold">所属平台</th>
                    <th className="px-3 py-2.5 font-semibold">分类</th>
                    <th className="px-3 py-2.5 text-right font-semibold">成功产出</th>
                    <th className="px-3 py-2.5 text-right font-semibold">用量明细</th>
                    <th className="px-3 py-2.5 text-right font-semibold">失败次数</th>
                    <th className="px-4 py-2.5 text-right font-semibold">预估花费</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-(--stats-line-subtle)">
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
                      <tr key={`${row.category}-${row.provider}-${row.model}`} className="group transition-colors hover:bg-(--stats-tint)">
                        <td className="sticky left-0 z-10 bg-white px-4 py-2.5 shadow-[2px_0_6px_-2px_rgba(37,99,235,0.10)] transition-colors group-hover:bg-[#eff6ff]">
                          <div className="font-semibold text-(--stats-ink)">{row.modelLabel}</div>
                          <div className="font-mono text-[11px] text-(--stats-muted)">{row.model}</div>
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex flex-wrap gap-1">
                            {(row.moduleLabels && row.moduleLabels.length > 0 ? row.moduleLabels : ['其他模块']).map((modLabel) => (
                              <span
                                key={modLabel}
                                className="rounded bg-(--stats-tint) px-2 py-0.5 text-[11px] font-semibold text-(--stats-cyan)"
                              >
                                {modLabel}
                              </span>
                            ))}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-(--stats-secondary)">
                          <span className="inline-flex items-center gap-1.5"><UsageProviderIcon provider={row.provider} compact />{row.providerLabel}</span>
                        </td>
                        <td className="px-3 py-2.5">
                          <span className="rounded bg-(--stats-raised) px-2 py-0.5 text-[11px] font-medium text-(--stats-secondary)">
                            {row.categoryLabel}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-semibold text-(--stats-ink) tabular-nums">
                          {row.category === 'image' ? `${row.totalImages} 张` : `${row.successCount} ${row.category === 'video' ? '条' : '次'}`}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-(--stats-secondary) tabular-nums">{usageDetail}</td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                          {row.failedCount > 0 ? (
                            <span className="rounded bg-(--stats-red-tint) px-1.5 py-0.5 font-semibold text-(--stats-red)">{row.failedCount}</span>
                          ) : (
                            <span className="text-(--stats-muted)">0</span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono font-bold text-(--stats-ink) tabular-nums">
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
        <section className="rounded-xl border border-(--stats-line) bg-(--stats-panel) shadow-xs">
          <div className="flex items-center justify-between border-b border-(--stats-line-subtle) px-4 py-3">
            <div className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-(--stats-cyan)" />
              <h2 className="text-sm font-bold text-(--stats-ink)">
                {stats?.range.from && stats.range.from === stats.range.to
                  ? `当天全部实时动态（共 ${filteredEvents.length} 条）`
                  : `区间全部实时动态（共 ${filteredEvents.length} 条）`}
              </h2>
            </div>
          </div>
          {filteredEvents.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-(--stats-muted)">暂无近期流水</div>
          ) : (
            <div className="max-h-[420px] overflow-y-auto divide-y divide-(--stats-line-subtle)">
              {filteredEvents.map((ev) => (
                <div key={ev.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-xs hover:bg-(--stats-inset)">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className="font-mono text-[11px] text-(--stats-muted) tabular-nums">
                      {ev.createdDate.slice(5)} {formatTimeHm(ev.createdAt)}
                    </span>
                    <span
                      className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                        ev.status === 'succeeded' ? 'bg-(--stats-green-tint) text-(--stats-green)' : 'bg-(--stats-red-tint) text-(--stats-red)'
                      }`}
                    >
                      {ev.status === 'succeeded' ? '成功' : '失败'}
                    </span>
                    {ev.moduleLabel && (
                      <span className="inline-flex items-center rounded bg-(--stats-tint) px-1.5 py-0.5 text-[10px] font-semibold text-(--stats-cyan)">
                        {ev.moduleLabel}
                      </span>
                    )}
                    <span className="font-semibold text-(--stats-ink)">{ev.modelLabel}</span>
                    <span className="inline-flex items-center gap-1.5 text-(--stats-muted)"><UsageProviderIcon provider={ev.provider} compact />{ev.providerLabel}</span>
                    {ev.resolution && (
                      <span className="rounded bg-(--stats-raised) px-1.5 py-0.5 font-mono text-[10px] text-(--stats-secondary)">
                        {ev.resolution.toUpperCase()}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-3 font-mono tabular-nums">
                    <span className="text-(--stats-muted)">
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
                    <span className="w-16 text-right font-semibold text-(--stats-ink)">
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
        <section className="stats-kpis grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="rounded-xl border border-(--stats-red-line) bg-(--stats-panel) p-4 shadow-xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-(--stats-muted)">区间总报错次数</span>
              <ShieldAlert className="h-4 w-4 text-(--stats-red)" />
            </div>
            <div className="mt-2 font-mono text-3xl font-bold text-(--stats-red) tabular-nums">
              {errorStats?.summary.totalErrors || 0}
            </div>
            <p className="mt-1 text-[11px] text-(--stats-muted)">
              涉及 {errorStats?.summary.affectedModules || 0} 个工作模块
            </p>
          </div>
          <div className="rounded-xl border border-(--stats-line) bg-(--stats-panel) p-4 shadow-xs">
            <div className="text-xs font-semibold text-(--stats-muted)">最高频报错模块</div>
            <div className="mt-2 truncate text-lg font-bold text-(--stats-ink)">
              {errorStats?.summary.topModuleLabel || '无'}
            </div>
            <p className="mt-1 font-mono text-xs text-(--stats-muted) tabular-nums">
              共 {errorStats?.summary.topModuleCount || 0} 次异常
            </p>
          </div>
          <div className="rounded-xl border border-(--stats-line) bg-(--stats-panel) p-4 shadow-xs">
            <div className="text-xs font-semibold text-(--stats-muted)">头号共性问题</div>
            <div className="mt-2 truncate text-sm font-bold text-(--stats-ink)" title={errorStats?.summary.topSignature || '无'}>
              {errorStats?.summary.topSignature || '无'}
            </div>
            <p className="mt-1 font-mono text-xs text-(--stats-muted) tabular-nums">
              出现 {errorStats?.summary.topSignatureCount || 0} 次
            </p>
          </div>
        </section>

        {/* By Module Error Counts */}
        <section className="rounded-xl border border-(--stats-line) bg-(--stats-panel) p-4 shadow-xs">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-bold text-(--stats-ink)">各工作模块报错分布（点击筛选明细）</h2>
            {selectedErrorModule !== 'all' && (
              <button
                type="button"
                onClick={() => setSelectedErrorModule('all')}
                className="cursor-pointer text-xs font-semibold text-(--stats-cyan) hover:underline"
              >
                显示全部模块
              </button>
            )}
          </div>
          {(errorStats?.byModule?.length || 0) === 0 ? (
            <div className="py-6 text-center text-xs text-(--stats-muted)">当前时间范围内暂无模块报错记录，系统运行平稳。</div>
          ) : (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              {errorStats!.byModule.map((mod) => {
                const active = selectedErrorModule === mod.module;
                return (
                  <button
                    key={mod.module}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSelectedErrorModule(active ? 'all' : mod.module)}
                    className={`cursor-pointer rounded-lg border p-3 text-left transition-colors ${
                      active ? 'border-(--stats-red) bg-(--stats-red-tint) ring-1 ring-(--stats-red)/30' : 'border-(--stats-line) hover:border-(--stats-red)'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-(--stats-ink)">{mod.moduleLabel}</span>
                      <span className="font-mono font-bold text-(--stats-red) tabular-nums">{mod.count} 次</span>
                    </div>
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-(--stats-raised)">
                      <div className="h-full rounded-full bg-(--stats-red)" style={{ width: `${Math.max(6, mod.sharePct)}%` }} />
                    </div>
                    <div className="mt-1.5 flex items-center justify-between font-mono text-[10px] text-(--stats-muted)">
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
        <section className="rounded-xl border border-(--stats-line) bg-(--stats-panel) shadow-xs">
          <div className="border-b border-(--stats-line-subtle) px-4 py-3">
            <h2 className="text-sm font-bold text-(--stats-ink)">高频共性问题排行（Top 15）</h2>
            <p className="text-xs text-(--stats-muted)">自动归类相同根因，方便优先优化最高频的故障点</p>
          </div>
          {(errorStats?.topSignatures?.length || 0) === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-(--stats-muted)">暂无高频共性报错</div>
          ) : (
            <div className="divide-y divide-(--stats-line-subtle)">
              {errorStats!.topSignatures.map((sig, idx) => {
                const copyKey = `sig-${idx}`;
                const diagText = `【高频报错】${sig.signature}\n出现次数：${sig.count}\n涉及模块：${sig.modules.join('、')}\n涉及模型：${sig.models.join('、') || '无'}\n最新报错：${sig.latestMessage}\n诊断：${JSON.stringify(sig.diagnostic || {})}\n本组明细（最近${sig.occurrences?.length || 0}次，最多10次）：\n${JSON.stringify(sig.occurrences || [], null, 2)}`;
                return (
                  <div key={sig.signature} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3 text-xs hover:bg-(--stats-inset)">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex h-5 w-5 items-center justify-center rounded bg-(--stats-red-tint) font-mono text-[11px] font-bold text-(--stats-red)">
                          {idx + 1}
                        </span>
                        <span className="font-bold text-(--stats-ink)">{sig.signature}</span>
                        <span className="rounded-full bg-(--stats-red-tint) px-2 py-0.5 font-mono text-[11px] font-bold text-(--stats-red)">
                          {sig.count} 次
                        </span>
                        {sig.modules.map((m) => (
                          <span key={m} className="rounded bg-(--stats-raised) px-1.5 py-0.5 text-[10px] font-medium text-(--stats-secondary)">
                            {m}
                          </span>
                        ))}
                      </div>
                      <p className="truncate font-mono text-[11px] text-(--stats-muted)" title={sig.latestMessage}>
                        示例：{sig.latestMessage}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleCopyText(copyKey, diagText)}
                      className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-(--stats-line) bg-(--stats-panel) px-2.5 py-1 text-[11px] font-semibold text-(--stats-secondary) hover:border-(--stats-cyan) hover:text-(--stats-cyan)"
                    >
                      {copiedId === copyKey ? <Check className="h-3 w-3 text-(--stats-green)" /> : <Copy className="h-3 w-3" />}
                      {copiedId === copyKey ? '已复制' : '复制排查'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Recent Error Logs */}
        <section className="rounded-xl border border-(--stats-line) bg-(--stats-panel) shadow-xs">
          <div className="border-b border-(--stats-line-subtle) px-4 py-3">
            <h2 className="text-sm font-bold text-(--stats-ink)">最近错误记录明细（最新 50 条）</h2>
          </div>
          {((errorStats?.recentErrors || []).filter((e) => selectedErrorModule === 'all' || e.module === selectedErrorModule)).length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-(--stats-muted)">暂无错误明细</div>
          ) : (
            <div className="max-h-80 overflow-y-auto divide-y divide-(--stats-line-subtle)">
              {(errorStats?.recentErrors || [])
                .filter((e) => selectedErrorModule === 'all' || e.module === selectedErrorModule)
                .map((item) => {
                  const copyKey = `err-${item.id}`;
                  const diagText = `时间：${item.createdDate} ${formatTimeHm(item.createdAt)}\n模块：${item.moduleLabel}\n模型：${item.modelLabel || item.model || '无'}\n阶段：${item.stage || '无'}\nHTTP：${item.httpStatus || '无'}\n错误：${item.message}\n诊断：${JSON.stringify(item.diagnostic || {})}`;
                  return (
                    <div key={item.id} className="flex flex-wrap items-start justify-between gap-2 px-4 py-2.5 text-xs hover:bg-(--stats-inset)">
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-[11px] text-(--stats-muted)">
                            {item.createdDate.slice(5)} {formatTimeHm(item.createdAt)}
                          </span>
                          <span className="rounded bg-(--stats-red-tint) px-1.5 py-0.5 text-[10px] font-semibold text-(--stats-red)">
                            {item.moduleLabel}
                          </span>
                          {item.modelLabel && <span className="font-semibold text-(--stats-secondary)">{item.modelLabel}</span>}
                          {item.httpStatus > 0 && (
                            <span className="rounded bg-(--stats-raised) px-1.5 py-0.5 font-mono text-[10px] text-(--stats-secondary)">
                              HTTP {item.httpStatus}
                            </span>
                          )}
                          {item.stage && <span className="font-mono text-[10px] text-(--stats-muted)">stage: {item.stage}</span>}
                        </div>
                        <div className="break-all font-mono text-[11px] text-(--stats-secondary)">{item.message}</div>
                        {item.diagnostic?.hint && <div className="text-[11px] leading-5 text-(--stats-muted)">{item.diagnostic.hint}</div>}
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleCopyText(copyKey, diagText)}
                        className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded border border-(--stats-line) px-2 py-0.5 text-[10px] font-semibold text-(--stats-muted) hover:border-(--stats-cyan) hover:text-(--stats-cyan)"
                      >
                        {copiedId === copyKey ? <Check className="h-3 w-3 text-(--stats-green)" /> : <Copy className="h-3 w-3" />}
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
        <GlacierDialog titleId="usage-pricing-title" busy={pricingSaving} onDismiss={() => setPricingOpen(false)}>
          <div className="flex max-h-[min(89dvh,53rem)] min-h-0 flex-col">
            <div className="flex items-center justify-between border-b border-(--stats-line-subtle) px-5 py-3.5">
              <div>
                <h2 id="usage-pricing-title" className="inline-flex items-center gap-2 text-base font-bold text-(--stats-ink)"><SlidersHorizontal className="size-4 text-(--stats-cyan)" aria-hidden="true" />模型单价配置</h2>
                <p className="text-xs text-(--stats-muted)">修改后立即按新单价重新核算今日及历史统计金额</p>
              </div>
              <button
                type="button"
                onClick={() => setPricingOpen(false)}
                aria-label="关闭单价配置"
                disabled={pricingSaving}
                className="cursor-pointer rounded-lg p-1.5 text-(--stats-muted) hover:bg-(--stats-raised) hover:text-(--stats-secondary)"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 sm:px-5">
              {pricingMsg && (
                <div role="status" className="mb-3 rounded-lg border border-(--stats-line) bg-(--stats-tint) px-3 py-2 text-xs font-medium text-(--stats-cyan)">
                  {pricingMsg}
                </div>
              )}
              <div className="divide-y divide-(--stats-line-subtle)">
                {pricingItems.map((item) => (
                  <div key={item.key} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs">
                    <div>
                      <div className="font-semibold text-(--stats-ink)">
                        {item.label}
                        {item.isOverridden && (
                          <span className="ml-1.5 rounded bg-(--stats-amber-tint) px-1.5 py-0.5 text-[10px] font-semibold text-(--stats-amber)">
                            已自定义
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-(--stats-muted)">
                        {item.provider} · 官方默认 {item.defaultPrice} {item.unitLabel}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-(--stats-muted)">¥</span>
                      <input
                        type="number"
                        aria-label={`${item.label}单价（元）`}
                        step="0.001"
                        min="0"
                        value={pricingDraft[item.key] ?? ''}
                        onChange={(e) => setPricingDraft((prev) => ({ ...prev, [item.key]: e.target.value }))}
                        className="w-24 rounded-lg border border-(--stats-line) px-2.5 py-1 text-right font-mono text-xs text-(--stats-ink) focus:border-(--stats-cyan) focus:outline-none"
                      />
                      <span className="w-16 text-[11px] text-(--stats-muted)">{item.unitLabel}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-(--stats-line-subtle) bg-white/55 px-4 py-3 sm:px-5">
              <button
                type="button"
                onClick={() => void handleResetAllPricing()}
                disabled={pricingSaving}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-(--stats-line) px-3 py-1.5 text-xs font-semibold text-(--stats-secondary) hover:bg-(--stats-inset) disabled:opacity-50"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                恢复全部默认
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPricingOpen(false)}
                  disabled={pricingSaving}
                  className="cursor-pointer rounded-lg border border-(--stats-line) px-3 py-1.5 text-xs font-semibold text-(--stats-secondary) hover:bg-(--stats-inset)"
                >
                  关闭
                </button>
                <button
                  type="button"
                  onClick={() => void handleSavePricing()}
                  disabled={pricingSaving}
                  className="cursor-pointer rounded-lg bg-(--stats-cyan) px-4 py-1.5 text-xs font-semibold text-(--stats-on-accent) transition-colors hover:bg-(--stats-cyan-hover) disabled:opacity-50"
                >
                  {pricingSaving ? '保存中...' : '保存并重算'}
                </button>
              </div>
            </div>
          </div>
        </GlacierDialog>
      )}
    </div>
  );
}
