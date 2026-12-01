import { useState, useRef, useEffect } from "react";
import {
  Loader2,
  Link2,
  Globe,
  Download,
  Copy,
  CheckCircle2,
  Play,
  FileText,
  Tag,
  User,
  AlertCircle,
  Sparkles,
  X,
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import ModuleQuickNav, { type ModuleId } from "@/src/components/ModuleQuickNav";
import HomeBackButton from "@/src/components/HomeBackButton";
import { cn } from "@/src/lib/utils";
import "./copy-transfer.css";

interface UniversalExtractorPageProps {
  onBack: () => void;
  onNavigate: (page: ModuleId) => void;
}

const PLATFORMS = [
  "抖音", "TikTok", "快手", "B站", "小红书",
  "Instagram", "YouTube", "Twitter/X", "Threads",
  "微博", "知乎", "皮皮虾", "Lemon8", "Reddit", "公众号",
];

export default function UniversalExtractorPage({ onBack, onNavigate }: UniversalExtractorPageProps) {
  const [url, setUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<any>(null);
  const [copiedField, setCopiedField] = useState('');
  const [transcriptLoading, setTranscriptLoading] = useState(false);
  const [transcriptText, setTranscriptText] = useState('');
  const [transcriptError, setTranscriptError] = useState('');
  const [transcriptSegments, setTranscriptSegments] = useState(0);
  const [asrEngine, setAsrEngine] = useState<'qwen' | 'siliconflow'>('qwen');
  const [detectedPlatform, setDetectedPlatform] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  function adjustTextareaHeight() {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.max(44, el.scrollHeight)}px`;
  }

  useEffect(() => {
    adjustTextareaHeight();
  }, [url]);

  async function handleExtract() {
    const trimmed = url.trim();
    if (!trimmed) return;
    setLoading(true);
    setError('');
    setResult(null);
    resetTranscript();
    try {
      const res = await fetch('/api/extract/universal', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: trimmed }),
      });
      const json = await res.json();
      if (!json.ok) {
        throw new Error(json.message || '解析失败');
      }
      setResult(json.data);
      setDetectedPlatform(detectPlatform(json.data));
    } catch (e) {
      setError(e instanceof Error ? e.message : '请求失败');
    } finally {
      setLoading(false);
    }
  }

  function handleCopy(text: string, field: string) {
    navigator.clipboard.writeText(text).then(() => {
      setCopiedField(field);
      setTimeout(() => setCopiedField(''), 1500);
    });
  }

  function handleClear() {
    setUrl('');
    setError('');
    setResult(null);
    setCopiedField('');
    setDetectedPlatform('');
    resetTranscript();
  }

  const title = extractTitle(result);
  const author = extractAuthor(result);
  const videoUrls = extractVideoUrls(result);
  const primaryProxyVideoUrl = videoUrls[0] ? buildProxyDownloadUrl(videoUrls[0]) : '';
  const tags = extractTags(result);

  function resetTranscript() {
    setTranscriptLoading(false);
    setTranscriptText('');
    setTranscriptError('');
    setTranscriptSegments(0);
  }

  async function handleExtractTranscript() {
    const primaryVideoUrl = videoUrls[0] || '';
    if (!primaryVideoUrl) {
      setTranscriptError('请先解析到可用视频后再提取逐字稿。');
      return;
    }

    setTranscriptLoading(true);
    setTranscriptText('');
    setTranscriptError('');
    setTranscriptSegments(0);

    try {
      const candidates = Array.isArray(result?.videoUrlCandidates) && result.videoUrlCandidates.length
        ? result.videoUrlCandidates
        : videoUrls.map((videoUrl) => ({ url: videoUrl }));
      const res = await fetch('/api/extract/universal-transcript', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          videoUrl: primaryVideoUrl,
          videoUrlCandidates: candidates,
          title,
          platform: result?.platform || '',
          asrEngine,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.error || json.message || '逐字稿提取失败');
      }
      if (!json.transcriptOk) {
        throw new Error(json.transcriptError || '逐字稿提取失败');
      }
      setTranscriptText(typeof json.transcript === 'string' ? json.transcript : '');
      setTranscriptSegments(Number(json.transcriptSegments || 0));
    } catch (e) {
      setTranscriptError(e instanceof Error ? e.message : '逐字稿提取失败');
    } finally {
      setTranscriptLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#f7f8fc] bg-[radial-gradient(ellipse_75%_40%_at_50%_-10%,rgba(99,102,241,0.09),transparent)] text-slate-900">
      <header className="sticky top-0 z-30 flex min-h-14 shrink-0 items-center border-b border-slate-200/80 bg-white/90 px-4 py-2 backdrop-blur-md md:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <HomeBackButton onClick={onBack} />
          <ModuleQuickNav current="douyin" onNavigate={onNavigate} />
        </div>
      </header>

      <main className="mx-auto w-full max-w-4xl flex-1 space-y-5 px-4 pb-20 pt-6 md:px-6">
        {/* 页头 + 平台标签 */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-violet-600 text-white shadow-[0_6px_16px_-4px_rgba(99,102,241,0.45)]">
              <Globe className="size-4.5" strokeWidth={1.8} />
            </span>
            <h1 className="text-lg font-semibold tracking-tight text-slate-900">全网视频解析</h1>
          </div>
          {detectedPlatform && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200/80 bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700">
              <span className="ai-lamp-glow size-1.5 rounded-full bg-emerald-500" />
              已识别：{detectedPlatform}
            </span>
          )}
        </div>

        {/* 输入卡片 */}
        <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_8px_24px_-12px_rgba(79,70,229,0.08)] sm:p-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
            <div className="relative flex-1">
              <Link2 className="pointer-events-none absolute left-3.5 top-3 size-4 text-slate-400" />
              <textarea
                ref={textareaRef}
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void handleExtract();
                  }
                }}
                placeholder="粘贴抖音、TikTok、小红书、B站、YouTube 等作品链接…"
                rows={1}
                className="min-h-[44px] w-full resize-none rounded-xl border border-slate-200 bg-slate-50/40 py-2.5 pl-10 pr-9 text-sm text-slate-800 outline-none transition-colors placeholder:text-slate-400 hover:border-slate-300 focus-visible:border-indigo-500 focus-visible:bg-white focus-visible:ring-2 focus-visible:ring-indigo-500/20"
              />
              {url && (
                <button
                  type="button"
                  onClick={handleClear}
                  aria-label="清空输入"
                  className="absolute right-2.5 top-2.5 flex size-6 cursor-pointer items-center justify-center rounded-full bg-slate-100 text-slate-400 transition-colors hover:bg-slate-200 hover:text-slate-600"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => void handleExtract()}
                disabled={loading || !url.trim()}
                className="inline-flex h-11 cursor-pointer items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-5 text-xs font-semibold text-white shadow-[0_6px_16px_-6px_rgba(79,70,229,0.55)] transition-all hover:from-indigo-500 hover:to-violet-500 disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none"
              >
                {loading ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" /> : <Sparkles className="size-4" />}
                {loading ? '解析中…' : '解析视频'}
              </button>
              {(result || error) && (
                <button
                  type="button"
                  onClick={handleClear}
                  disabled={loading}
                  className="inline-flex h-11 cursor-pointer items-center justify-center rounded-xl border border-slate-200 bg-white px-4 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  清空
                </button>
              )}
            </div>
          </div>

          {/* 精简支持平台标签 */}
          <div className="mt-3.5 flex flex-wrap gap-1.5">
            {PLATFORMS.map((p) => {
              const isActive = detectedPlatform === p;
              return (
                <span
                  key={p}
                  className={cn(
                    'rounded-md border px-2 py-0.5 text-[11px] font-medium transition-all',
                    isActive
                      ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
                      : 'border-slate-200/70 bg-slate-50/70 text-slate-400'
                  )}
                >
                  {p}
                </span>
              );
            })}
          </div>

          <AnimatePresence>
            {error && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                role="alert"
                className="mt-3.5 flex items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50/85 px-4 py-2.5 text-xs font-medium text-rose-700"
              >
                <span className="flex items-center gap-2">
                  <AlertCircle className="size-4 shrink-0 text-rose-600" />
                  {error}
                </span>
                <button
                  type="button"
                  aria-label="关闭提示"
                  onClick={() => setError('')}
                  className="cursor-pointer rounded p-0.5 text-rose-400 hover:bg-rose-100 hover:text-rose-700"
                >
                  <X className="size-3.5" />
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </section>

        {/* 解析结果 */}
        <AnimatePresence>
          {result && (
            <motion.section
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 12 }}
              transition={{ duration: 0.25 }}
              className="space-y-5 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_8px_24px_-12px_rgba(79,70,229,0.08)] sm:p-6"
            >
              {/* 元信息 */}
              {(title || author || tags.length > 0) && (
                <div className="space-y-2.5 border-b border-slate-100 pb-4">
                  {title && (
                    <div className="flex items-start justify-between gap-3">
                      <h2 className="text-sm font-semibold leading-6 text-slate-900">{title}</h2>
                      <button
                        type="button"
                        onClick={() => handleCopy(title, 'title')}
                        className="shrink-0 cursor-pointer rounded-lg border border-slate-200 bg-white p-1.5 text-slate-400 transition-colors hover:border-indigo-200 hover:bg-indigo-50/50 hover:text-indigo-600"
                        title="复制标题"
                      >
                        {copiedField === 'title' ? <CheckCircle2 className="size-3.5 text-emerald-600" /> : <Copy className="size-3.5" />}
                      </button>
                    </div>
                  )}
                  <div className="flex flex-wrap items-center gap-2">
                    {author && (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-500">
                        <User className="size-3.5 text-slate-400" />
                        {author}
                      </span>
                    )}
                    {tags.map((t: string, i: number) => (
                      <span key={i} className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-medium text-indigo-700">
                        <Tag className="size-3" />
                        {t}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* 视频预览与下载 */}
              {videoUrls.length > 0 && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                      <Play className="size-3.5 text-indigo-600" />
                      视频预览
                      <span className="font-normal text-slate-400 tabular-nums">({videoUrls.length} 个源)</span>
                    </span>
                  </div>
                  <div className="overflow-hidden rounded-xl border border-slate-200/80 bg-slate-950">
                    <video
                      src={primaryProxyVideoUrl}
                      controls
                      className="mx-auto max-h-80 w-full max-w-lg object-contain"
                      playsInline
                      preload="metadata"
                    />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <a
                      href={videoUrls[0]}
                      target="_blank"
                      rel="noopener noreferrer"
                      download
                      className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-emerald-700"
                    >
                      <Download className="size-3.5" />
                      高速下载
                    </a>
                    <a
                      href={primaryProxyVideoUrl}
                      download
                      className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-medium text-slate-700 transition-colors hover:border-indigo-300 hover:text-indigo-700"
                    >
                      <Download className="size-3.5" />
                      代理下载
                    </a>
                    {videoUrls.slice(1).map((vurl, i) => (
                      <a
                        key={vurl}
                        href={vurl}
                        target="_blank"
                        rel="noopener noreferrer"
                        download
                        className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-medium text-slate-600 transition-colors hover:border-indigo-300 hover:text-indigo-700"
                      >
                        <Download className="size-3.5" />
                        {`备用源 ${i + 2}`}
                      </a>
                    ))}
                  </div>
                </div>
              )}

              {/* 逐字稿提取 */}
              {videoUrls.length > 0 && (
                <div className="space-y-3 rounded-xl border border-slate-200/80 bg-slate-50/60 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <FileText className="size-4 text-indigo-600" />
                      <h3 className="text-xs font-semibold text-slate-900">视频逐字稿</h3>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="inline-flex rounded-lg bg-slate-200/70 p-0.5">
                        <button
                          type="button"
                          onClick={() => setAsrEngine('qwen')}
                          className={cn(
                            'cursor-pointer rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors',
                            asrEngine === 'qwen' ? 'bg-white text-indigo-700 shadow-2xs' : 'text-slate-500 hover:text-slate-800'
                          )}
                        >
                          千问 ASR
                        </button>
                        <button
                          type="button"
                          onClick={() => setAsrEngine('siliconflow')}
                          className={cn(
                            'cursor-pointer rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors',
                            asrEngine === 'siliconflow' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500 hover:text-slate-800'
                          )}
                        >
                          SenseVoice
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleExtractTranscript()}
                        disabled={transcriptLoading}
                        className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-gradient-to-r from-indigo-600 to-violet-600 px-3.5 text-xs font-semibold text-white shadow-xs transition-all hover:from-indigo-500 hover:to-violet-500 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {transcriptLoading ? <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" /> : <Sparkles className="size-3.5" />}
                        {transcriptLoading ? '提取中…' : '提取逐字稿'}
                      </button>
                    </div>
                  </div>

                  {transcriptLoading && (
                    <div className="relative overflow-hidden rounded-xl border border-indigo-200/80 bg-white p-3.5">
                      <div className="copy-transfer-scan pointer-events-none absolute inset-y-0 left-0 w-1/2 bg-gradient-to-r from-transparent via-indigo-200/35 to-transparent" />
                      <div className="relative flex items-center gap-3">
                        <span className="flex size-7 shrink-0 items-end justify-center gap-[2px] rounded-lg bg-indigo-50 pb-1.5 ring-1 ring-indigo-200/60">
                          <span className="ai-wave-bar h-2.5 w-[2px] rounded-full bg-indigo-500" />
                          <span className="ai-wave-bar h-3 w-[2px] rounded-full bg-violet-500" />
                          <span className="ai-wave-bar h-2 w-[2px] rounded-full bg-indigo-500" />
                          <span className="ai-wave-bar h-3 w-[2px] rounded-full bg-cyan-500" />
                        </span>
                        <span className="text-xs font-medium text-slate-700">
                          正在提取音频并转写（{asrEngine === 'qwen' ? '千问 ASR' : 'SenseVoice'}）…
                        </span>
                      </div>
                    </div>
                  )}

                  {transcriptError && (
                    <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50/85 px-3.5 py-2.5 text-xs font-medium text-rose-700">
                      <AlertCircle className="size-4 shrink-0 text-rose-600" />
                      {transcriptError}
                    </div>
                  )}

                  {transcriptText && (
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700 ring-1 ring-emerald-200/70 tabular-nums">
                          <CheckCircle2 className="size-3.5" />
                          共 {transcriptText.replace(/\s/g, '').length} 字
                          {transcriptSegments > 1 ? ` · ${transcriptSegments} 段` : ''}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleCopy(transcriptText, 'transcript')}
                          className={cn(
                            'inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors',
                            copiedField === 'transcript'
                              ? 'bg-emerald-600 text-white'
                              : 'bg-slate-900 text-white hover:bg-slate-800'
                          )}
                        >
                          {copiedField === 'transcript' ? <CheckCircle2 className="size-3.5" /> : <Copy className="size-3.5" />}
                          {copiedField === 'transcript' ? '已复制' : '复制逐字稿'}
                        </button>
                      </div>
                      <div className="max-h-80 overflow-y-auto whitespace-pre-wrap rounded-xl border border-slate-200/80 bg-white p-4 text-[15px] leading-7 text-slate-800">
                        {transcriptText}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </motion.section>
          )}
        </AnimatePresence>
      </main>
    </div>
  );
}

function buildProxyDownloadUrl(url: string): string {
  return `/api/proxy/download?url=${encodeURIComponent(url)}`;
}

/* ------------------------------------------------------------------ */
/*  Data extractors — TikHub returns different shapes per platform    */
/*  Ported from CopyPilot with deep-search helpers                     */
/* ------------------------------------------------------------------ */

function findPrimaryDetail(data: any): any {
  if (!data || typeof data !== 'object') return null;
  if (data.raw && typeof data.raw === 'object') {
    return findPrimaryDetail(data.raw);
  }
  return (
    data.noteCard ||
    data.note ||
    data.article ||
    data.mp_article ||
    data.aweme_detail ||
    data.itemInfo?.itemStruct ||
    data.data?.items?.[0]?.noteCard ||
    data.items?.[0]?.noteCard ||
    data.data?.article ||
    data.data?.mp_article ||
    data.data?.noteCard ||
    data.data?.note ||
    data.data ||
    data
  );
}

function extractTitle(data: any): string {
  if (!data || typeof data !== 'object') return '';
  if (typeof data.title === 'string' && data.title.trim()) return cleanTitle(data.title);
  const detail = findPrimaryDetail(data);
  const raw =
    detail?.title ||
    detail?.msg_title ||
    detail?.appmsg_title ||
    detail?.article_title ||
    detail?.note?.title ||
    detail?.aweme_detail?.desc ||
    detail?.itemInfo?.itemStruct?.desc ||
    detail?.aweme_detail?.share_info?.share_title ||
    detail?.itemInfo?.itemStruct?.share_info?.share_title ||
    data.title ||
    data.desc ||
    '';
  return cleanTitle(raw);
}

function extractAuthor(data: any): string {
  if (!data || typeof data !== 'object') return '';
  if (typeof data.authorName === 'string' && data.authorName.trim()) {
    const platformName = detectPlatform(data);
    return platformName ? `${data.authorName} · ${platformName}` : data.authorName;
  }
  const detail = findPrimaryDetail(data);
  const author =
    detail?.author?.nickname ||
    detail?.author?.unique_id ||
    detail?.author?.name ||
    detail?.note?.user?.nickname ||
    detail?.user?.name ||
    detail?.user?.screen_name ||
    detail?.owner?.nickname ||
    detail?.channel?.name ||
    data.author?.nickname ||
    data.user?.name ||
    '';
  const platform = detectPlatform(data);
  if (author && platform) return `${author} · ${platform}`;
  return author || platform || '';
}

function extractDesc(data: any): string {
  if (!data || typeof data !== 'object') return '';
  if (typeof data.desc === 'string' && data.desc.trim()) return stripHtml(data.desc);
  const detail = findPrimaryDetail(data);
  const text =
    detail?.transcript ||
    detail?.text ||
    detail?.description ||
    detail?.desc ||
    detail?.caption ||
    detail?.content ||
    detail?.article?.content ||
    detail?.note?.desc ||
    data.text ||
    data.desc ||
    data.caption ||
    '';
  return stripHtml(text);
}

function extractVideoUrls(data: any): string[] {
  if (!data || typeof data !== 'object') return [];
  if (Array.isArray(data.videoUrls) && data.videoUrls.length) {
    const urls = data.videoUrls
      .map((u: unknown) => String(u || '').trim())
      .filter((u: string) => u.startsWith('http'));
    return Array.from(new Set<string>(urls)).slice(0, 8);
  }
  if (Array.isArray(data.videoUrlCandidates) && data.videoUrlCandidates.length) {
    const urls = data.videoUrlCandidates
      .map((item: any) => String(item?.url || '').trim())
      .filter((u: string) => u.startsWith('http'));
    return Array.from(new Set<string>(urls)).slice(0, 8);
  }
  const detail = findPrimaryDetail(data);

  // Phase 1: structured extraction from known fields
  const structured: string[] = [];
  const video = detail?.video || data.video || {};
  if (video.play_addr?.url_list?.length) structured.push(...video.play_addr.url_list);
  if (video.download_addr?.url_list?.length) structured.push(...video.download_addr.url_list);
  if (detail?.video_url) structured.push(detail.video_url);
  if (data.video_url) structured.push(data.video_url);
  if (data.videos?.items?.length) {
    const sorted = [...data.videos.items].sort((a, b) => Number(b.hasAudio) - Number(a.hasAudio));
    structured.push(...sorted.map((item: any) => item.url).filter(Boolean));
  }

  // Phase 2: deep search fallback
  const deep = findVideoUrlsDeep(detail || data);

  // Combine, normalize, dedupe
  const all = [...structured, ...deep]
    .map((u) => (typeof u === 'string' ? u.trim() : ''))
    .filter((u) => u.startsWith('http'));

  // Prefer URLs that look like real video files
  const scored = all.map((u) => ({
    url: u,
    score: scoreVideoUrl(u),
  }));
  scored.sort((a, b) => b.score - a.score);

  return [...new Set(scored.map((s) => s.url))].slice(0, 8);
}

function scoreVideoUrl(url: string): number {
  const u = url.toLowerCase();
  let score = 0;
  if (/\.(mp4|webm|mov)(?:[?#]|$)/.test(u)) score += 10;
  if (/video\/tos|douyinvod|googlevideo\.com\/videoplayback|mime=video/.test(u)) score += 8;
  if (/tiktokcdn|tiktokv/.test(u)) score += 5;
  if (/kuaishou|yximgs/.test(u)) score += 5;
  if (/bilibili|hdslb/.test(u)) score += 5;
  if (/youtube|googlevideo/.test(u)) score += 5;
  // Penalize share pages
  if (/share\/video|iesdouyin\.com\/share/.test(u)) score -= 5;
  if (u.includes('?')) score += 1; // params often indicate direct link
  return score;
}

function extractTags(data: any): string[] {
  if (!data || typeof data !== 'object') return [];
  if (Array.isArray(data.tags) && data.tags.length) {
    return normalizeTags(data.tags);
  }
  const detail = findPrimaryDetail(data) || {};
  const allTags: string[] = [];

  const collect = (arr: any[]) => {
    if (!Array.isArray(arr)) return;
    for (const item of arr) {
      if (typeof item === 'string') allTags.push(item);
      else if (item?.name) allTags.push(item.name);
      else if (item?.title) allTags.push(item.title);
      else if (item?.hashtag_name) allTags.push(item.hashtag_name);
    }
  };

  collect(detail.tagList);
  collect(detail.tags);
  collect(detail.hashtags);
  collect(data.tags);
  collect(data.hashtags);
  collect(data.keywords);

  // Also extract from text
  const text = `${extractDesc(data)} ${detail?.desc || ''}`;
  const matches = text.match(/#[^\s#，,。；;]+/g);
  if (matches) allTags.push(...matches);

  return normalizeTags(allTags);
}

function normalizeTags(tags: unknown[]): string[] {
  return Array.from(
    new Set(
      tags
        .filter((tag) => typeof tag === 'string' || typeof tag === 'number')
        .map((tag) => String(tag || '').replace(/^#/, '').replace(/\[话题\]$/g, '').trim())
        .filter((tag) => tag && tag !== '[object Object]')
    )
  );
}

function detectPlatform(data: any): string {
  if (!data || typeof data !== 'object') return '';
  if (data.platform) {
    const map: Record<string, string> = {
      douyin: '抖音',
      kuaishou: '快手',
      xiaohongshu: '小红书',
      tiktok: 'TikTok',
      bilibili: 'B站',
      youtube: 'YouTube',
      instagram: 'Instagram',
      weibo: '微博',
      zhihu: '知乎',
      wechat: '公众号',
    };
    return map[String(data.platform)] || String(data.platform);
  }
  if (data.raw && typeof data.raw === 'object') return detectPlatform(data.raw);
  if (data.aweme_detail || data.aweme_id) return '抖音';
  if (data.itemInfo?.itemStruct?.video || data.itemInfo?.itemStruct?.share_info) return 'TikTok';
  if (data.note || data.noteCard) return '小红书';
  if (data.bvid || data.aid) return 'B站';
  if (data.channel?.id) return 'YouTube';
  if (data.user?.screen_name) return '微博';
  if (data.article || data.mp_article) return '公众号';
  if (data.kuaishou_id || data.ks_user_id) return '快手';
  return '';
}

/* ------------------------------------------------------------------ */
/*  Deep-search helpers                                               */
/* ------------------------------------------------------------------ */

function findVideoUrlsDeep(input: any): string[] {
  const urls: string[] = [];
  const seen = new Set();
  const queue = [input];

  while (queue.length) {
    const item = queue.shift();
    if (!item || seen.has(item)) continue;

    if (typeof item === 'string') {
      if (looksLikeVideoUrl(item)) urls.push(item);
      continue;
    }
    if (typeof item !== 'object') continue;
    seen.add(item);

    // Collect any field that looks like a video URL regardless of type metadata
    const candidates = [
      item.url, item.src, item.video_url, item.play_url, item.download_url,
      item.hd_url, item.sd_url, item.origin_url, item.main_url, item.backup_url,
    ];
    for (const u of candidates) {
      if (typeof u === 'string' && u.startsWith('http') && looksLikeVideoUrl(u)) {
        urls.push(u);
      }
    }

    for (const value of Object.values(item)) {
      queue.push(value);
    }
  }

  return [...new Set(urls)].slice(0, 20);
}

function looksLikeVideoUrl(url: string): boolean {
  if (typeof url !== 'string') return false;
  if (!url.startsWith('http')) return false;
  const u = url.toLowerCase();
  // File extensions
  if (/\.(mp4|webm|mov|m3u8|mpd)(?:[?#]|$)/.test(u)) return true;
  // CDN / platform patterns
  if (/video\/tos|douyinvod|googlevideo\.com\/videoplayback|mime=video/.test(u)) return true;
  if (/tiktokcdn|tiktokv/.test(u)) return true;
  if (/kuaishou|yximgs|ksosvideo/.test(u)) return true;
  if (/bilibili|hdslb/.test(u)) return true;
  if (/youtube|googlevideo/.test(u)) return true;
  if (/xhscdn/.test(u)) return true;
  return false;
}

function cleanTitle(value: string): string {
  const text = String(value || '').trim();
  if (!text) return '';
  return text
    .split(/[#\n\r]/)[0]
    .replace(/^[\s""''']+|[\s""''']+$/g, '')
    .replace(/[，,。；;！!？?]$/, '')
    .slice(0, 100);
}

function stripHtml(html: string): string {
  if (!html) return '';
  if (typeof html !== 'string') return String(html);
  const tmp = document.createElement('div');
  tmp.innerHTML = html;
  return tmp.textContent || tmp.innerText || '';
}
