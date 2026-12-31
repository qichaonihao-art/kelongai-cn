const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000;
export const USAGE_STATS_MIN_DATE = '2026-12-04';

export function toBeijingDateString(timestampMs = Date.now()) {
  const d = new Date(Number(timestampMs) + SHANGHAI_OFFSET_MS);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function resolveDateRange(range = 'today', customFrom = '', customTo = '', nowMs = Date.now()) {
  const today = toBeijingDateString(nowMs);
  const shiftDate = (days) => toBeijingDateString(nowMs + days * 24 * 60 * 60 * 1000);
  if (range === 'yesterday') {
    const d = shiftDate(-1);
    return { range: 'yesterday', from: d, to: d };
  }
  if (range === '7d') {
    return { range: '7d', from: shiftDate(-6), to: today };
  }
  if (range === '30d') {
    return { range: '30d', from: shiftDate(-29), to: today };
  }
  if (range === 'month') {
    return { range: 'month', from: `${today.slice(0, 7)}-01`, to: today };
  }
  if (range === 'custom' && /^\d{4}-\d{2}-\d{2}$/.test(customFrom) && /^\d{4}-\d{2}-\d{2}$/.test(customTo)) {
    return customFrom <= customTo
      ? { range: 'custom', from: customFrom, to: customTo }
      : { range: 'custom', from: customTo, to: customFrom };
  }
  return { range: 'today', from: today, to: today };
}

export const USAGE_CATEGORIES = [
  { id: 'video', label: '视频制作', unitLabel: '条' },
  { id: 'image', label: '图片生成', unitLabel: '张' },
  { id: 'audio', label: '声音与语音', unitLabel: '次' },
  { id: 'text', label: '文字与反推', unitLabel: '次' },
  { id: 'media', label: '媒体处理工具', unitLabel: '次' },
];

export const ERROR_MODULE_LABELS = {
  drama: '剧情剪辑',
  creative_reverse: '创意反推（豆包/千问）',
  creative: '创意创作',
  video_generate: '创意创作（视频生成）',
  video_batch: '创意创作（全自动批量）',
  subtitle_align: '轻剪字幕对齐',
  subtitle_correction: '轻剪字幕纠错',
  copy_transfer: '文案转移',
  copywriting: '文案创作',
  creative_feeding: '创意文库',
  voice_transfer: '音色转移',
  voice_clone: '声音克隆',
  image_generate: '图片生成',
  video_enhance: '视频素材库（画质增强）',
  person_replace: '视频局部编辑',
  douyin_parse: '视频解析',
  topmodel: '创意创作',
  other: '其他模块',
};

export function getErrorModuleLabel(moduleId) {
  return ERROR_MODULE_LABELS[String(moduleId || '')] || String(moduleId || '其他模块');
}

export function resolveUsageModule(row) {
  let meta = {};
  if (row?.meta && typeof row.meta === 'object') meta = row.meta;
  else if (typeof row?.meta_json === 'string' && row.meta_json) {
    try { meta = JSON.parse(row.meta_json); } catch {}
  }
  const explicit = String(meta?.module || row?.module || '').trim();
  if (explicit) {
    return { module: explicit, moduleLabel: getErrorModuleLabel(explicit) };
  }
  const cat = String(row?.category || '').trim();
  const sub = String(row?.sub_type ?? row?.subType ?? '').trim();
  const model = String(row?.model || '').trim();

  if (cat === 'video') {
    if (sub === 'person_replace') return { module: 'person_replace', moduleLabel: '视频局部编辑' };
    if (sub === 'batch') return { module: 'video_batch', moduleLabel: '创意创作（全自动批量）' };
    return { module: 'video_generate', moduleLabel: '创意创作（视频生成）' };
  }
  if (cat === 'image') {
    return { module: 'image_generate', moduleLabel: '图片生成' };
  }
  if (cat === 'media') {
    if (sub === 'video_enhance') return { module: 'video_enhance', moduleLabel: '视频素材库（画质增强）' };
    if (sub === 'voice_separate') return { module: 'voice_transfer', moduleLabel: '音色/文案转移' };
    return { module: 'other', moduleLabel: '媒体处理' };
  }
  if (cat === 'audio') {
    if (sub === 'voice_clone') return { module: 'voice_clone', moduleLabel: '声音克隆' };
    if (sub === 'tts') {
      if (model === 'qwen-audio-4-tts' || model === 'qwen-audio-3.1-tts-flash') return { module: 'copy_transfer', moduleLabel: '文案转移' };
      if (model === 'qwen-audio-3.1-tts-plus') return { module: 'voice_transfer', moduleLabel: '音色转移 / 声音克隆' };
      return { module: 'voice_clone', moduleLabel: '声音克隆' };
    }
    if (sub === 'asr') {
      if (model === 'paraformer-v2') return { module: 'copy_transfer', moduleLabel: '文案转移' };
      return { module: 'douyin_parse', moduleLabel: '视频解析' };
    }
    return { module: 'voice_clone', moduleLabel: '声音克隆' };
  }
  if (cat === 'text') {
    if (sub === 'creative_feeding' || sub === 'creative_opening_collect') return { module: 'creative_feeding', moduleLabel: '创意文库' };
    if (sub === 'usage_insights') return { module: 'usage_insights', moduleLabel: '使用洞察' };
    if (sub === 'model_learning') return { module: 'model_learning', moduleLabel: '模型学习' };
    if (sub === 'subtitle_correction') return { module: sub, moduleLabel: getErrorModuleLabel(sub) };
    if (sub === 'copy_edit') return { module: 'copy_transfer', moduleLabel: '文案转移' };
    if (sub === 'qwen_copy') return { module: 'copywriting', moduleLabel: '文案创作' };
    if (sub === 'ark_text') return { module: 'creative', moduleLabel: '创意创作' };
    if (sub === 'multimodal') return { module: 'creative_reverse', moduleLabel: '创意创作' };
    return { module: 'creative', moduleLabel: '创意创作' };
  }
  return { module: 'other', moduleLabel: '其他模块' };
}

export function sanitizeErrorMessage(message) {
  return String(message || '未知错误')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer ***')
    .replace(/\bsk-[A-Za-z0-9_-]{8,}\b/gi, 'sk-***')
    .replace(/https?:\/\/[^\s]+/g, '[URL]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 280);
}

export function buildErrorDiagnostic(message, details = {}) {
  const out = {};
  for (const key of [
    'code', 'attempt', 'finishReason', 'outputChars', 'requestId', 'validationReason',
    'deployPolls', 'transientRetries', 'upstreamStatus', 'operationId', 'resourceHost',
    'effort', 'elapsedMs', 'stage', 'upstreamCode', 'abortedBy', 'fallbackCode', 'fallbackDetail', 'waitMs',
    'lineCount', 'inputChars',
  ]) {
    if (typeof details?.[key] === 'number' && Number.isFinite(details[key])) out[key] = details[key];
    else if (typeof details?.[key] === 'string') out[key] = sanitizeErrorMessage(details[key]).slice(0, 180);
  }
  const text = String(message || '');
  const request = /request[ _-]?id[:：]\s*([a-zA-Z0-9_-]+)/i.exec(text);
  if (!out.requestId && request) out.requestId = request[1].slice(0, 120);
  const url = /https?:\/\/[^\s]+/i.exec(text);
  if (url) { try { out.resourceHost = new URL(url[0]).hostname; } catch {} }
  if (/processing video/i.test(text) && /timeout|timed out/i.test(text)) out.hint = '上游报告视频处理超时；需核查地址可达性、文件大小及上游状态，具体原因未确认';
  else if (/(?:status code[:：]?\s*|HTTP\s*|[（(])404(?:[）)]|\b)/i.test(text)) out.hint = '资源读取返回404；地址是否失效或文件已清理尚待核查';
  return out;
}

export function normalizeErrorSignature(message, httpStatus = 0) {
  const clean = sanitizeErrorMessage(message);
  // Semantic causes win over the HTTP status used to transport the error.
  if (/未检测到有效人声|未检测到人声|音轨是否为静音/.test(clean)) return '音频无有效人声或静音';
  if (/模型未返回可核验|修改列表|模型返回了重复|替换无法准确定位/.test(clean)) return '模型修改列表格式或校验异常';
  if (/原素材已过期|纯人声已过期|音轨已过期|预览已过期/.test(clean)) return '临时素材过期或不存在';
  if (/音色.*(?:准备中|准备超时|DEPLOYING)/i.test(clean)) return '音色尚未准备就绪';
  if (/processing video/i.test(clean) && /timeout|timed out/i.test(clean)) return '上游读取或处理视频超时';
  if (/(?:status code[:：]?\s*|HTTP\s*|[（(])404(?:[）)]|\b)/i.test(clean) || Number(httpStatus) === 404) return '请求资源不存在 (404)';
  if (/首包.*超时|等待响应.*超时|timeout|timed out|504/i.test(clean) || Number(httpStatus) === 504) {
    return '上游响应超时 (Timeout / 504)';
  }
  if (/连接.*中断|econnreset|socket|fetch failed|terminated|网络中断/i.test(clean)) {
    return '上游网络/连接偶发中断';
  }
  if (/429|限流|rate limit|too many requests|quota/i.test(clean) || Number(httpStatus) === 429) {
    return '接口限流或并发超限 (429)';
  }
  if (/502|503|bad gateway|service unavailable/i.test(clean) || [502, 503].includes(Number(httpStatus))) {
    return `上游网关临时故障 (HTTP ${Number(httpStatus) || '502/503'})`;
  }
  if (/长太多|长度不适合|精简几个字/i.test(clean)) {
    return '文案转移配音时长超出原句时间窗';
  }
  if (/时间轴缺失|多人同时说话/i.test(clean)) {
    return '语音转写时间轴异常或重叠';
  }
  if (/未配置|缺少.*API_KEY|鉴权|401|403/i.test(clean) || [401, 403].includes(Number(httpStatus))) {
    return 'API Key 缺失或鉴权失败';
  }
  // Strip dynamic IDs/numbers/quotes to group recurring errors cleanly
  const normalized = clean
    .replace(/「[^」]{1,30}」/g, '「…」')
    .replace(/（请求编号：[^）]+）/g, '')
    .replace(/\b[a-f0-9]{12,}\b/gi, '<id>')
    .replace(/\d+(?:\.\d+)?秒/g, '<N>秒')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 64);
  return normalized || '未知异常';
}

export const DEFAULT_PRICING_CATALOG = [
  // 视频制作（元/秒）
  { key: 'video:doubao-seedance-2-0-mini-260615:480p', category: 'video', provider: '火山引擎', label: 'Seedance 2.0 Mini (480P)', unitLabel: '元/秒', defaultPrice: 0.1 },
  { key: 'video:doubao-seedance-2-0-mini-260615:720p', category: 'video', provider: '火山引擎', label: 'Seedance 2.0 Mini (720P)', unitLabel: '元/秒', defaultPrice: 0.2 },
  { key: 'video:doubao-seedance-2-0-fast-260128:480p', category: 'video', provider: '火山引擎', label: 'Seedance 2.0 Fast (480P)', unitLabel: '元/秒', defaultPrice: 0.278 },
  { key: 'video:doubao-seedance-2-0-fast-260128:720p', category: 'video', provider: '火山引擎', label: 'Seedance 2.0 Fast (720P)', unitLabel: '元/秒', defaultPrice: 0.598 },
  { key: 'video:doubao-seedance-2-0-260128:480p', category: 'video', provider: '火山引擎', label: 'Seedance 2.0 稳定版 (480P)', unitLabel: '元/秒', defaultPrice: 0.46 },
  { key: 'video:doubao-seedance-2-0-260128:720p', category: 'video', provider: '火山引擎', label: 'Seedance 2.0 稳定版 (720P)', unitLabel: '元/秒', defaultPrice: 1.0 },
  { key: 'video:doubao-seedance-2-5-260628:720p', category: 'video', provider: '火山引擎', label: 'Seedance 2.5 (720P)', unitLabel: '元/秒', defaultPrice: 1.5 },
  { key: 'video:doubao-seedance-2-6-flash-261215:480p', category: 'video', provider: '火山引擎', label: 'Seedance 2.6 Flash (480P·8折至2027-01-31)', unitLabel: '元/秒', defaultPrice: 0.29 },
  { key: 'video:doubao-seedance-2-6-flash-261215:720p', category: 'video', provider: '火山引擎', label: 'Seedance 2.6 Flash (720P·8折至2027-01-31)', unitLabel: '元/秒', defaultPrice: 0.62 },
  { key: 'video:youkou-minimax-h3:768p', category: 'video', provider: 'Youkou', label: 'MiniMax H3 (768P)', unitLabel: '元/秒', defaultPrice: 0.0252 },
  { key: 'video:youkou-minimax-h3:1080p', category: 'video', provider: 'Youkou', label: 'MiniMax H3 (1080P)', unitLabel: '元/秒', defaultPrice: 0.049 },
  { key: 'video:youkou-sd26-flash-xx:480p', category: 'video', provider: 'Youkou', label: 'SD 2.6 Flash XX (480P)', unitLabel: '元/秒', defaultPrice: 0.1 },
  { key: 'video:la-wan3.0-video:480p', category: 'video', provider: 'LA', label: '万相 3.0 LA (480P)', unitLabel: '元/秒', defaultPrice: 0.126 },
  { key: 'video:wan3.0-video:480p', category: 'video', provider: '阿里云千问', label: '万相 3.0 (480P)', unitLabel: '元/秒', defaultPrice: 0.3 },
  { key: 'video:wan3.0-video:720p', category: 'video', provider: '阿里云千问', label: '万相 3.0 (720P)', unitLabel: '元/秒', defaultPrice: 0.6 },
  { key: 'video:wan3.0-video:1080p', category: 'video', provider: '阿里云千问', label: '万相 3.0 (1080P)', unitLabel: '元/秒', defaultPrice: 1.2 },
  { key: 'video:apimart-wan3.0-video:480p', category: 'video', provider: 'APIMart', label: '万相3（第三方测试）(480P)', unitLabel: '元/秒', defaultPrice: 0.21 },
  { key: 'video:apimart-wan3.0-video:720p', category: 'video', provider: 'APIMart', label: '万相3（第三方测试）(720P)', unitLabel: '元/秒', defaultPrice: 0.42 },
  { key: 'video:apimart-wan3.0-video:1080p', category: 'video', provider: 'APIMart', label: '万相3（第三方测试）(1080P)', unitLabel: '元/秒', defaultPrice: 0.84 },
  { key: 'video:MiniMax-H3:768p', category: 'video', provider: 'MiniMax', label: 'MiniMax H3 (768P)', unitLabel: '元/秒', defaultPrice: 0.5 },

  // 图片生成（元/张，默认值对齐 ImageGenerationPage 的 APIMart 估算公式）
  { key: 'image:gpt-image:quick', category: 'image', provider: 'APIMart', label: 'GPT Image 极速版', unitLabel: '元/张', defaultPrice: 0.23 },
  { key: 'image:gpt-image:standard', category: 'image', provider: 'APIMart', label: 'GPT Image 标准版', unitLabel: '元/张', defaultPrice: 0.56 },
  { key: 'image:gpt-image:fine', category: 'image', provider: 'APIMart', label: 'GPT Image 精修版', unitLabel: '元/张', defaultPrice: 1.39 },
  { key: 'image:gpt-image:print', category: 'image', provider: 'APIMart', label: 'GPT Image 印刷级', unitLabel: '元/张', defaultPrice: 3.06 },
  { key: 'image:kling-v4-image:2K', category: 'image', provider: 'APIMart', label: 'Kling v4 生图 (2K)', unitLabel: '元/张', defaultPrice: 0.38 },
  { key: 'image:kling-v4-image:4K', category: 'image', provider: 'APIMart', label: 'Kling v4 生图 (4K)', unitLabel: '元/张', defaultPrice: 0.57 },
  { key: 'image:kling-v4-image:8K', category: 'image', provider: 'APIMart', label: 'Kling v4 生图 (8K)', unitLabel: '元/张', defaultPrice: 0.95 },
  { key: 'image:doubao-seedream-5-5:1K', category: 'image', provider: '火山引擎', label: '豆包 Seedream 5.5 (1K)', unitLabel: '元/张', defaultPrice: 0.15 },
  { key: 'image:doubao-seedream-5-5:1.5K', category: 'image', provider: '火山引擎', label: '豆包 Seedream 5.5 (1.5K)', unitLabel: '元/张', defaultPrice: 0.20 },
  { key: 'image:doubao-seedream-5-5:2K', category: 'image', provider: '火山引擎', label: '豆包 Seedream 5.5 (2K)', unitLabel: '元/张', defaultPrice: 0.25 },

  // 声音与语音（TTS 元/万字符 或 元/百万tok，ASR 元/小时）
  { key: 'audio:qwen-audio-4-tts:per_10k_chars', category: 'audio', provider: '阿里云千问', label: '千问语音 4 文案转移配音', unitLabel: '元/万字符', defaultPrice: 1.4 },
  { key: 'audio:qwen-audio-3.1-tts-plus:per_10k_chars', category: 'audio', provider: '阿里云千问', label: '千问语音 3.1 Plus 配音', unitLabel: '元/万字', defaultPrice: 1.4 },
  { key: 'audio:qwen-audio-3.1-tts-flash:input_1m', category: 'audio', provider: '阿里云千问', label: '千问语音 3.1 Flash 输入', unitLabel: '元/百万tok', defaultPrice: 1.5 },
  { key: 'audio:qwen-audio-3.1-tts-flash:output_1m', category: 'audio', provider: '阿里云千问', label: '千问语音 3.1 Flash 输出', unitLabel: '元/百万tok', defaultPrice: 12.0 },
  { key: 'audio:seed-icl-2.0:per_10k_chars', category: 'audio', provider: '火山引擎', label: '豆包声音复刻 2.0 配音', unitLabel: '元/万字', defaultPrice: 3.0 },
  { key: 'audio:glm-tts:per_10k_chars', category: 'audio', provider: '智谱', label: 'GLM TTS 配音', unitLabel: '元/万字', defaultPrice: 1.0 },
  { key: 'audio:CosyVoice2-0.5B:per_10k_chars', category: 'audio', provider: '硅基流动', label: 'CosyVoice2 配音', unitLabel: '元/万字', defaultPrice: 0.5 },
  { key: 'audio:volc.seedasr.auc:per_hour', category: 'audio', provider: '火山引擎', label: '豆包录音识别 2.0 (ASR)', unitLabel: '元/小时', defaultPrice: 0.8 },
  { key: 'audio:paraformer-v2:per_hour', category: 'audio', provider: '阿里云千问', label: 'Paraformer v2 (ASR)', unitLabel: '元/小时', defaultPrice: 0.288 },
  { key: 'audio:qwen3-asr-flash:per_hour', category: 'audio', provider: '阿里云千问', label: 'Qwen3 ASR Flash', unitLabel: '元/小时', defaultPrice: 0.792 },
  { key: 'audio:SenseVoiceSmall:per_hour', category: 'audio', provider: '硅基流动', label: 'SenseVoiceSmall (ASR)', unitLabel: '元/小时', defaultPrice: 0.3 },

  // 文字与多模态理解（元/百万 tokens）
  { key: 'text:doubao-seed-2-1-pro-260628:input_1m', category: 'text', provider: '火山引擎', label: '豆包 Seed 2.1 Pro 输入', unitLabel: '元/百万tok', defaultPrice: 6.0 },
  { key: 'text:doubao-seed-2-1-pro-260628:cache_read_1m', category: 'text', provider: '火山引擎', label: '豆包 Seed 2.1 Pro 缓存命中', unitLabel: '元/百万tok', defaultPrice: 1.2 },
  { key: 'text:doubao-seed-2-1-pro-260628:output_1m', category: 'text', provider: '火山引擎', label: '豆包 Seed 2.1 Pro 输出', unitLabel: '元/百万tok', defaultPrice: 30.0 },
  { key: 'text:doubao-seed-2-1-lite-260915:input_1m', category: 'text', provider: '火山引擎', label: '豆包 Seed 2.1 Lite 输入', unitLabel: '元/百万tok', defaultPrice: 0.8 },
  { key: 'text:doubao-seed-2-1-lite-260915:cache_read_1m', category: 'text', provider: '火山引擎', label: '豆包 Seed 2.1 Lite 缓存命中', unitLabel: '元/百万tok', defaultPrice: 0.16 },
  { key: 'text:doubao-seed-2-1-lite-260915:output_1m', category: 'text', provider: '火山引擎', label: '豆包 Seed 2.1 Lite 输出', unitLabel: '元/百万tok', defaultPrice: 2.7 },
  { key: 'text:qwen3.8-max:input_1m', category: 'text', provider: '阿里云千问', label: '千问 Qwen3.8-Max 输入', unitLabel: '元/百万tok', defaultPrice: 12.0 },
  { key: 'text:qwen3.8-max:cache_read_1m', category: 'text', provider: '阿里云千问', label: '千问 Qwen3.8-Max 缓存读取', unitLabel: '元/百万tok', defaultPrice: 1.0 },
  { key: 'text:qwen3.8-max:output_1m', category: 'text', provider: '阿里云千问', label: '千问 Qwen3.8-Max 输出', unitLabel: '元/百万tok', defaultPrice: 36.0 },
  { key: 'text:deepseek-v4-pro:input_1m', category: 'text', provider: 'DeepSeek', label: 'DeepSeek V4 Pro 输入', unitLabel: '元/百万tok', defaultPrice: 2.0 },
  { key: 'text:deepseek-v4-pro:output_1m', category: 'text', provider: 'DeepSeek', label: 'DeepSeek V4 Pro 输出', unitLabel: '元/百万tok', defaultPrice: 8.0 },
  { key: 'text:deepseek-flash:input_1m', category: 'text', provider: 'DeepSeek', label: 'DeepSeek Flash 输入', unitLabel: '元/百万tok', defaultPrice: 0.5 },
  { key: 'text:deepseek-flash:output_1m', category: 'text', provider: 'DeepSeek', label: 'DeepSeek Flash 输出', unitLabel: '元/百万tok', defaultPrice: 2.0 },

  // 媒体处理工具（元/分钟）
  { key: 'media:mediakit-separate-voice:per_minute', category: 'media', provider: '火山引擎', label: 'AI MediaKit 人声分离', unitLabel: '元/分钟', defaultPrice: 0.06 },
  { key: 'media:mediakit-enhance-video:per_minute', category: 'media', provider: '火山引擎', label: 'AI MediaKit 480P→1080P 增强', unitLabel: '元/分钟', defaultPrice: 0.15 },
];

const DEFAULT_PRICE_MAP = new Map(DEFAULT_PRICING_CATALOG.map((item) => [item.key, item.defaultPrice]));

export function estimateTokensFromText(text) {
  const s = String(text || '');
  if (!s) return 0;
  // Rough mixed Chinese/English estimate (~1.5 chars per token for Chinese-dominant copy)
  return Math.max(1, Math.ceil(s.length / 1.5));
}

export function getModelDisplayName(model) {
  const m = String(model || '').trim();
  const map = {
    'doubao-seedance-2-0-mini-260615': 'Seedance 2.0 Mini',
    'doubao-seedance-2-0-fast-260128': 'Seedance 2.0 Fast',
    'doubao-seedance-2-0-260128': 'Seedance 2.0 稳定版',
    'doubao-seedance-2-5-260628': 'Seedance 2.5',
    'doubao-seedance-2-6-flash-261215': 'Seedance 2.6 Flash',
    'youkou-minimax-h3': 'MiniMax H3 视频生成',
    'youkou-sd26-flash-xx': 'SD 2.6 Flash 按秒 XX',
    'la-wan3.0-video': '万相 3.0 LA',
    'wan3.0-video': '万相 3.0 (Wan3.0)',
    'apimart-wan3.0-video': '万相3（第三方测试）',
    'MiniMax-H3': 'MiniMax H3',
    'doubao-seed-2-1-pro-260628': '豆包 Seed 2.1 Pro',
    'doubao-seed-2-1-lite-260915': '豆包 Seed 2.1 Lite',
    'qwen3.8-max': '千问 Qwen3.8-Max',
    'deepseek-v4-pro': 'DeepSeek V4 Pro',
    'deepseek-flash': 'DeepSeek Flash',
    'qwen-audio-4-tts': '千问语音 4',
    'qwen-audio-3.1-tts-plus': '千问语音 3.1 Plus',
    'qwen-audio-3.1-tts-flash': '千问语音 3.1 Flash',
    'voice-enrollment': '阿里云声音克隆',
    'seed-icl-2.0': '豆包声音复刻 2.0',
    'seed-icl-1.0': '豆包声音复刻 1.0',
    'glm-tts': '智谱 GLM TTS',
    'glm-tts-clone': '智谱声音克隆',
    'FunAudioLLM/CosyVoice2-0.5B': '硅基流动 CosyVoice2',
    'volc.seedasr.auc': '豆包录音识别 2.0',
    'paraformer-v2': '阿里云 Paraformer v2',
    'qwen3-asr-flash': '千问 ASR Flash',
    'FunAudioLLM/SenseVoiceSmall': '硅基流动 SenseVoiceSmall',
    'mediakit-separate-voice': 'AI MediaKit 人声分离',
    'mediakit-enhance-video': 'AI MediaKit 画质增强',
    'kling-v4-image': 'Kling v4 生图',
    'gemini-nano-banana-3': 'Nano Banana 3',
    'doubao-seedream-5-5-261028': '豆包 Seedream 5.5',
    'gpt-image-2.6-sunburst': 'GPT Image 2.6',
    'gpt-image-2': 'GPT Image 2',
  };
  return map[m] || m || '未知模型';
}

export function getProviderDisplayName(provider) {
  const p = String(provider || '').trim().toLowerCase();
  const map = {
    volcengine: '火山引擎',
    aliyun: '阿里云千问',
    deepseek: 'DeepSeek',
    minimax: 'MiniMax',
    apimart: 'APIMart',
    zhipu: '智谱',
    siliconflow: '硅基流动',
  };
  return map[p] || provider || '其他';
}

function resolveGptImageMode(meta, resolution) {
  const validModes = new Set(['quick', 'standard', 'fine', 'print']);
  const qualityToMode = {
    low: 'quick',
    medium: 'quick',
    high: 'standard',
    xhigh: 'fine',
    max: 'print',
  };
  const resolutionToMode = {
    '1k': 'quick',
    '2k': 'standard',
    '4k': 'fine',
  };

  const rawMode = String(meta?.generationMode || '').trim().toLowerCase();
  if (validModes.has(rawMode)) return rawMode;
  if (qualityToMode[rawMode]) return qualityToMode[rawMode];

  const rawQuality = String(meta?.quality || '').trim().toLowerCase();
  if (qualityToMode[rawQuality]) return qualityToMode[rawQuality];

  const rawRes = String(resolution || '').trim().toLowerCase();
  if (validModes.has(rawRes)) return rawRes;
  if (resolutionToMode[rawRes]) return resolutionToMode[rawRes];

  return 'standard';
}

export function computeRecordCostCny(record, priceLookup) {
  if (record.status === 'failed') return 0;
  const priceOf = (key, fallback = 0) => {
    const v = priceLookup(key);
    return Number.isFinite(v) && v >= 0 ? v : fallback;
  };
  const cat = record.category;
  const model = String(record.model || '').trim();
  const res = String(record.resolution || '').trim().toLowerCase();
  const dur = Math.max(0, Number(record.duration_seconds ?? record.durationSeconds ?? 0) || 0);
  const qty = Math.max(0, Number(record.quantity ?? 0) || 0);
  const inTok = Math.max(0, Number(record.input_tokens ?? record.inputTokens ?? 0) || 0);
  const outTok = Math.max(0, Number(record.output_tokens ?? record.outputTokens ?? 0) || 0);
  let meta = {};
  if (record.meta && typeof record.meta === 'object') meta = record.meta;
  else if (typeof record.meta_json === 'string' && record.meta_json) {
    try { meta = JSON.parse(record.meta_json); } catch {}
  }

  if (cat === 'video') {
    const rate = priceOf(`video:${model}:${res}`, 0);
    const seconds = dur > 0 ? dur : qty;
    const multiplier = record.sub_type === 'person_replace' && model === 'wan3.0-video' ? 2 : 1;
    return Math.round(rate * seconds * multiplier * 10000) / 10000;
  }

  if (cat === 'image') {
    if (model === 'gemini-nano-banana-3' && Number.isFinite(meta.nanoCostCny)) return meta.nanoCostCny;
    const count = Math.max(1, qty || 1);
    const refCount = Math.max(0, Number(meta.refImageCount || 0) || 0);
    if (model.includes('seedream')) {
      const sRes = String(record.resolution || '2K').toUpperCase();
      const base = priceOf(`image:doubao-seedream-5-5:${sRes}`, priceOf('image:doubao-seedream-5-5:2K', 0.25));
      return Math.round(base * count * 10000) / 10000;
    }
    if (model.includes('kling')) {
      const kRes = String(record.resolution || meta.klingResolution || '2K').toUpperCase();
      const base = priceOf(`image:kling-v4-image:${kRes}`, priceOf('image:kling-v4-image:2K', 0.38));
      const refSurcharge = refCount * 0.0286 * 0.1 * 6.67;
      return Math.round((base + refSurcharge) * count * 10000) / 10000;
    }
    const mode = resolveGptImageMode(meta, record.resolution);
    const base = priceOf(`image:gpt-image:${mode}`, priceOf('image:gpt-image:standard', 0.56));
    const refSurcharge = refCount * 0.0768 * 0.1 * 6.67;
    return Math.round((base + refSurcharge) * count * 10000) / 10000;
  }

  if (cat === 'audio') {
    if (record.sub_type === 'asr' || record.unit === 'second') {
      const hours = (dur > 0 ? dur : qty) / 3600;
      const perHour = priceOf(`audio:${model}:per_hour`, 0);
      return Math.round(hours * perHour * 10000) / 10000;
    }
    if (record.sub_type === 'tts' || record.unit === 'char') {
      if (model === 'qwen-audio-3.1-tts-flash') {
        const inRate = priceOf('audio:qwen-audio-3.1-tts-flash:input_1m', 1.5);
        const outRate = priceOf('audio:qwen-audio-3.1-tts-flash:output_1m', 12.0);
        if (inTok > 0 || outTok > 0) {
          return Math.round(((inTok / 1_000_000) * inRate + (outTok / 1_000_000) * outRate) * 10000) / 10000;
        }
        return 0;
      }
      const normalizedModel = model.includes('CosyVoice2') ? 'CosyVoice2-0.5B' : model.startsWith('seed-icl') ? 'seed-icl-2.0' : model;
      const per10k = priceOf(`audio:${normalizedModel}:per_10k_chars`, 0);
      return Math.round((qty / 10000) * per10k * 10000) / 10000;
    }
    return 0;
  }

  if (cat === 'text') {
    const inRate = priceOf(`text:${model}:input_1m`, 0);
    const cacheRate = priceOf(`text:${model}:cache_read_1m`, inRate);
    const outRate = priceOf(`text:${model}:output_1m`, 0);
    const cachedTok = Math.min(inTok, Math.max(0, Number(meta.cachedTokens || 0) || 0));
    const uncachedInTok = Math.max(0, inTok - cachedTok);
    return Math.round((((uncachedInTok / 1_000_000) * inRate) + ((cachedTok / 1_000_000) * cacheRate) + ((outTok / 1_000_000) * outRate)) * 10000) / 10000;
  }

  if (cat === 'media') {
    const minutes = (dur > 0 ? dur : qty) / 60;
    const perMin = priceOf(`media:${model}:per_minute`, 0);
    return Math.round(minutes * perMin * 10000) / 10000;
  }

  return 0;
}

export function createUsageStatsService({ getDb, minDate = USAGE_STATS_MIN_DATE }) {
  let initialized = false;
  let pricingVersion = 0;
  const dailyRollupCache = new Map();
  const MAX_DAILY_ROLLUP_CACHE = 400;
  const effectiveMinDate = typeof minDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(minDate) ? minDate : '';

  function invalidateDailyCache(dateStr = '') {
    if (dateStr) {
      dailyRollupCache.delete(dateStr);
      return;
    }
    dailyRollupCache.clear();
  }

  function ensureSchema() {
    if (initialized) return;
    const db = getDb();
    db.exec(`
      CREATE TABLE IF NOT EXISTS ai_usage_ledger (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        event_key TEXT UNIQUE,
        created_at INTEGER NOT NULL,
        created_date TEXT NOT NULL,
        category TEXT NOT NULL,
        sub_type TEXT NOT NULL DEFAULT '',
        provider TEXT NOT NULL DEFAULT '',
        model TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'succeeded',
        quantity REAL NOT NULL DEFAULT 0,
        unit TEXT NOT NULL DEFAULT 'count',
        input_tokens INTEGER NOT NULL DEFAULT 0,
        output_tokens INTEGER NOT NULL DEFAULT 0,
        duration_seconds REAL NOT NULL DEFAULT 0,
        resolution TEXT NOT NULL DEFAULT '',
        cost_cny REAL NOT NULL DEFAULT 0,
        meta_json TEXT NOT NULL DEFAULT '{}'
      );
      CREATE INDEX IF NOT EXISTS idx_ai_usage_ledger_date ON ai_usage_ledger(created_date);
      CREATE INDEX IF NOT EXISTS idx_ai_usage_ledger_date_ts ON ai_usage_ledger(created_date, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_ai_usage_ledger_cat ON ai_usage_ledger(created_date, category);
      CREATE INDEX IF NOT EXISTS idx_ai_usage_ledger_model ON ai_usage_ledger(created_date, model);
      CREATE TABLE IF NOT EXISTS ai_usage_pricing_overrides (
        price_key TEXT PRIMARY KEY,
        unit_price REAL NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS ai_error_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        created_at INTEGER NOT NULL,
        created_date TEXT NOT NULL,
        module TEXT NOT NULL DEFAULT 'other',
        provider TEXT NOT NULL DEFAULT '',
        model TEXT NOT NULL DEFAULT '',
        stage TEXT NOT NULL DEFAULT '',
        http_status INTEGER NOT NULL DEFAULT 0,
        error_signature TEXT NOT NULL DEFAULT '',
        error_message TEXT NOT NULL DEFAULT ''
      );
      CREATE INDEX IF NOT EXISTS idx_ai_error_logs_date ON ai_error_logs(created_date);
      CREATE INDEX IF NOT EXISTS idx_ai_error_logs_date_ts ON ai_error_logs(created_date, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_ai_error_logs_module ON ai_error_logs(created_date, module);
      CREATE INDEX IF NOT EXISTS idx_ai_error_logs_sig ON ai_error_logs(created_date, error_signature);
    `);
    const errorColumns = db.prepare('PRAGMA table_info(ai_error_logs)').all();
    if (!errorColumns.some(c => c.name === 'diagnostic_json')) db.exec("ALTER TABLE ai_error_logs ADD COLUMN diagnostic_json TEXT NOT NULL DEFAULT '{}'");
    initialized = true;
    backfillMissedApimartBatchUsage();
  }

  function backfillMissedApimartBatchUsage() {
    try {
      const db = getDb();
      const tableCheck = db.prepare(`
        SELECT COUNT(*) as cnt FROM sqlite_master
        WHERE type = 'table' AND name IN ('painting_batch_tasks', 'painting_batch_runs')
      `).get();
      if (Number(tableCheck?.cnt) < 2) return 0;
      const rows = db.prepare(`
        SELECT t.seedance_task_id, t.status, t.duration, t.updated_at, r.model, r.resolution
        FROM painting_batch_tasks t
        JOIN painting_batch_runs r ON r.batch_run_id = t.batch_run_id
        WHERE r.model = 'apimart-wan3.0-video'
          AND t.seedance_task_id <> ''
          AND t.status IN ('completed', 'video_succeeded', 'saving_to_library', 'failed')
      `).all();
      let inserted = 0;
      for (const row of rows) {
        const isOk = row.status !== 'failed';
        const rawTs = Number(row.updated_at) || 0;
        const createdAt = rawTs > 0 ? (rawTs < 1e12 ? rawTs * 1000 : rawTs) : Date.now();
        recordUsage({
          eventKey: `${isOk ? 'video' : 'video_fail'}:${row.seedance_task_id}`,
          createdAt,
          category: 'video',
          subType: 'batch',
          provider: 'apimart',
          model: 'apimart-wan3.0-video',
          status: isOk ? 'succeeded' : 'failed',
          durationSeconds: Number(row.duration) || 8,
          resolution: String(row.resolution || '480p').toLowerCase(),
          unit: 'second',
          meta: { backfilled: true },
        });
        inserted += 1;
      }
      return inserted;
    } catch (error) {
      console.warn('[usage-stats] backfillMissedApimartBatchUsage skipped:', error?.message || error);
      return 0;
    }
  }

  function loadOverridesMap() {
    ensureSchema();
    const rows = getDb().prepare('SELECT price_key, unit_price FROM ai_usage_pricing_overrides').all();
    const map = new Map();
    for (const row of rows) {
      const val = Number(row.unit_price);
      if (Number.isFinite(val) && val >= 0) map.set(String(row.price_key), val);
    }
    return map;
  }

  function getEffectivePriceLookup() {
    const overrides = loadOverridesMap();
    return (key) => (overrides.has(key) ? overrides.get(key) : DEFAULT_PRICE_MAP.get(key));
  }

  function recordUsage(entry) {
    try {
      ensureSchema();
      const now = Number(entry?.createdAt) || Date.now();
      const createdDate = toBeijingDateString(now);
      const status = entry?.status === 'failed' ? 'failed' : 'succeeded';
      const normalized = {
        event_key: entry?.eventKey ? String(entry.eventKey).slice(0, 180) : null,
        created_at: now,
        created_date: createdDate,
        category: String(entry?.category || 'text'),
        sub_type: String(entry?.subType || ''),
        provider: String(entry?.provider || ''),
        model: String(entry?.model || ''),
        status,
        quantity: Math.max(0, Number(entry?.quantity) || 0),
        unit: String(entry?.unit || 'count'),
        input_tokens: Math.max(0, Math.round(Number(entry?.inputTokens) || 0)),
        output_tokens: Math.max(0, Math.round(Number(entry?.outputTokens) || 0)),
        duration_seconds: Math.max(0, Number(entry?.durationSeconds) || 0),
        resolution: String(entry?.resolution || ''),
        meta: entry?.meta && typeof entry.meta === 'object' ? entry.meta : {},
      };
      const lookup = getEffectivePriceLookup();
      const costCny = computeRecordCostCny(normalized, lookup);
      const stmt = getDb().prepare(`
        INSERT OR IGNORE INTO ai_usage_ledger (
          event_key, created_at, created_date, category, sub_type, provider, model,
          status, quantity, unit, input_tokens, output_tokens, duration_seconds,
          resolution, cost_cny, meta_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const receipt = stmt.run(
        normalized.event_key,
        normalized.created_at,
        normalized.created_date,
        normalized.category,
        normalized.sub_type,
        normalized.provider,
        normalized.model,
        normalized.status,
        normalized.quantity,
        normalized.unit,
        normalized.input_tokens,
        normalized.output_tokens,
        normalized.duration_seconds,
        normalized.resolution,
        costCny,
        JSON.stringify(normalized.meta),
      );
      invalidateDailyCache(createdDate);
      if (normalized.meta.dramaProjectId) {
        const {category,model,resolution,unit} = normalized;
        const keys = {
          text: ['text:' + model + ':input_1m', 'text:' + model + ':output_1m'],
          video: ['video:' + model + ':' + resolution.toLowerCase()],
          media: ['media:' + model + ':per_minute'],
          audio: unit === 'second'
            ? ['audio:' + model + ':per_hour']
            : model === 'qwen-audio-3.1-tts-flash'
              ? ['audio:' + model + ':input_1m', 'audio:' + model + ':output_1m']
              : ['audio:' + model + ':per_10k_chars'],
        };
        const imageOk = category !== 'image' || model !== 'gemini-nano-banana-3' || Number.isFinite(normalized.meta.nanoCostCny);
        const priced = imageOk && (keys[category] || []).every(key => Number.isFinite(lookup(key)))
          && !normalized.meta.missingUsage;
        return { costCny: priced ? costCny : null, duplicate: Number(receipt.changes) === 0 };
      }
    } catch (error) {
      console.warn('[usage-stats] recordUsage failed (non-blocking):', error?.message || error);
    }
  }

  function getPricingConfig() {
    const overrides = loadOverridesMap();
    return DEFAULT_PRICING_CATALOG.map((item) => ({
      ...item,
      currentPrice: overrides.has(item.key) ? overrides.get(item.key) : item.defaultPrice,
      isOverridden: overrides.has(item.key),
    }));
  }

  function savePricingOverrides(updates = {}) {
    ensureSchema();
    const db = getDb();
    const now = Date.now();
    const upsert = db.prepare(`
      INSERT INTO ai_usage_pricing_overrides (price_key, unit_price, updated_at)
      VALUES (?, ?, ?)
      ON CONFLICT(price_key) DO UPDATE SET unit_price = excluded.unit_price, updated_at = excluded.updated_at
    `);
    const remove = db.prepare('DELETE FROM ai_usage_pricing_overrides WHERE price_key = ?');
    for (const [key, value] of Object.entries(updates || {})) {
      if (!DEFAULT_PRICE_MAP.has(key)) continue;
      if (value === null || value === '' || value === undefined) {
        remove.run(key);
        continue;
      }
      const num = Number(value);
      if (!Number.isFinite(num) || num < 0 || num > 10000) continue;
      if (Math.abs(num - DEFAULT_PRICE_MAP.get(key)) < 1e-6) {
        remove.run(key);
      } else {
        upsert.run(key, Math.round(num * 10000) / 10000, now);
      }
    }
    pricingVersion += 1;
    invalidateDailyCache();
    return getPricingConfig();
  }

  function clampRangeToMinDate(resolved) {
    if (!effectiveMinDate) return { resolved, beforeMinDate: false };
    if (resolved.to < effectiveMinDate) {
      return { resolved, beforeMinDate: true };
    }
    return {
      resolved: {
        ...resolved,
        from: resolved.from < effectiveMinDate ? effectiveMinDate : resolved.from,
      },
      beforeMinDate: false,
    };
  }

  function parseMetaJson(raw) {
    if (typeof raw !== 'string' || !raw || raw === '{}') return {};
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }

  function computeSingleDayRollup(dateStr, priceLookup) {
    const rows = getDb().prepare(`
      SELECT category, sub_type, provider, model, status, quantity, unit,
             input_tokens, output_tokens, duration_seconds, resolution, meta_json
      FROM ai_usage_ledger
      WHERE created_date = ?
    `).all(dateStr);

    const categoryMap = new Map(USAGE_CATEGORIES.map((c) => [c.id, {
      id: c.id,
      successCount: 0,
      failedCount: 0,
      totalCostCny: 0,
      totalDurationSeconds: 0,
      totalChars: 0,
      totalTokens: 0,
      totalImages: 0,
    }]));
    const modelMap = new Map();
    const dailyPoint = { date: dateStr, totalCostCny: 0, videoCount: 0, imageCount: 0, audioCount: 0, textCount: 0, mediaCount: 0 };

    let totalCostCny = 0;
    let totalSuccessCount = 0;
    let totalFailedCount = 0;
    let totalVideos = 0;
    let totalVideoSeconds = 0;
    let totalImages = 0;
    let totalAudioCalls = 0;
    let totalTextCalls = 0;
    let totalMediaCalls = 0;

    for (const row of rows) {
      const meta = parseMetaJson(row.meta_json);
      const rowWithMeta = { ...row, meta };
      const cost = computeRecordCostCny(rowWithMeta, priceLookup);
      const isOk = row.status !== 'failed';
      const cat = categoryMap.get(row.category) || categoryMap.get('text');

      if (isOk) {
        totalCostCny += cost;
        totalSuccessCount += 1;
        cat.successCount += 1;
        cat.totalCostCny += cost;
        dailyPoint.totalCostCny += cost;
        if (row.category === 'video') {
          totalVideos += 1;
          totalVideoSeconds += Number(row.duration_seconds) || 0;
          cat.totalDurationSeconds += Number(row.duration_seconds) || 0;
          dailyPoint.videoCount += 1;
        } else if (row.category === 'image') {
          const imgs = Math.max(1, Math.round(Number(row.quantity) || 1));
          totalImages += imgs;
          cat.totalImages += imgs;
          dailyPoint.imageCount += imgs;
        } else if (row.category === 'audio') {
          totalAudioCalls += 1;
          cat.totalDurationSeconds += Number(row.duration_seconds) || 0;
          if (row.unit === 'char') cat.totalChars += Number(row.quantity) || 0;
          dailyPoint.audioCount += 1;
        } else if (row.category === 'text') {
          totalTextCalls += 1;
          cat.totalTokens += (Number(row.input_tokens) || 0) + (Number(row.output_tokens) || 0);
          dailyPoint.textCount += 1;
        } else if (row.category === 'media') {
          totalMediaCalls += 1;
          cat.totalDurationSeconds += Number(row.duration_seconds) || 0;
          dailyPoint.mediaCount += 1;
        }
      } else {
        totalFailedCount += 1;
        cat.failedCount += 1;
      }

      const resolvedModule = resolveUsageModule(rowWithMeta);
      const modelKey = `${row.category}:${row.provider}:${row.model}`;
      if (!modelMap.has(modelKey)) {
        modelMap.set(modelKey, {
          key: modelKey,
          category: row.category,
          provider: row.provider,
          model: row.model,
          moduleLabels: new Set(),
          successCount: 0,
          failedCount: 0,
          totalCostCny: 0,
          totalDurationSeconds: 0,
          totalImages: 0,
          totalChars: 0,
          totalInputTokens: 0,
          totalCachedTokens: 0,
          totalOutputTokens: 0,
          resolutions: {},
        });
      }
      const mEntry = modelMap.get(modelKey);
      if (resolvedModule.moduleLabel) mEntry.moduleLabels.add(resolvedModule.moduleLabel);
      if (isOk) {
        mEntry.successCount += 1;
        mEntry.totalCostCny += cost;
        mEntry.totalDurationSeconds += Number(row.duration_seconds) || 0;
        if (row.category === 'image') mEntry.totalImages += Math.max(1, Math.round(Number(row.quantity) || 1));
        if (row.unit === 'char') mEntry.totalChars += Number(row.quantity) || 0;
        mEntry.totalInputTokens += Number(row.input_tokens) || 0;
        mEntry.totalCachedTokens += Math.min(Number(row.input_tokens) || 0, Math.max(0, Number(meta.cachedTokens || 0) || 0));
        mEntry.totalOutputTokens += Number(row.output_tokens) || 0;
        if (row.resolution) {
          mEntry.resolutions[row.resolution] = (mEntry.resolutions[row.resolution] || 0) + 1;
        }
      } else {
        mEntry.failedCount += 1;
      }
    }

    return {
      totalRows: rows.length,
      summary: {
        totalCostCny,
        totalSuccessCount,
        totalFailedCount,
        totalVideos,
        totalVideoSeconds,
        totalImages,
        totalAudioCalls,
        totalTextCalls,
        totalMediaCalls,
      },
      categories: [...categoryMap.values()],
      models: [...modelMap.values()].map((m) => ({ ...m, moduleLabels: [...m.moduleLabels] })),
      dailyPoint,
    };
  }

  function getDailyRollup(dateStr, todayStr, priceLookup) {
    if (dateStr < todayStr) {
      const cached = dailyRollupCache.get(dateStr);
      if (cached && cached.pricingVersion === pricingVersion) {
        return cached.rollup;
      }
      const rollup = computeSingleDayRollup(dateStr, priceLookup);
      if (dailyRollupCache.size >= MAX_DAILY_ROLLUP_CACHE) {
        const oldestKey = dailyRollupCache.keys().next().value;
        if (oldestKey) dailyRollupCache.delete(oldestKey);
      }
      dailyRollupCache.set(dateStr, { pricingVersion, rollup });
      return rollup;
    }
    return computeSingleDayRollup(dateStr, priceLookup);
  }

  function getUsageStats({ range = 'today', from = '', to = '', nowMs = Date.now(), recentLimit = 200 } = {}) {
    ensureSchema();
    const { resolved, beforeMinDate } = clampRangeToMinDate(resolveDateRange(range, from, to, nowMs));
    const priceLookup = getEffectivePriceLookup();
    const todayStr = toBeijingDateString(nowMs);

    const categoryMap = new Map(USAGE_CATEGORIES.map((c) => [c.id, {
      id: c.id,
      label: c.label,
      unitLabel: c.unitLabel,
      successCount: 0,
      failedCount: 0,
      totalCostCny: 0,
      totalDurationSeconds: 0,
      totalChars: 0,
      totalTokens: 0,
      totalImages: 0,
    }]));

    const modelMap = new Map();
    const dailyMap = new Map();

    // Seed daily trend dates across the selected range (capped at 60 days, never before effectiveMinDate)
    const startMs = Date.parse(`${resolved.from}T00:00:00+08:00`);
    const endMs = Date.parse(`${resolved.to}T00:00:00+08:00`);
    const seededDates = [];
    let spanDays = 0;
    if (!beforeMinDate && Number.isFinite(startMs) && Number.isFinite(endMs) && endMs >= startMs) {
      spanDays = Math.round((endMs - startMs) / (24 * 60 * 60 * 1000)) + 1;
      const trendDays = Math.min(60, spanDays);
      for (let i = 0; i < trendDays; i += 1) {
        const dStr = toBeijingDateString(startMs + i * 24 * 60 * 60 * 1000);
        seededDates.push(dStr);
        dailyMap.set(dStr, { date: dStr, totalCostCny: 0, videoCount: 0, imageCount: 0, audioCount: 0, textCount: 0, mediaCount: 0 });
      }
    }

    const datesToAggregate = beforeMinDate
      ? []
      : spanDays <= 60
        ? seededDates
        : getDb().prepare(`
            SELECT DISTINCT created_date
            FROM ai_usage_ledger
            WHERE created_date >= ? AND created_date <= ?
            ORDER BY created_date ASC
          `).all(resolved.from, resolved.to).map((r) => String(r.created_date));

    let totalCostCny = 0;
    let totalSuccessCount = 0;
    let totalFailedCount = 0;
    let totalVideos = 0;
    let totalVideoSeconds = 0;
    let totalImages = 0;
    let totalAudioCalls = 0;
    let totalTextCalls = 0;
    let totalMediaCalls = 0;
    let recentEventsTotal = 0;

    for (const dateStr of datesToAggregate) {
      const rollup = getDailyRollup(dateStr, todayStr, priceLookup);
      recentEventsTotal += rollup.totalRows;
      totalCostCny += rollup.summary.totalCostCny;
      totalSuccessCount += rollup.summary.totalSuccessCount;
      totalFailedCount += rollup.summary.totalFailedCount;
      totalVideos += rollup.summary.totalVideos;
      totalVideoSeconds += rollup.summary.totalVideoSeconds;
      totalImages += rollup.summary.totalImages;
      totalAudioCalls += rollup.summary.totalAudioCalls;
      totalTextCalls += rollup.summary.totalTextCalls;
      totalMediaCalls += rollup.summary.totalMediaCalls;

      for (const rc of rollup.categories) {
        const target = categoryMap.get(rc.id);
        if (!target) continue;
        target.successCount += rc.successCount;
        target.failedCount += rc.failedCount;
        target.totalCostCny += rc.totalCostCny;
        target.totalDurationSeconds += rc.totalDurationSeconds;
        target.totalChars += rc.totalChars;
        target.totalTokens += rc.totalTokens;
        target.totalImages += rc.totalImages;
      }

      for (const rm of rollup.models) {
        if (!modelMap.has(rm.key)) {
          const cat = categoryMap.get(rm.category) || categoryMap.get('text');
          modelMap.set(rm.key, {
            category: rm.category,
            categoryLabel: cat.label,
            provider: rm.provider,
            providerLabel: getProviderDisplayName(rm.provider),
            model: rm.model,
            modelLabel: getModelDisplayName(rm.model),
            moduleLabels: new Set(),
            successCount: 0,
            failedCount: 0,
            totalCostCny: 0,
            totalDurationSeconds: 0,
            totalImages: 0,
            totalChars: 0,
            totalInputTokens: 0,
            totalCachedTokens: 0,
            totalOutputTokens: 0,
            resolutions: {},
          });
        }
        const mEntry = modelMap.get(rm.key);
        for (const label of rm.moduleLabels) mEntry.moduleLabels.add(label);
        mEntry.successCount += rm.successCount;
        mEntry.failedCount += rm.failedCount;
        mEntry.totalCostCny += rm.totalCostCny;
        mEntry.totalDurationSeconds += rm.totalDurationSeconds;
        mEntry.totalImages += rm.totalImages;
        mEntry.totalChars += rm.totalChars;
        mEntry.totalInputTokens += rm.totalInputTokens;
        mEntry.totalCachedTokens += rm.totalCachedTokens;
        mEntry.totalOutputTokens += rm.totalOutputTokens;
        for (const [resKey, cnt] of Object.entries(rm.resolutions || {})) {
          mEntry.resolutions[resKey] = (mEntry.resolutions[resKey] || 0) + cnt;
        }
      }

      if (rollup.dailyPoint.totalCostCny > 0 || rollup.totalRows > 0 || dailyMap.has(dateStr)) {
        const day = dailyMap.get(dateStr) || { date: dateStr, totalCostCny: 0, videoCount: 0, imageCount: 0, audioCount: 0, textCount: 0, mediaCount: 0 };
        day.totalCostCny += rollup.dailyPoint.totalCostCny;
        day.videoCount += rollup.dailyPoint.videoCount;
        day.imageCount += rollup.dailyPoint.imageCount;
        day.audioCount += rollup.dailyPoint.audioCount;
        day.textCount += rollup.dailyPoint.textCount;
        day.mediaCount += rollup.dailyPoint.mediaCount;
        dailyMap.set(dateStr, day);
      }
    }

    const round2 = (n) => Math.round(n * 100) / 100;
    const round4 = (n) => Math.round(n * 10000) / 10000;

    const categories = [...categoryMap.values()].map((c) => ({
      ...c,
      totalCostCny: round4(c.totalCostCny),
      totalDurationSeconds: round2(c.totalDurationSeconds),
      sharePct: totalCostCny > 0 ? round2((c.totalCostCny / totalCostCny) * 100) : 0,
    }));

    const models = [...modelMap.values()]
      .map((m) => ({
        ...m,
        moduleLabels: [...m.moduleLabels],
        totalCostCny: round4(m.totalCostCny),
        totalDurationSeconds: round2(m.totalDurationSeconds),
        cacheHitRatePct: m.totalInputTokens > 0 ? round2((m.totalCachedTokens / m.totalInputTokens) * 100) : 0,
      }))
      .sort((a, b) => b.totalCostCny - a.totalCostCny || b.successCount - a.successCount);

    const dailyTrend = [...dailyMap.values()]
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((d) => ({ ...d, totalCostCny: round4(d.totalCostCny) }));

    const effectiveRecentLimit = Math.max(1, Math.min(2000, Number(recentLimit) || 200));
    const recentRows = beforeMinDate
      ? []
      : getDb().prepare(`
          SELECT id, created_at, created_date, category, sub_type, provider, model,
                 status, quantity, unit, input_tokens, output_tokens,
                 duration_seconds, resolution, meta_json
          FROM ai_usage_ledger
          WHERE created_date >= ? AND created_date <= ?
          ORDER BY created_at DESC
          LIMIT ?
        `).all(resolved.from, resolved.to, effectiveRecentLimit);

    const recentEvents = recentRows.map((row) => {
      const meta = parseMetaJson(row.meta_json);
      const rowWithMeta = { ...row, meta };
      const resolvedModule = resolveUsageModule(rowWithMeta);
      return {
        id: row.id,
        createdAt: row.created_at,
        createdDate: row.created_date,
        category: row.category,
        categoryLabel: categoryMap.get(row.category)?.label || row.category,
        subType: row.sub_type,
        module: resolvedModule.module,
        moduleLabel: resolvedModule.moduleLabel,
        provider: row.provider,
        providerLabel: getProviderDisplayName(row.provider),
        model: row.model,
        modelLabel: getModelDisplayName(row.model),
        status: row.status,
        quantity: row.quantity,
        unit: row.unit,
        durationSeconds: round2(Number(row.duration_seconds) || 0),
        inputTokens: Number(row.input_tokens) || 0,
        outputTokens: Number(row.output_tokens) || 0,
        resolution: row.resolution,
        costCny: round4(computeRecordCostCny(rowWithMeta, priceLookup)),
      };
    });

    return {
      range: resolved,
      summary: {
        totalCostCny: round4(totalCostCny),
        totalSuccessCount,
        totalFailedCount,
        totalVideos,
        totalVideoSeconds: round2(totalVideoSeconds),
        totalImages,
        totalAudioCalls,
        totalTextCalls,
        totalMediaCalls,
      },
      categories,
      models,
      dailyTrend,
      recentEvents,
      recentEventsTotal,
    };
  }

  function recordError(entry) {
    try {
      ensureSchema();
      const now = Number(entry?.createdAt) || Date.now();
      const createdDate = toBeijingDateString(now);
      const httpStatus = Math.max(0, Math.round(Number(entry?.httpStatus) || 0));
      const cleanMessage = sanitizeErrorMessage(entry?.message || entry?.error || '未知错误');
      const signature = String(entry?.signature || '').trim() || normalizeErrorSignature(cleanMessage, httpStatus);
      getDb().prepare(`
        INSERT INTO ai_error_logs (
          created_at, created_date, module, provider, model, stage, http_status, error_signature, error_message, diagnostic_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        now,
        createdDate,
        String(entry?.module || 'other'),
        String(entry?.provider || ''),
        String(entry?.model || ''),
        String(entry?.stage || ''),
        httpStatus,
        signature,
        cleanMessage,
        JSON.stringify(buildErrorDiagnostic(entry?.message || entry?.error, entry?.diagnostic)),
      );
    } catch (error) {
      console.warn('[usage-stats] recordError failed (non-blocking):', error?.message || error);
    }
  }

  function getErrorStats({ range = 'today', from = '', to = '', nowMs = Date.now(), recentLimit = 50, signatureLimit = 15 } = {}) {
    ensureSchema();
    const { resolved, beforeMinDate } = clampRangeToMinDate(resolveDateRange(range, from, to, nowMs));
    const rows = beforeMinDate
      ? []
      : getDb().prepare(`
      SELECT id, created_at, created_date, module, provider, model, stage, http_status, error_signature, error_message, diagnostic_json
      FROM ai_error_logs
      WHERE created_date >= ? AND created_date <= ?
      ORDER BY created_at DESC
    `).all(resolved.from, resolved.to);

    for (const row of rows) {
      const corrected = normalizeErrorSignature(row.error_message, row.http_status);
      if (!row.error_signature || /^(?:上游网关|上游响应超时)/.test(row.error_signature) || ['模型修改列表格式或校验异常', '临时素材过期或不存在', '音色尚未准备就绪', '请求资源不存在 (404)'].includes(corrected)) row.error_signature = corrected;
    }
    const moduleMap = new Map();
    const sigMap = new Map();

    for (const row of rows) {
      const modKey = row.module || 'other';
      if (!moduleMap.has(modKey)) {
        moduleMap.set(modKey, {
          module: modKey,
          moduleLabel: getErrorModuleLabel(modKey),
          count: 0,
          latestAt: row.created_at,
        });
      }
      const modEntry = moduleMap.get(modKey);
      modEntry.count += 1;
      if (row.created_at > modEntry.latestAt) modEntry.latestAt = row.created_at;

      const sigKey = row.error_signature || '未知异常';
      if (!sigMap.has(sigKey)) {
        sigMap.set(sigKey, {
          signature: sigKey,
          count: 0,
          occurrences: [],
          modules: new Set(),
          models: new Set(),
          httpStatus: row.http_status || 0,
          latestMessage: row.error_message,
          diagnostic: JSON.parse(row.diagnostic_json || '{}'),
          latestAt: row.created_at,
        });
      }
      const sigEntry = sigMap.get(sigKey);
      sigEntry.count += 1;
      if (sigEntry.occurrences.length < 10) sigEntry.occurrences.push({
        createdAt: row.created_at, module: getErrorModuleLabel(modKey), stage: row.stage,
        httpStatus: row.http_status, message: row.error_message,
        diagnostic: JSON.parse(row.diagnostic_json || '{}'),
      });
      sigEntry.modules.add(getErrorModuleLabel(modKey));
      if (row.model) sigEntry.models.add(getModelDisplayName(row.model));
      if (row.created_at > sigEntry.latestAt) {
        sigEntry.latestAt = row.created_at;
        sigEntry.latestMessage = row.error_message;
        sigEntry.diagnostic = JSON.parse(row.diagnostic_json || '{}');
        if (row.http_status) sigEntry.httpStatus = row.http_status;
      }
    }

    const totalErrors = rows.length;
    const byModule = [...moduleMap.values()]
      .map((m) => ({
        ...m,
        sharePct: totalErrors > 0 ? Math.round((m.count / totalErrors) * 1000) / 10 : 0,
      }))
      .sort((a, b) => b.count - a.count);

    const topSignatures = [...sigMap.values()]
      .map((s) => ({
        signature: s.signature,
        count: s.count,
        modules: [...s.modules],
        models: [...s.models],
        httpStatus: s.httpStatus,
        latestMessage: s.latestMessage,
        diagnostic: s.diagnostic,
        occurrences: s.occurrences,
        latestAt: s.latestAt,
      }))
      .sort((a, b) => b.count - a.count)
      .slice(0, Math.min(500, signatureLimit));

    const recentErrors = rows.slice(0, Math.min(10000, recentLimit)).map((row) => ({
      id: row.id,
      createdAt: row.created_at,
      createdDate: row.created_date,
      module: row.module,
      moduleLabel: getErrorModuleLabel(row.module),
      provider: row.provider,
      providerLabel: getProviderDisplayName(row.provider),
      model: row.model,
      modelLabel: row.model ? getModelDisplayName(row.model) : '',
      stage: row.stage,
      httpStatus: row.http_status,
      signature: row.error_signature,
      message: row.error_message,
      diagnostic: JSON.parse(row.diagnostic_json || '{}'),
    }));

    return {
      range: resolved,
      summary: {
        totalErrors,
        affectedModules: byModule.length,
        topModuleLabel: byModule[0]?.moduleLabel || '无',
        topModuleCount: byModule[0]?.count || 0,
        topSignature: topSignatures[0]?.signature || '无',
        topSignatureCount: topSignatures[0]?.count || 0,
      },
      byModule,
      topSignatures,
      recentErrors,
    };
  }

  return {
    ensureSchema,
    backfillMissedApimartBatchUsage,
    recordUsage,
    getUsageStats,
    recordError,
    getErrorStats,
    getPricingConfig,
    savePricingOverrides,
  };
}
