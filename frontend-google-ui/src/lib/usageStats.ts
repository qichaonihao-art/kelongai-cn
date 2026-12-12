export type UsageRange = 'today' | 'yesterday' | '7d' | 'month' | 'custom';

export type UsageCategoryId = 'video' | 'image' | 'audio' | 'text' | 'media';

export interface UsageCategorySummary {
  id: UsageCategoryId;
  label: string;
  unitLabel: string;
  successCount: number;
  failedCount: number;
  totalCostCny: number;
  totalDurationSeconds: number;
  totalChars: number;
  totalTokens: number;
  totalImages: number;
  sharePct: number;
}

export interface UsageModelBreakdown {
  category: UsageCategoryId;
  categoryLabel: string;
  provider: string;
  providerLabel: string;
  model: string;
  modelLabel: string;
  moduleLabels?: string[];
  successCount: number;
  failedCount: number;
  totalCostCny: number;
  totalDurationSeconds: number;
  totalImages: number;
  totalChars: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  resolutions: Record<string, number>;
}

export interface UsageDailyPoint {
  date: string;
  totalCostCny: number;
  videoCount: number;
  imageCount: number;
  audioCount: number;
  textCount: number;
  mediaCount: number;
}

export interface UsageRecentEvent {
  id: number;
  createdAt: number;
  createdDate: string;
  category: UsageCategoryId;
  categoryLabel: string;
  subType: string;
  module?: string;
  moduleLabel?: string;
  provider: string;
  providerLabel: string;
  model: string;
  modelLabel: string;
  status: 'succeeded' | 'failed';
  quantity: number;
  unit: string;
  durationSeconds: number;
  inputTokens: number;
  outputTokens: number;
  resolution: string;
  costCny: number;
}

export interface UsageStatsResponse {
  ok: boolean;
  range: { range: UsageRange; from: string; to: string };
  summary: {
    totalCostCny: number;
    totalSuccessCount: number;
    totalFailedCount: number;
    totalVideos: number;
    totalVideoSeconds: number;
    totalImages: number;
    totalAudioCalls: number;
    totalTextCalls: number;
    totalMediaCalls: number;
  };
  categories: UsageCategorySummary[];
  models: UsageModelBreakdown[];
  dailyTrend: UsageDailyPoint[];
  recentEvents: UsageRecentEvent[];
}

export interface PricingConfigItem {
  key: string;
  category: UsageCategoryId;
  provider: string;
  label: string;
  unitLabel: string;
  defaultPrice: number;
  currentPrice: number;
  isOverridden: boolean;
}

export async function fetchUsageStats(params: { range: UsageRange; from?: string; to?: string }): Promise<UsageStatsResponse> {
  const query = new URLSearchParams({ range: params.range });
  if (params.range === 'custom' && params.from && params.to) {
    query.set('from', params.from);
    query.set('to', params.to);
  }
  const response = await fetch(`/api/usage-stats?${query.toString()}`, { credentials: 'include' });
  const json = await response.json().catch(() => null);
  if (!response.ok || !json?.ok) {
    throw new Error(json?.error || `读取动态统计失败（HTTP ${response.status}）`);
  }
  return json as UsageStatsResponse;
}

export interface ErrorModuleBreakdown {
  module: string;
  moduleLabel: string;
  count: number;
  sharePct: number;
  latestAt: number;
}

export interface ErrorSignatureItem {
  signature: string;
  count: number;
  modules: string[];
  models: string[];
  httpStatus: number;
  latestMessage: string;
  occurrences?: { createdAt: number; module: string; stage: string; httpStatus: number; message: string; diagnostic?: Record<string, string | number> }[];
  diagnostic?: Record<string, string | number>;
  latestAt: number;
}

export interface ErrorRecentItem {
  id: number;
  createdAt: number;
  createdDate: string;
  module: string;
  moduleLabel: string;
  provider: string;
  providerLabel: string;
  model: string;
  modelLabel: string;
  stage: string;
  httpStatus: number;
  signature: string;
  message: string;
  diagnostic?: Record<string, string | number>;
}

export interface ErrorStatsResponse {
  ok: boolean;
  range: { range: UsageRange; from: string; to: string };
  summary: {
    totalErrors: number;
    affectedModules: number;
    topModuleLabel: string;
    topModuleCount: number;
    topSignature: string;
    topSignatureCount: number;
  };
  byModule: ErrorModuleBreakdown[];
  topSignatures: ErrorSignatureItem[];
  recentErrors: ErrorRecentItem[];
}

export async function fetchErrorStats(params: { range: UsageRange; from?: string; to?: string }): Promise<ErrorStatsResponse> {
  const query = new URLSearchParams({ range: params.range });
  if (params.range === 'custom' && params.from && params.to) {
    query.set('from', params.from);
    query.set('to', params.to);
  }
  const response = await fetch(`/api/usage-stats/errors?${query.toString()}`, { credentials: 'include' });
  const json = await response.json().catch(() => null);
  if (!response.ok || !json?.ok) {
    throw new Error(json?.error || `读取异常报错统计失败（HTTP ${response.status}）`);
  }
  return json as ErrorStatsResponse;
}

export async function fetchPricingConfig(): Promise<PricingConfigItem[]> {
  const response = await fetch('/api/usage-stats/pricing', { credentials: 'include' });
  const json = await response.json().catch(() => null);
  if (!response.ok || !json?.ok) {
    throw new Error(json?.error || `读取单价配置失败（HTTP ${response.status}）`);
  }
  return Array.isArray(json.items) ? json.items : [];
}

export async function savePricingOverrides(overrides: Record<string, number | null>): Promise<PricingConfigItem[]> {
  const response = await fetch('/api/usage-stats/pricing', {
    method: 'PUT',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ overrides }),
  });
  const json = await response.json().catch(() => null);
  if (!response.ok || !json?.ok) {
    throw new Error(json?.error || `保存单价配置失败（HTTP ${response.status}）`);
  }
  return Array.isArray(json.items) ? json.items : [];
}

export interface ProviderAccountBalance {
  provider: 'volcengine' | 'aliyun';
  label: string;
  status: 'ok' | 'unconfigured' | 'error';
  availableBalance?: number;
  cashBalance?: number;
  arrearsBalance?: number;
  creditLimit?: number;
  currency?: string;
  envHint?: string;
  error?: string;
}

export interface AccountBalancesResponse {
  ok: boolean;
  fetchedAt: string;
  fromCache?: boolean;
  accounts: ProviderAccountBalance[];
}

export async function fetchAccountBalances(forceRefresh = false): Promise<AccountBalancesResponse> {
  const url = forceRefresh ? '/api/usage-stats/balances?refresh=1' : '/api/usage-stats/balances';
  const response = await fetch(url, { credentials: 'include' });
  const json = await response.json().catch(() => null);
  if (!response.ok || !json?.ok) {
    throw new Error(json?.error || `读取账户余额失败（HTTP ${response.status}）`);
  }
  return json as AccountBalancesResponse;
}
