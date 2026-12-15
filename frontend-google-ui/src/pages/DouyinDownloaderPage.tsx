import { useEffect, useRef, useState, type DragEvent } from "react";
import {
  ArrowLeft,
  Download,
  Loader2,
  Zap,
  CheckCircle2,
  Copy,
  AudioLines,
  FileText,
  AlertCircle,
  Link2,
  Sparkles,
  Trash2,
  Play,
  User,
  Clock,
  X,
  Upload,
  Globe,
  Tag,
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import ModuleQuickNav, { type ModuleId } from "@/src/components/ModuleQuickNav";
import HomeBackButton from "@/src/components/HomeBackButton";
import { BorderBeam } from "@/src/components/LightBeamEffects";
import SiteFooter from "@/src/components/SiteFooter";
import { cn } from "@/src/lib/utils";
import "./copy-transfer.css";
import "./glacier-entry.css";
import {
  downloadDouyinVideoFile,
  directDownloadDouyinVideoFile,
  extractCpLocalTranscript,
  extractCpTranscript,
  extractCpTranscriptStream,
  extractDouyinTranscript,
  extractLocalVideoTranscript,
  getDouyinConfigStatus,
  polishDouyinTranscript,
  resolveCpExtract,
  resolveDouyinDownload,
  type DouyinConfigStatus,
  type DouyinResolveResult,
  type DouyinTranscriptResult,
} from "@/src/lib/douyin";

interface DouyinDownloaderPageProps {
  onBack: () => void;
  onNavigate: (page: ModuleId) => void;
}

interface DiffPart {
  type: 'same' | 'removed' | 'added';
  text: string;
}

interface TranscriptHistoryItem {
  id: string;
  title: string;
  sourceUrl: string;
  videoId: string;
  authorName?: string;
  duration?: number;
  sourceType?: DouyinTranscriptResult['sourceType'];
  transcript: string;
  createdAt: number;
}

const TRANSCRIPT_HISTORY_STORAGE_KEY = 'kelongai.onlineTranscriptHistory';
const MAX_TRANSCRIPT_HISTORY_ITEMS = 20;

function loadTranscriptHistory(): TranscriptHistoryItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(TRANSCRIPT_HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is TranscriptHistoryItem => (
        item &&
        typeof item.id === 'string' &&
        typeof item.transcript === 'string' &&
        typeof item.createdAt === 'number'
      ))
      .slice(0, MAX_TRANSCRIPT_HISTORY_ITEMS);
  } catch {
    return [];
  }
}

function saveTranscriptHistory(items: TranscriptHistoryItem[]) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      TRANSCRIPT_HISTORY_STORAGE_KEY,
      JSON.stringify(items.slice(0, MAX_TRANSCRIPT_HISTORY_ITEMS))
    );
  } catch {
    // ignore storage quota errors
  }
}

function formatHistoryTime(timestamp: number): string {
  const diffMs = Date.now() - timestamp;
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);
  if (diffMins < 1) return '刚刚';
  if (diffMins < 60) return `${diffMins}分钟前`;
  if (diffHours < 24) return `${diffHours}小时前`;
  if (diffDays < 7) return `${diffDays}天前`;
  const date = new Date(timestamp);
  return `${date.getMonth() + 1}月${date.getDate()}日`;
}

function computeTextDiff(oldText: string, newText: string): DiffPart[] {
  const a = oldText;
  const b = newText;
  const m = a.length;
  const n = b.length;

  if (m === 0) return b ? [{ type: 'added', text: b }] : [];
  if (n === 0) return a ? [{ type: 'removed', text: a }] : [];

  const dp: number[][] = Array(m + 1)
    .fill(null)
    .map(() => Array(n + 1).fill(0));

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      if (a[i - 1] === b[j - 1]) {
        dp[i][j] = dp[i - 1][j - 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1]);
      }
    }
  }

  const raw: DiffPart[] = [];
  let i = m;
  let j = n;

  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && a[i - 1] === b[j - 1]) {
      raw.push({ type: 'same', text: a[i - 1] });
      i--;
      j--;
    } else if (j > 0 && (i === 0 || dp[i][j - 1] >= dp[i - 1][j])) {
      raw.push({ type: 'added', text: b[j - 1] });
      j--;
    } else {
      raw.push({ type: 'removed', text: a[i - 1] });
      i--;
    }
  }

  raw.reverse();

  const merged: DiffPart[] = [];
  for (const part of raw) {
    const last = merged[merged.length - 1];
    if (last && last.type === part.type) {
      last.text += part.text;
    } else {
      merged.push({ type: part.type, text: part.text });
    }
  }

  return merged;
}

function formatDuration(seconds: number): string {
  if (!seconds || seconds <= 0) return '';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  if (m > 0) {
    return `${m}分${s > 0 ? `${s}秒` : ''}`;
  }
  return `${s}秒`;
}

function normalizeDisplayTags(tags?: string[]): string[] {
  if (!Array.isArray(tags)) return [];
  return Array.from(
    new Set(
      tags
        .map((tag) => String(tag || '').replace(/^#/, '').trim())
        .filter((tag) => tag && tag !== '[object Object]')
    )
  );
}

function buildVideoStreamUrl(videoUrl: string, result: DouyinResolveResult, asDownload = false): string {
  const params = new URLSearchParams({
    url: videoUrl,
    videoId: result.videoId || '',
    platform: result.platform || 'douyin',
  });
  if (asDownload) params.set('download', '1');
  return `/api/douyin/video-stream?${params.toString()}`;
}

function collectPreviewCandidateUrls(result: DouyinResolveResult): string[] {
  const seen = new Set<string>();
  const urls = [
    result.previewUrl,
    ...(result.videoUrlCandidates || []).map((candidate) => candidate.url),
    ...(result.downloadUrlCandidates || []).map((candidate) => candidate.url),
    ...(result.videoUrls || []),
    result.downloadUrl,
  ];

  return urls.filter((url): url is string => {
    if (!url || !/^https?:\/\//i.test(url) || seen.has(url)) return false;
    seen.add(url);
    return true;
  });
}

async function pickFastestPreviewUrl(result: DouyinResolveResult): Promise<string> {
  const urls = collectPreviewCandidateUrls(result).slice(0, 10);
  if (urls.length <= 1) return urls[0] || '';

  const controllers: AbortController[] = [];
  const probes = urls.map((url) => new Promise<{ url: string; elapsedMs: number }>((resolve, reject) => {
    const controller = new AbortController();
    controllers.push(controller);
    const timeoutId = window.setTimeout(() => {
      controller.abort();
    }, 2800);
    const startedAt = performance.now();

    fetch(buildVideoStreamUrl(url, result), {
      credentials: 'include',
      headers: { Range: 'bytes=0-1023' },
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok && response.status !== 206) {
          throw new Error(`HTTP ${response.status}`);
        }
        await response.arrayBuffer();
        resolve({ url, elapsedMs: performance.now() - startedAt });
      })
      .catch(reject)
      .finally(() => {
        window.clearTimeout(timeoutId);
      });
  }));

  try {
    const fastest = await Promise.any(probes);
    controllers.forEach((controller) => controller.abort());
    return fastest.url;
  } catch {
    return urls[0] || '';
  }
}

async function pickFastestDownloadUrl(result: DouyinResolveResult): Promise<string> {
  const candidates = [
    ...(result.downloadUrlCandidates || []),
    ...(result.videoUrlCandidates || []),
    ...(result.videoUrls || []).map((url) => ({ url })),
    ...(result.downloadUrl ? [{ url: result.downloadUrl, hasAudio: true }] : []),
  ];
  const seen = new Set<string>();
  const urls = candidates
    .filter((candidate) => {
      if (!candidate?.url || !/^https?:\/\//i.test(candidate.url) || seen.has(candidate.url)) return false;
      if (candidate.hasAudio === false) return false;
      seen.add(candidate.url);
      return true;
    })
    .sort((left, right) => Number(right.hasAudio === true) - Number(left.hasAudio === true))
    .slice(0, 8);

  if (urls.length <= 1) return urls[0]?.url || '';

  const controllers: AbortController[] = [];
  const probes = urls.map((candidate) => new Promise<{
    url: string;
    score: number;
  }>((resolve, reject) => {
    const controller = new AbortController();
    controllers.push(controller);
    const timeoutId = window.setTimeout(() => {
      controller.abort();
    }, 3600);
    const startedAt = performance.now();

    fetch(buildVideoStreamUrl(candidate.url, result), {
      credentials: 'include',
      headers: { Range: 'bytes=0-262143' },
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok && response.status !== 206) {
          throw new Error(`HTTP ${response.status}`);
        }
        const contentType = response.headers.get('content-type') || '';
        if (contentType && !/video|octet-stream/i.test(contentType)) {
          throw new Error(`Invalid content-type ${contentType}`);
        }

        const buffer = await response.arrayBuffer();
        if (buffer.byteLength < 1024) {
          throw new Error('响应内容过小');
        }

        const elapsedMs = Math.max(1, performance.now() - startedAt);
        const contentRange = response.headers.get('content-range') || '';
        const contentLength = Number(response.headers.get('content-length') || '0');
        const throughput = buffer.byteLength / elapsedMs;
        let score = throughput;
        if (candidate.hasAudio === true) score += 5000;
        if (response.status === 206 || contentRange) score += 1500;
        if (contentLength > 0) score += 300;
        resolve({ url: candidate.url, score });
      })
      .catch(reject)
      .finally(() => {
        window.clearTimeout(timeoutId);
      });
  }));

  try {
    const results = await Promise.allSettled(probes);
    controllers.forEach((controller) => controller.abort());
    const fulfilled = results
      .filter((item): item is PromiseFulfilledResult<{ url: string; score: number }> => item.status === 'fulfilled')
      .map((item) => item.value)
      .sort((left, right) => right.score - left.score);
    return fulfilled[0]?.url || urls[0]?.url || '';
  } catch {
    return urls[0]?.url || '';
  }
}

function warmPreviewMetadata(videoUrl: string, result: DouyinResolveResult) {
  if (!videoUrl) return;
  const video = document.createElement('video');
  video.preload = 'metadata';
  video.muted = true;
  video.playsInline = true;
  video.style.display = 'none';
  video.src = buildVideoStreamUrl(videoUrl, result);
  video.load();
  document.body.appendChild(video);
  window.setTimeout(() => {
    video.remove();
  }, 45_000);
}

export default function DouyinDownloaderPage({ onBack, onNavigate }: DouyinDownloaderPageProps) {
  const [input, setInput] = useState("");
  const [isResolving, setIsResolving] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [isDirectDownloading, setIsDirectDownloading] = useState(false);
  const [isTranscriptLoading, setIsTranscriptLoading] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<DouyinResolveResult | null>(null);
  const [transcriptResult, setTranscriptResult] = useState<DouyinTranscriptResult | null>(null);
  const [copyStatus, setCopyStatus] = useState<'idle' | 'done' | 'error'>('idle');
  const [configStatus, setConfigStatus] = useState<DouyinConfigStatus | null>(null);
  const [isPolishing, setIsPolishing] = useState(false);
  const [displayTranscript, setDisplayTranscript] = useState('');
  const [originalTranscript, setOriginalTranscript] = useState('');
  const [transcriptLoadingMessage, setTranscriptLoadingMessage] = useState('');
  const [showDiff, setShowDiff] = useState(true);
  const [showVideoPreview, setShowVideoPreview] = useState(false);
  const [fastPreviewUrl, setFastPreviewUrl] = useState('');
  const [fastDownloadUrl, setFastDownloadUrl] = useState('');
  const [isLocalTranscriptLoading, setIsLocalTranscriptLoading] = useState(false);
  const [activeTab, setActiveTab] = useState<'link' | 'local'>('link');
  const [asrEngine, setAsrEngine] = useState<'siliconflow' | 'qwen'>('qwen');
  const [activeMode, setActiveMode] = useState<'menu' | 'copypilot' | 'local' | 'link'>('menu');
  const [localVideoUrl, setLocalVideoUrl] = useState<string>('');
  const [localIsAudio, setLocalIsAudio] = useState(false);
  const [extractStep, setExtractStep] = useState<'idle' | 'resolving' | 'downloading' | 'extracting_audio' | 'transcribing' | 'done' | 'error'>('idle');
  const [transcriptHistory, setTranscriptHistory] = useState<TranscriptHistoryItem[]>(loadTranscriptHistory);
  const [showTranscriptHistory, setShowTranscriptHistory] = useState(false);
  const resultRef = useRef<HTMLDivElement>(null);
  const localVideoInputRef = useRef<HTMLInputElement>(null);
  const previewVideoRef = useRef<HTMLVideoElement>(null);
  const previewProbeIdRef = useRef(0);
  const downloadProbeIdRef = useRef(0);
  const hasResult = !!result || !!transcriptResult || isLocalTranscriptLoading;
  const siliconFlowConfigured = configStatus?.siliconFlowApiKey === true;
  const tikhubConfigured = configStatus?.tikhubApiToken === true;
  const arkApiKeyConfigured = configStatus?.arkApiKey === true;
  const dashscopeConfigured = configStatus?.dashscopeApiKey === true;
  const displayTags = normalizeDisplayTags(result?.tags);
  const previewDirectUrl = fastPreviewUrl || result?.previewUrl || result?.videoUrls?.[0] || result?.downloadUrl || '';
  const previewProxyUrl = result && previewDirectUrl ? buildVideoStreamUrl(previewDirectUrl, result) : '';
  const onlineVideoDurationLabel = formatDuration(Number(result?.duration || transcriptResult?.duration || 0));

  useEffect(() => {
    window.scrollTo({ top: 0, left: 0 });
  }, []);

  useEffect(() => {
    return () => {
      if (localVideoUrl) {
        URL.revokeObjectURL(localVideoUrl);
      }
    };
  }, [localVideoUrl]);

  useEffect(() => {
    if (!showVideoPreview || !previewDirectUrl) return;
    const timer = window.setTimeout(() => {
      const video = previewVideoRef.current;
      if (!video) return;
      video.play().catch(() => {
        video.muted = true;
        video.play().catch(() => {});
      });
    }, 80);
    return () => window.clearTimeout(timer);
  }, [showVideoPreview, previewDirectUrl]);

  useEffect(() => {
    let cancelled = false;

    async function loadConfigStatus() {
      const status = await getDouyinConfigStatus();
      if (!cancelled) {
        setConfigStatus(status);
      }
    }

    loadConfigStatus();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    saveTranscriptHistory(transcriptHistory);
  }, [transcriptHistory]);

  async function handleResolve() {
    const nextInput = input.trim();
    if (!nextInput) {
      setError('请先粘贴抖音链接或整段分享文本。');
      setResult(null);
      setTranscriptResult(null);
      return;
    }

    setIsResolving(true);
    setError('');
    setResult(null);
    setTranscriptResult(null);
    setCopyStatus('idle');

    try {
      const response = await resolveCpExtract(nextInput);
      setResult(response);
      setFastPreviewUrl(response.previewUrl || response.videoUrls?.[0] || response.downloadUrl || '');
      setFastDownloadUrl(response.downloadUrl || response.videoUrls?.[0] || '');

      const previewProbeId = previewProbeIdRef.current + 1;
      previewProbeIdRef.current = previewProbeId;
      void pickFastestPreviewUrl(response).then((fastestUrl) => {
        if (!fastestUrl || previewProbeIdRef.current !== previewProbeId) return;
        setFastPreviewUrl(fastestUrl);
        warmPreviewMetadata(fastestUrl, response);
      });

      const downloadProbeId = downloadProbeIdRef.current + 1;
      downloadProbeIdRef.current = downloadProbeId;
      void pickFastestDownloadUrl(response).then((fastestUrl) => {
        if (!fastestUrl || downloadProbeIdRef.current !== downloadProbeId) return;
        setFastDownloadUrl(fastestUrl);
      });

      setTimeout(() => {
        resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 300);
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : '抖音视频解析失败，请稍后重试。');
    } finally {
      setIsResolving(false);
    }
  }

  function addTranscriptHistoryItem(transcript: DouyinTranscriptResult, sourceUrl: string, sourceResult?: DouyinResolveResult | null) {
    const text = String(transcript.transcript || '').trim();
    if (!text) return;

    const videoId = transcript.videoId || sourceResult?.videoId || sourceUrl || Date.now().toString(36);
    const sourceType = transcript.sourceType || sourceResult?.sourceType || 'universal';
    const nextItem: TranscriptHistoryItem = {
      id: `${videoId}_${Date.now().toString(36)}`,
      title: transcript.title || sourceResult?.title || '未命名视频',
      sourceUrl,
      videoId,
      authorName: transcript.authorName || sourceResult?.authorName || '',
      duration: transcript.duration || sourceResult?.duration || 0,
      sourceType,
      transcript: text,
      createdAt: Date.now(),
    };

    setTranscriptHistory((previous) => {
      const withoutSameVideo = previous.filter((item) => item.videoId !== videoId || item.sourceUrl !== sourceUrl);
      return [nextItem, ...withoutSameVideo].slice(0, MAX_TRANSCRIPT_HISTORY_ITEMS);
    });
  }

  function openTranscriptHistoryItem(item: TranscriptHistoryItem) {
    const restored: DouyinTranscriptResult = {
      ok: true,
      transcriptOk: true,
      videoId: item.videoId,
      title: item.title,
      downloadUrl: '',
      authorName: item.authorName,
      normalizedUrl: item.sourceUrl,
      sourceType: item.sourceType || 'universal',
      transcript: item.transcript,
      duration: item.duration,
    };

    setTranscriptResult(restored);
    setDisplayTranscript(item.transcript);
    setOriginalTranscript(item.transcript);
    setResult((previous) => previous || {
      ok: true,
      mode: 'stable',
      videoId: item.videoId,
      title: item.title,
      downloadUrl: '',
      authorName: item.authorName,
      duration: item.duration,
      normalizedUrl: item.sourceUrl,
      sourceType: item.sourceType || 'universal',
      videoData: null,
    });
    setCopyStatus('idle');
    setShowDiff(true);
    setShowTranscriptHistory(false);
    setActiveMode(item.sourceType === 'local_upload' ? 'local' : 'link');
    window.setTimeout(() => {
      resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 120);
  }

  function deleteTranscriptHistoryItem(id: string) {
    setTranscriptHistory((previous) => previous.filter((item) => item.id !== id));
  }

  async function handleExtractTranscript() {
    const nextInput = input.trim();
    if (!nextInput) {
      setError('请先粘贴抖音链接或整段分享文本。');
      return;
    }

    setIsTranscriptLoading(true);
    setError('');
    setTranscriptResult(null);
    setCopyStatus('idle');
    setDisplayTranscript('');
    setOriginalTranscript('');
    setTranscriptLoadingMessage('正在准备视频音频...');

    try {
      const transcriptOptions = {
        sourceData: result?.videoData || null,
        videoUrl: fastDownloadUrl || result?.downloadUrl || fastPreviewUrl || result?.previewUrl || '',
        videoUrls: result ? collectPreviewCandidateUrls(result).slice(0, 8) : [],
        downloadUrlCandidates: result?.downloadUrlCandidates || result?.videoUrlCandidates || [],
      };
      let response: DouyinTranscriptResult;

      try {
        response = await extractCpTranscriptStream(nextInput, {
          ...transcriptOptions,
          onStatus: (message) => {
            if (message) setTranscriptLoadingMessage(message);
          },
          onDelta: (text) => {
            setDisplayTranscript(text);
            setOriginalTranscript(text);
          },
        });
      } catch (streamError) {
        console.warn('[douyin transcript] stream failed, fallback to non-stream:', streamError);
        setTranscriptLoadingMessage('流式转写不稳定，正在切换稳妥模式...');
        response = await extractCpTranscript(nextInput, transcriptOptions);
      }

      const normalizedTranscriptResult: DouyinTranscriptResult = response.transcriptOk
        ? response
        : {
            ...response,
            transcriptError: response.transcriptError?.trim() || '视频文案提取失败，请重新解析，重新提取逐字稿。',
          };

      setTranscriptResult(normalizedTranscriptResult);
      setDisplayTranscript(normalizedTranscriptResult.transcript);
      setOriginalTranscript(normalizedTranscriptResult.transcript);
      if (normalizedTranscriptResult.transcriptOk) {
        addTranscriptHistoryItem(normalizedTranscriptResult, nextInput, result);
      }

      if (!result) {
        setResult({
          ok: true,
          mode: 'stable',
          videoId: normalizedTranscriptResult.videoId,
          title: normalizedTranscriptResult.title,
          downloadUrl: normalizedTranscriptResult.downloadUrl,
          downloadUrlCandidates: normalizedTranscriptResult.downloadUrlCandidates,
          authorName: normalizedTranscriptResult.authorName,
          normalizedUrl: normalizedTranscriptResult.normalizedUrl,
          sourceType: normalizedTranscriptResult.sourceType,
          caption: '',
          fallbackCaption: normalizedTranscriptResult.fallbackCaption,
          fallbackCaptionSource: normalizedTranscriptResult.fallbackCaptionSource,
          videoData: null,
          resolveStrategy: normalizedTranscriptResult.resolveStrategy,
        });
      }
    } catch (submitError) {
      setTranscriptResult(null);
      setDisplayTranscript('');
      setOriginalTranscript('');
      setError(submitError instanceof Error ? submitError.message : '视频文案提取失败，请重新解析，重新提取逐字稿。');
    } finally {
      setIsTranscriptLoading(false);
      setTranscriptLoadingMessage('');
    }
  }

  async function runOneClickExtractAttempt(nextInput: string, attemptNumber: number) {
    setExtractStep('resolving');
    setTranscriptLoadingMessage(attemptNumber > 1 ? '第一次提取失败，正在自动重试解析...' : '正在解析视频信息...');

    const resolveResponse = await resolveCpExtract(nextInput);
    setResult(resolveResponse);
    setFastPreviewUrl(resolveResponse.previewUrl || resolveResponse.videoUrls?.[0] || resolveResponse.downloadUrl || '');
    setFastDownloadUrl(resolveResponse.downloadUrl || resolveResponse.videoUrls?.[0] || '');

    setExtractStep('downloading');
    setTranscriptLoadingMessage(attemptNumber > 1 ? '正在重试下载视频并提取音频...' : '正在下载视频并提取音频...');

    const transcriptOptions = {
      sourceData: resolveResponse.videoData || null,
      videoUrl: resolveResponse.downloadUrl || resolveResponse.previewUrl || '',
      videoUrls: collectPreviewCandidateUrls(resolveResponse).slice(0, 8),
      downloadUrlCandidates: resolveResponse.downloadUrlCandidates || resolveResponse.videoUrlCandidates || [],
    };

    let response: DouyinTranscriptResult;

    try {
      response = await extractCpTranscriptStream(nextInput, {
        ...transcriptOptions,
        onStatus: (message, stage) => {
          if (message) {
            setTranscriptLoadingMessage(attemptNumber > 1 ? `自动重试中：${message}` : message);
            if (stage === 'download') setExtractStep('downloading');
            else if (stage === 'extract_audio') setExtractStep('extracting_audio');
            else if (stage === 'asr') setExtractStep('transcribing');
          }
        },
        onDelta: (text) => {
          setDisplayTranscript(text);
          setOriginalTranscript(text);
        },
      });
    } catch (streamError) {
      console.warn('[douyin transcript] stream failed, fallback to non-stream:', streamError);
      setExtractStep('transcribing');
      setTranscriptLoadingMessage(attemptNumber > 1 ? '自动重试中：正在切换稳妥模式...' : '流式转写不稳定，正在切换稳妥模式...');
      response = await extractCpTranscript(nextInput, transcriptOptions);
    }

    return response.transcriptOk
      ? response
      : {
          ...response,
          transcriptError: response.transcriptError?.trim() || '视频文案提取失败，请重新解析，重新提取逐字稿。',
        };
  }

  async function handleOneClickExtract() {
    const nextInput = input.trim();
    if (!nextInput) {
      setError('请先粘贴视频链接或整段分享文本。');
      return;
    }

    setIsResolving(true);
    setIsTranscriptLoading(true);
    setError('');
    setResult(null);
    setTranscriptResult(null);
    setCopyStatus('idle');
    setDisplayTranscript('');
    setOriginalTranscript('');
    setExtractStep('resolving');
    setTranscriptLoadingMessage('正在解析视频信息...');

    try {
      let normalizedTranscriptResult: DouyinTranscriptResult;
      try {
        normalizedTranscriptResult = await runOneClickExtractAttempt(nextInput, 1);
        if (!normalizedTranscriptResult.transcriptOk) {
          throw new Error(normalizedTranscriptResult.transcriptError || '视频文案提取失败');
        }
      } catch (firstError) {
        console.warn('[douyin transcript] first one-click attempt failed, retrying once:', firstError);
        setTranscriptResult(null);
        setDisplayTranscript('');
        setOriginalTranscript('');
        normalizedTranscriptResult = await runOneClickExtractAttempt(nextInput, 2);
      }

      setTranscriptResult(normalizedTranscriptResult);
      setDisplayTranscript(normalizedTranscriptResult.transcript);
      setOriginalTranscript(normalizedTranscriptResult.transcript);
      if (normalizedTranscriptResult.transcriptOk) {
        addTranscriptHistoryItem(normalizedTranscriptResult, nextInput);
      }
      setExtractStep('done');

      setTimeout(() => {
        resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 300);
    } catch (submitError) {
      setExtractStep('error');
      setError(submitError instanceof Error ? submitError.message : '操作失败，请稍后重试。');
    } finally {
      setIsResolving(false);
      setIsTranscriptLoading(false);
      setTranscriptLoadingMessage('');
    }
  }

  async function handleExtractLocalTranscript(file: File) {
    setIsLocalTranscriptLoading(true);
    setError('');
    setTranscriptResult(null);
    setCopyStatus('idle');
    setDisplayTranscript('');
    setOriginalTranscript('');
    setTranscriptLoadingMessage('');
    setIsPolishing(false);
    setShowDiff(true);

    try {
      const response = await extractCpLocalTranscript(file);
      const normalizedTranscriptResult: DouyinTranscriptResult = response.transcriptOk
        ? response
        : {
            ...response,
            transcriptError: response.transcriptError?.trim() || '本地音视频文案提取失败，请重新上传文件。',
          };

      setTranscriptResult(normalizedTranscriptResult);
      setDisplayTranscript(normalizedTranscriptResult.transcript);
      setOriginalTranscript(normalizedTranscriptResult.transcript);
      if (normalizedTranscriptResult.transcriptOk) {
        addTranscriptHistoryItem(normalizedTranscriptResult, file.name);
      }
      setTimeout(() => {
        resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 300);
    } catch (submitError) {
      setTranscriptResult(null);
      setDisplayTranscript('');
      setOriginalTranscript('');
      setError(submitError instanceof Error ? submitError.message : '本地音视频文案提取失败，请重新上传文件。');
    } finally {
      setIsLocalTranscriptLoading(false);
    }
  }

  const [isDraggingLocal, setIsDraggingLocal] = useState(false);
  const [copiedHistoryId, setCopiedHistoryId] = useState<string | null>(null);

  function processLocalFile(file: File) {
    const isSupportedAudio = /\.(mp3|wav)$/i.test(file.name)
      && (!file.type || file.type.startsWith('audio/') || file.type === 'application/octet-stream');
    if (!file.type.startsWith('video/') && !isSupportedAudio) {
      setError('请选择视频、MP3 或 WAV 音频文件');
      return;
    }
    const url = URL.createObjectURL(file);
    setLocalVideoUrl(url);
    setLocalIsAudio(isSupportedAudio);
    void handleExtractLocalTranscript(file);
  }

  function handleLocalVideoSelect(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    processLocalFile(file);
    if (localVideoInputRef.current) {
      localVideoInputRef.current.value = '';
    }
  }

  function handleLocalDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setIsDraggingLocal(false);
    if (isLocalTranscriptLoading) return;
    const file = event.dataTransfer.files?.[0];
    if (file) processLocalFile(file);
  }

  async function handlePolishTranscript() {
    const rawTranscript = transcriptResult?.transcript?.trim();

    if (!rawTranscript) {
      setError('缺少原始文案，无法校对');
      return;
    }

    setIsPolishing(true);
    setError('');

    try {
      const polished = await polishDouyinTranscript({
        originalTranscript: rawTranscript,
        onDelta: (text) => setDisplayTranscript(text),
      });
      setDisplayTranscript(polished);
    } catch (err) {
      setError(err instanceof Error ? err.message : '文案校对失败');
      setDisplayTranscript(originalTranscript);
    } finally {
      setIsPolishing(false);
    }
  }

  function handleRestoreOriginal() {
    setDisplayTranscript(originalTranscript);
  }

  async function handleDownloadVideo() {
    if (!result?.downloadUrl) {
      setError('当前没有可下载的视频地址，请先解析视频。');
      return;
    }

    setIsDownloading(true);
    setError('');

    // eslint-disable-next-line no-console
    console.log('[douyin download] handleDownloadVideo called', {
      videoId: result.videoId,
      downloadUrl: result.downloadUrl,
      candidateCount: result.downloadUrlCandidates?.length || 0,
    });

    try {
      await downloadDouyinVideoFile({
        videoId: result.videoId,
        downloadUrl: fastDownloadUrl || result.downloadUrl,
        downloadUrlCandidates: result.downloadUrlCandidates,
        videoUrls: result.videoUrls,
        platform: result.platform,
      });
    } catch (downloadError) {
      // eslint-disable-next-line no-console
      console.error('[douyin download] handleDownloadVideo error:', downloadError);
      setError(downloadError instanceof Error ? downloadError.message : '视频下载失败，请稍后重试。');
    } finally {
      setIsDownloading(false);
    }
  }

  async function handleDirectDownloadVideo() {
    if (!result?.downloadUrl) {
      setError('当前没有可下载的视频地址，请先解析视频。');
      return;
    }

    setIsDirectDownloading(true);
    setError('');

    // eslint-disable-next-line no-console
    console.log('[douyin download] handleDirectDownloadVideo called', {
      videoId: result.videoId,
      downloadUrl: result.downloadUrl,
    });

    try {
      await directDownloadDouyinVideoFile({
        videoId: result.videoId,
        downloadUrl: fastDownloadUrl || result.downloadUrl,
        downloadUrlCandidates: result.downloadUrlCandidates,
        videoUrls: result.videoUrls,
        platform: result.platform,
      });
    } catch (downloadError) {
      // eslint-disable-next-line no-console
      console.error('[douyin download] handleDirectDownloadVideo error:', downloadError);
      setError(downloadError instanceof Error ? downloadError.message : '极速下载失败，请尝试兼容下载。');
    } finally {
      setIsDirectDownloading(false);
    }
  }

  async function handleCopyTranscript() {
    const transcript = displayTranscript.trim() || transcriptResult?.transcript?.trim() || '';
    if (!transcript) {
      setCopyStatus('error');
      return;
    }

    try {
      await navigator.clipboard.writeText(transcript);
      setCopyStatus('done');
      window.setTimeout(() => setCopyStatus('idle'), 1600);
    } catch {
      setCopyStatus('error');
    }
  }

  function resetAll() {
    setInput('');
    setError('');
    setResult(null);
    setTranscriptResult(null);
    setCopyStatus('idle');
    setDisplayTranscript('');
    setOriginalTranscript('');
    setTranscriptLoadingMessage('');
    setIsPolishing(false);
    setShowDiff(true);
    setShowVideoPreview(false);
    setFastPreviewUrl('');
    setFastDownloadUrl('');
    setExtractStep('idle');
    previewProbeIdRef.current += 1;
    downloadProbeIdRef.current += 1;
    if (localVideoUrl) {
      URL.revokeObjectURL(localVideoUrl);
      setLocalVideoUrl('');
    }
    setLocalIsAudio(false);
  }

  function switchTab(tab: 'link' | 'local') {
    if (tab === activeTab) return;
    setActiveTab(tab);
    resetAll();
  }

  function renderTranscriptCard() {
    const isOnline = activeMode === 'link';
    const charCount = (displayTranscript || transcriptResult?.transcript || '').replace(/\s/g, '').length;
    return (
      <div className="flex h-full flex-col overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04),0_8px_24px_-12px_rgba(79,70,229,0.08)]">
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <span
              className={cn(
                'flex size-9 shrink-0 items-center justify-center rounded-xl text-white shadow-xs',
                isOnline
                  ? 'bg-gradient-to-br from-indigo-600 to-violet-600 shadow-indigo-500/30'
                  : 'bg-gradient-to-br from-emerald-600 to-teal-600 shadow-emerald-500/30'
              )}
            >
              <AudioLines className="size-4" />
            </span>
            <h2 className="text-sm font-semibold text-slate-900">
              {isOnline ? '在线视频文案' : '本地音视频文案'}
            </h2>
          </div>
          {isOnline && onlineVideoDurationLabel && (
            <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-slate-200/80 bg-slate-50 px-3 py-1 text-xs font-medium text-slate-600 tabular-nums">
              <Clock className="size-3.5 text-slate-400" />
              <span className="font-semibold text-indigo-600">{onlineVideoDurationLabel}</span>
            </span>
          )}
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5 sm:p-6">
          <AnimatePresence mode="wait">
            {isTranscriptLoading ? (
              <motion.div
                key="loading-online"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="relative space-y-4 overflow-hidden rounded-xl border border-indigo-200/80 bg-gradient-to-br from-indigo-50/55 via-white to-violet-50/45 p-4 shadow-[0_4px_16px_-8px_rgba(79,70,229,0.18)]"
              >
                <div className="copy-transfer-scan pointer-events-none absolute inset-y-0 left-0 w-1/2 bg-gradient-to-r from-transparent via-indigo-200/35 to-transparent" />
                <div className="relative space-y-3">
                  <div className="flex items-center gap-3">
                    <span className="flex size-8 shrink-0 items-end justify-center gap-[2.5px] rounded-lg bg-gradient-to-br from-indigo-50 to-violet-50 pb-2 ring-1 ring-indigo-200/60">
                      <span className="ai-wave-bar h-3 w-[2.5px] rounded-full bg-indigo-500" />
                      <span className="ai-wave-bar h-3.5 w-[2.5px] rounded-full bg-violet-500" />
                      <span className="ai-wave-bar h-2.5 w-[2.5px] rounded-full bg-indigo-500" />
                      <span className="ai-wave-bar h-3.5 w-[2.5px] rounded-full bg-cyan-500" />
                    </span>
                    <span className="text-xs font-semibold text-slate-900">
                      {transcriptLoadingMessage || '正在提取音频并转写文案…'}
                    </span>
                  </div>

                  <div className="grid grid-cols-4 gap-1.5">
                    {[
                      { key: 'resolving', label: '解析视频' },
                      { key: 'downloading', label: '下载视频' },
                      { key: 'extracting_audio', label: '提取音频' },
                      { key: 'transcribing', label: 'ASR转写' },
                    ].map((step) => {
                      const stepOrder = ['idle', 'resolving', 'downloading', 'extracting_audio', 'transcribing', 'done', 'error'];
                      const currentIndex = stepOrder.indexOf(extractStep);
                      const stepIndex = stepOrder.indexOf(step.key);
                      const isCompleted = currentIndex > stepIndex;
                      const isActive = extractStep === step.key;
                      return (
                        <div
                          key={step.key}
                          className={cn(
                            'rounded-lg border px-2 py-1 text-center text-[11px] font-medium transition-colors',
                            isCompleted
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                              : isActive
                                ? 'border-indigo-300 bg-white text-indigo-700 shadow-2xs'
                                : 'border-slate-200/70 bg-white/60 text-slate-400'
                          )}
                        >
                          {isCompleted ? '✓ ' : ''}
                          {step.label}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {displayTranscript && (
                  <div className="relative space-y-2">
                    <span className="inline-flex rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-medium text-indigo-700 tabular-nums">
                      已实时转写 {displayTranscript.replace(/\s/g, '').length} 字
                    </span>
                    <div className="max-h-72 overflow-y-auto whitespace-pre-wrap break-words rounded-xl border border-indigo-100/80 bg-white p-4 text-sm leading-7 text-slate-800">
                      {displayTranscript}
                    </div>
                  </div>
                )}
              </motion.div>
            ) : isLocalTranscriptLoading ? (
              <motion.div
                key="loading-local"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="relative overflow-hidden rounded-xl border border-emerald-200/80 bg-gradient-to-br from-emerald-50/55 via-white to-teal-50/45 p-4 shadow-[0_4px_16px_-8px_rgba(16,185,129,0.18)]"
              >
                <div className="copy-transfer-scan pointer-events-none absolute inset-y-0 left-0 w-1/2 bg-gradient-to-r from-transparent via-emerald-200/35 to-transparent" />
                <div className="relative flex items-center gap-3">
                  <span className="flex size-8 shrink-0 items-end justify-center gap-[2.5px] rounded-lg bg-gradient-to-br from-emerald-50 to-teal-50 pb-2 ring-1 ring-emerald-200/60">
                    <span className="ai-wave-bar h-3 w-[2.5px] rounded-full bg-emerald-500" />
                    <span className="ai-wave-bar h-3.5 w-[2.5px] rounded-full bg-teal-500" />
                    <span className="ai-wave-bar h-2.5 w-[2.5px] rounded-full bg-emerald-500" />
                    <span className="ai-wave-bar h-3.5 w-[2.5px] rounded-full bg-cyan-500" />
                  </span>
                  <span className="text-xs font-semibold text-slate-900">正在提取本地音视频逐字稿…</span>
                </div>
              </motion.div>
            ) : transcriptResult?.transcriptOk ? (
              <motion.div
                key="success"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200/70 tabular-nums">
                      <CheckCircle2 className="size-3.5" />
                      共 {charCount} 字
                    </span>
                    {Number(transcriptResult.transcriptSegments || 0) > 1 && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-600 tabular-nums">
                        {transcriptResult.transcriptSegments} 段音频
                      </span>
                    )}
                    {displayTranscript !== originalTranscript && originalTranscript && (
                      <span className="rounded-full bg-indigo-50 px-2.5 py-1 text-[11px] font-medium text-indigo-700 ring-1 ring-indigo-200/70">
                        已 AI 校对
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {displayTranscript !== originalTranscript && originalTranscript && (
                      <>
                        <button
                          type="button"
                          onClick={() => setShowDiff((v) => !v)}
                          className="inline-flex h-8 cursor-pointer items-center rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50"
                        >
                          {showDiff ? '隐藏改动' : '对比改动'}
                        </button>
                        <button
                          type="button"
                          onClick={handleRestoreOriginal}
                          className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50"
                        >
                          <ArrowLeft className="size-3" />
                          恢复原文
                        </button>
                      </>
                    )}

                    <button
                      type="button"
                      disabled={isPolishing}
                      onClick={handlePolishTranscript}
                      className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50/70 px-3 text-xs font-semibold text-indigo-700 transition-colors hover:bg-indigo-100/80 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {isPolishing ? (
                        <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" />
                      ) : (
                        <Sparkles className="size-3.5" />
                      )}
                      {isPolishing ? '校对中…' : 'AI 校对'}
                    </button>

                    <button
                      type="button"
                      onClick={handleCopyTranscript}
                      className={cn(
                        'inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold transition-all',
                        copyStatus === 'done'
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-900 text-white hover:bg-slate-800'
                      )}
                    >
                      {copyStatus === 'done' ? <CheckCircle2 className="size-3.5" /> : <Copy className="size-3.5" />}
                      {copyStatus === 'done' ? '已复制' : '复制文案'}
                    </button>
                  </div>
                </div>

                <div className="min-h-[300px] max-h-[580px] overflow-y-auto whitespace-pre-wrap break-words rounded-xl border border-slate-200/80 bg-slate-50/50 p-5 text-[15px] leading-7 text-slate-800">
                  {showDiff && !isPolishing && displayTranscript !== originalTranscript && originalTranscript ? (
                    <span className="leading-7">
                      {computeTextDiff(originalTranscript, displayTranscript).map((part, idx) => {
                        if (part.type === 'removed') {
                          return (
                            <span key={idx} className="rounded bg-rose-100 px-0.5 text-rose-700 line-through decoration-rose-400">
                              {part.text}
                            </span>
                          );
                        }
                        if (part.type === 'added') {
                          return (
                            <span key={idx} className="rounded bg-emerald-100 px-0.5 font-medium text-emerald-700">
                              {part.text}
                            </span>
                          );
                        }
                        return <span key={idx}>{part.text}</span>;
                      })}
                    </span>
                  ) : (
                    displayTranscript || transcriptResult.transcript
                  )}
                </div>
              </motion.div>
            ) : transcriptResult && !transcriptResult.transcriptOk ? (
              <motion.div
                key="error"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-3.5 text-xs text-amber-900"
              >
                <div className="flex items-center gap-2 font-semibold">
                  <AlertCircle className="size-4 text-amber-600" />
                  文案提取失败
                </div>
                <div className="mt-1 leading-5 text-amber-800/80">{transcriptResult.transcriptError || '请稍后重试。'}</div>
              </motion.div>
            ) : (
              <motion.div
                key="empty"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="flex min-h-[260px] flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/40 px-4 py-10 text-center"
              >
                <span className="flex size-10 items-center justify-center rounded-xl bg-slate-100 text-slate-400">
                  <FileText className="size-4.5" strokeWidth={1.6} />
                </span>
                <p className="mt-2.5 text-xs font-medium text-slate-500">提取结果将显示在这里</p>
              </motion.div>
            )}
          </AnimatePresence>
          {copyStatus === 'error' && (
            <div className="text-xs font-medium text-rose-600">当前没有可复制的文案。</div>
          )}
        </div>
      </div>
    );
  }

  const videoParserTools = [
    {
      id: 'download' as const,
      tone: 'blue' as const,
      title: '在线视频下载',
      icon: Download,
      surface: 'border-[#b8d3e2] bg-[#dfedf5] hover:bg-[#d5e7f1]',
      iconColor: 'bg-[#b4d5e6] text-[#275872]',
      titleColor: 'text-[#2c5267]',
      beamFrom: '#165cd4',
      beamTo: '#62b8ff',
      onClick: () => window.open('https://copy.aiqichao.xyz', '_blank', 'noopener,noreferrer'),
    },
    {
      id: 'link' as const,
      tone: 'purple' as const,
      title: '在线文案提取',
      icon: Link2,
      surface: 'border-[#cfc1df] bg-[#ece5f4] hover:bg-[#e5daef]',
      iconColor: 'bg-[#cdb9df] text-[#50396d]',
      titleColor: 'text-[#55436a]',
      beamFrom: '#6b46c1',
      beamTo: '#b694f8',
      onClick: () => setActiveMode('link'),
    },
    {
      id: 'local' as const,
      tone: 'teal' as const,
      title: '本地文案提取',
      icon: Upload,
      surface: 'border-[#b1d3ca] bg-[#dceee9] hover:bg-[#d1e7e0]',
      iconColor: 'bg-[#afd8cb] text-[#235d4e]',
      titleColor: 'text-[#25594d]',
      beamFrom: '#0b838a',
      beamTo: '#5ed6d8',
      onClick: () => setActiveMode('local'),
    },
  ];

  if (activeMode === 'menu') {
    return (
      <div className="glacier-entry-page min-h-screen bg-[#f7f8f6] text-[#253630]">
        <header className="glacier-entry-toolbar sticky top-0 z-30 flex min-h-14 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 bg-white/90 px-4 py-2 backdrop-blur-md md:px-6">
          <div className="flex min-w-0 flex-wrap items-center gap-2.5">
            <HomeBackButton onClick={onBack} />
            <ModuleQuickNav current="douyin" onNavigate={onNavigate} className="glacier-nav" />
          </div>
        </header>

        <main className="mx-auto w-full max-w-[62rem] px-4 pb-20 pt-14 sm:px-6 sm:pt-20 lg:pt-24">
          <motion.h1
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, ease: 'easeOut' }}
            className="glacier-entry-heading mb-8 border-b border-[#dbe4df] pb-5 text-[29px] font-semibold tracking-[-0.025em] text-[#213d34] sm:mb-9 sm:text-[32px]"
          >
            视频解析
          </motion.h1>

          <motion.div
            className="grid gap-3.5 sm:grid-cols-3"
            initial="hidden"
            animate="visible"
            variants={{
              hidden: { opacity: 0 },
              visible: {
                opacity: 1,
                transition: { staggerChildren: 0.08, delayChildren: 0.1 },
              },
            }}
          >
            {videoParserTools.map((tool) => {
              const Icon = tool.icon;
              return (
                <motion.button
                  key={tool.id}
                  type="button"
                  data-tone={tool.tone}
                  onClick={tool.onClick}
                  variants={{
                    hidden: { opacity: 0, y: 44, scale: 0.92, filter: 'blur(10px)' },
                    visible: {
                      opacity: 1,
                      y: 0,
                      scale: 1,
                      filter: 'blur(0px)',
                      transition: { type: 'spring', stiffness: 100, damping: 18, mass: 0.8 },
                    },
                  }}
                  whileHover={{
                    y: -6,
                    scale: 1.02,
                    transition: { type: 'spring', stiffness: 300, damping: 20 },
                  }}
                  whileTap={{ scale: 0.985 }}
                  className={`glacier-entry-card group relative flex min-h-[164px] cursor-pointer flex-col items-start justify-between overflow-hidden rounded-[14px] border p-5 text-left shadow-[0_8px_18px_-14px_rgba(29,57,48,0.35)] transition-[background-color,border-color,box-shadow] duration-200 hover:shadow-[0_16px_28px_-18px_rgba(29,57,48,0.35)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1565be] focus-visible:ring-offset-2 sm:min-h-[180px] sm:p-6 ${tool.surface}`}
                >
                  <BorderBeam
                    colorFrom={tool.beamFrom}
                    colorTo={tool.beamTo}
                    borderWidth={1.75}
                    duration={3}
                    className="motion-reduce:hidden"
                  />
                  <span className={`glacier-entry-icon flex size-12 items-center justify-center rounded-[11px] ${tool.iconColor}`}>
                    <Icon className="size-[22px]" strokeWidth={1.75} aria-hidden="true" />
                  </span>
                  <span className={`glacier-entry-title text-[18px] font-semibold tracking-[-0.018em] ${tool.titleColor}`}>
                    {tool.title}
                  </span>
                </motion.button>
              );
            })}
          </motion.div>
        </main>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#f7f8fc] bg-[radial-gradient(ellipse_75%_40%_at_50%_-10%,rgba(99,102,241,0.09),transparent)] text-slate-900">
      {/* Header（对齐创意创作子页面顶栏 + 胶囊子导航） */}
      <header className="sticky top-0 z-30 flex min-h-14 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 bg-white/90 px-4 py-2 backdrop-blur-md md:px-6">
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <HomeBackButton onClick={() => setActiveMode('menu')} />
          <ModuleQuickNav current="douyin" onNavigate={onNavigate} />
          <div className="flex max-w-full shrink-0 items-center gap-0.5 overflow-x-auto rounded-full border border-slate-200 bg-slate-100/80 p-0.5">
            <button
              type="button"
              onClick={() => window.open('https://copy.aiqichao.xyz', '_blank', 'noopener,noreferrer')}
              className="flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs font-bold text-slate-500 transition-all hover:text-slate-700"
            >
              <Download className="size-3.5" />
              在线视频下载
            </button>
            <button
              type="button"
              onClick={() => setActiveMode('link')}
              className={cn(
                'flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs font-bold transition-all',
                activeMode === 'link' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'
              )}
            >
              <Link2 className="size-3.5" />
              在线文案提取
            </button>
            <button
              type="button"
              onClick={() => setActiveMode('local')}
              className={cn(
                'flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs font-bold transition-all',
                activeMode === 'local' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'
              )}
            >
              <Upload className="size-3.5" />
              本地文案提取
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col space-y-5 px-4 pb-20 pt-6 md:px-6">
        {/* 错误提示 */}
        <AnimatePresence>
          {error && (
            <motion.div
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              role="alert"
              className="flex items-start justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50/85 px-4 py-3 text-xs font-medium text-rose-800"
            >
              <div className="flex items-start gap-2">
                <AlertCircle className="mt-0.5 size-4 shrink-0 text-rose-600" />
                <span className="leading-5">{error}</span>
              </div>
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

        {/* 工作区 */}
        <AnimatePresence mode="wait">

          {activeMode === 'local' && (
            <motion.div
              key="local"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.22 }}
              className="grid w-full items-start gap-5 lg:grid-cols-[370px_1fr]"
            >
              {/* 左侧：本地上传区 */}
              <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04),0_8px_24px_-12px_rgba(16,185,129,0.08)]">
                {/* 顶栏：返回 + 一键切换在线/本地 */}
                <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
                  <button
                    type="button"
                    onClick={() => setActiveMode('menu')}
                    className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50"
                  >
                    <ArrowLeft className="size-3.5" />
                    返回
                  </button>
                  <div className="inline-flex rounded-lg bg-slate-100/90 p-0.5">
                    <button
                      type="button"
                      onClick={() => setActiveMode('link')}
                      className="cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium text-slate-500 transition-colors hover:text-slate-800"
                    >
                      在线提取
                    </button>
                    <button
                      type="button"
                      className="cursor-default rounded-md bg-white px-2.5 py-1 text-xs font-semibold text-emerald-700 shadow-2xs"
                    >
                      本地提取
                    </button>
                  </div>
                </div>

                {/* ASR 引擎选择 + 上传区 */}
                <div className="space-y-4 p-5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-500">识别引擎</span>
                    <div className="inline-flex rounded-lg bg-slate-100/90 p-0.5">
                      <button
                        type="button"
                        onClick={() => setAsrEngine('qwen')}
                        className={cn(
                          'cursor-pointer rounded-md px-2.5 py-1 text-[11px] font-medium transition-all',
                          asrEngine === 'qwen'
                            ? 'bg-white text-indigo-700 shadow-2xs'
                            : 'text-slate-500 hover:text-slate-800'
                        )}
                      >
                        千问 ASR
                      </button>
                      <button
                        type="button"
                        onClick={() => setAsrEngine('siliconflow')}
                        className={cn(
                          'cursor-pointer rounded-md px-2.5 py-1 text-[11px] font-medium transition-all',
                          asrEngine === 'siliconflow'
                            ? 'bg-white text-emerald-700 shadow-2xs'
                            : 'text-slate-500 hover:text-slate-800'
                        )}
                      >
                        SenseVoice（免费）
                      </button>
                    </div>
                  </div>

                  <div
                    onDragOver={(event) => {
                      event.preventDefault();
                      if (!isLocalTranscriptLoading) setIsDraggingLocal(true);
                    }}
                    onDragLeave={() => setIsDraggingLocal(false)}
                    onDrop={handleLocalDrop}
                    className={cn(
                      'flex flex-col items-center justify-center rounded-xl border border-dashed p-6 text-center transition-all',
                      isDraggingLocal
                        ? 'border-emerald-500 bg-emerald-50/70 shadow-inner'
                        : 'border-emerald-200/90 bg-gradient-to-b from-emerald-50/35 to-white hover:border-emerald-400'
                    )}
                  >
                    <span className="flex size-11 items-center justify-center rounded-xl border border-emerald-100 bg-white text-emerald-600 shadow-2xs">
                      <Upload className="size-5" />
                    </span>
                    <p className="mt-3 text-sm font-medium text-slate-800">点击或拖拽上传视频 / 音频</p>
                    <p className="mt-1 text-xs text-slate-400">MP4 / MOV / MP3 / WAV</p>
                    <input
                      ref={localVideoInputRef}
                      type="file"
                      accept="video/*,.mp3,.wav,audio/mpeg,audio/wav,audio/x-wav"
                      onChange={handleLocalVideoSelect}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={isLocalTranscriptLoading}
                      onClick={() => localVideoInputRef.current?.click()}
                      className="mt-4 inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-5 text-xs font-semibold text-white shadow-[0_6px_16px_-6px_rgba(16,185,129,0.5)] transition-all hover:from-emerald-500 hover:to-teal-500 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {isLocalTranscriptLoading ? (
                        <>
                          <Loader2 className="size-4 animate-spin motion-reduce:animate-none" />
                          提取中…
                        </>
                      ) : (
                        <>
                          <Upload className="size-4" />
                          选择文件
                        </>
                      )}
                    </button>
                  </div>

                  {localVideoUrl && (localIsAudio ? (
                    <audio src={localVideoUrl} controls className="w-full" />
                  ) : (
                    <video
                      src={localVideoUrl}
                      controls
                      className="max-h-44 w-full rounded-xl bg-slate-950 object-contain"
                      playsInline
                    />
                  ))}

                  <button
                    type="button"
                    onClick={() => setShowTranscriptHistory(true)}
                    className="flex w-full cursor-pointer items-center justify-between rounded-xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5 text-left transition-colors hover:border-emerald-200 hover:bg-emerald-50/40"
                  >
                    <span className="flex items-center gap-2.5">
                      <span className="flex size-8 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600">
                        <FileText className="size-4" />
                      </span>
                      <span className="text-xs font-semibold text-slate-800">提取历史</span>
                    </span>
                    <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-600 ring-1 ring-slate-200/70 tabular-nums">
                      {transcriptHistory.length}
                    </span>
                  </button>
                </div>
              </div>

              {/* 右侧：文案结果 */}
              {renderTranscriptCard()}
            </motion.div>
          )}

          {activeMode === 'link' && (
            <motion.div
              key="link"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.22 }}
              className="grid w-full items-start gap-5 lg:grid-cols-[370px_1fr]"
            >
              {/* 左侧：在线链接输入区 */}
              <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04),0_8px_24px_-12px_rgba(79,70,229,0.08)]">
                {/* 顶栏：返回 + 一键切换在线/本地 */}
                <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
                  <button
                    type="button"
                    onClick={() => setActiveMode('menu')}
                    className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50"
                  >
                    <ArrowLeft className="size-3.5" />
                    返回
                  </button>
                  <div className="inline-flex rounded-lg bg-slate-100/90 p-0.5">
                    <button
                      type="button"
                      className="cursor-default rounded-md bg-white px-2.5 py-1 text-xs font-semibold text-indigo-700 shadow-2xs"
                    >
                      在线提取
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveMode('local')}
                      className="cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium text-slate-500 transition-colors hover:text-slate-800"
                    >
                      本地提取
                    </button>
                  </div>
                </div>

                {/* 内容区 */}
                <div className="space-y-4 p-5">
                  <div className="relative rounded-xl border border-slate-200 bg-slate-50/40 transition-all focus-within:border-indigo-500 focus-within:bg-white focus-within:ring-2 focus-within:ring-indigo-500/20">
                    <textarea
                      value={input}
                      onChange={(event) => setInput(event.target.value)}
                      onKeyDown={(event) => {
                        if ((event.metaKey || event.ctrlKey) && event.key === 'Enter' && input.trim() && !isResolving && !isTranscriptLoading) {
                          void handleOneClickExtract();
                        }
                      }}
                      placeholder="粘贴抖音、快手或视频号链接…"
                      rows={3}
                      className="min-h-[88px] w-full resize-none rounded-xl border-0 bg-transparent p-3.5 pr-9 text-sm leading-6 text-slate-800 outline-none placeholder:text-slate-400"
                    />
                    {input && (
                      <button
                        type="button"
                        onClick={() => setInput('')}
                        className="absolute right-2.5 top-2.5 flex size-6 cursor-pointer items-center justify-center rounded-full bg-slate-100 text-slate-400 transition-colors hover:bg-slate-200 hover:text-slate-600"
                        title="清空输入"
                      >
                        <X className="size-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      disabled={isResolving || isTranscriptLoading}
                      onClick={handleOneClickExtract}
                      className="flex h-10 flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 text-xs font-semibold text-white shadow-[0_6px_16px_-6px_rgba(79,70,229,0.55)] transition-all hover:from-indigo-500 hover:to-violet-500 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {isResolving || isTranscriptLoading ? (
                        <>
                          <Loader2 className="size-4 animate-spin motion-reduce:animate-none" />
                          {extractStep === 'resolving' ? '正在解析…' : '正在提取文案…'}
                        </>
                      ) : (
                        <>
                          <AudioLines className="size-4" />
                          一键提取文案
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={resetAll}
                      disabled={isResolving || isTranscriptLoading}
                      className="h-10 cursor-pointer rounded-xl border border-slate-200 bg-white px-4 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      清空
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowTranscriptHistory(true)}
                    className="flex w-full cursor-pointer items-center justify-between rounded-xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5 text-left transition-colors hover:border-indigo-200 hover:bg-indigo-50/40"
                  >
                    <span className="flex items-center gap-2.5">
                      <span className="flex size-8 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
                        <FileText className="size-4" />
                      </span>
                      <span className="text-xs font-semibold text-slate-800">提取历史</span>
                    </span>
                    <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-600 ring-1 ring-slate-200/70 tabular-nums">
                      {transcriptHistory.length}
                    </span>
                  </button>
                </div>
              </div>

              {/* 右侧：文案结果 */}
              {renderTranscriptCard()}
            </motion.div>
          )}
        </AnimatePresence>

        {/* 提取历史弹窗 */}
        {showTranscriptHistory && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-xs"
            onClick={() => setShowTranscriptHistory(false)}
          >
            <div
              className="flex max-h-[82vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xl"
              onClick={(event) => event.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
                <div className="flex items-center gap-2.5">
                  <span className="flex size-8 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
                    <FileText className="size-4" />
                  </span>
                  <h3 className="text-sm font-semibold text-slate-900">近 20 条提取历史</h3>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-500 tabular-nums">
                    {transcriptHistory.length}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowTranscriptHistory(false)}
                  className="flex size-8 cursor-pointer items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
                  aria-label="关闭历史记录"
                >
                  <X className="size-4" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-5">
                {transcriptHistory.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-4 py-12 text-center text-xs text-slate-400">
                    暂无提取历史
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {transcriptHistory.map((item) => {
                      const durationLabel = formatDuration(Number(item.duration || 0));
                      const charCount = item.transcript.replace(/\s/g, '').length;
                      const isLocalHistory = item.sourceType === 'local_upload';
                      return (
                        <div
                          key={item.id}
                          className="group cursor-pointer rounded-xl border border-slate-200/80 bg-white p-4 transition-all hover:border-indigo-200 hover:bg-indigo-50/25"
                          onClick={() => openTranscriptHistoryItem(item)}
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-sm font-semibold text-slate-900">
                                {item.title || '未命名视频'}
                              </div>
                              <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-400 tabular-nums">
                                <span
                                  className={cn(
                                    'rounded-full px-2 py-0.5 text-[10px] font-medium',
                                    isLocalHistory ? 'bg-emerald-50 text-emerald-700' : 'bg-indigo-50 text-indigo-700'
                                  )}
                                >
                                  {isLocalHistory ? '本地音视频' : '在线视频'}
                                </span>
                                {item.authorName && <span>{item.authorName}</span>}
                                {durationLabel && (
                                  <span className="inline-flex items-center gap-1 text-indigo-600">
                                    <Clock className="size-3" />
                                    {durationLabel}
                                  </span>
                                )}
                                <span>{formatHistoryTime(item.createdAt)}</span>
                                <span>{charCount} 字</span>
                              </div>
                            </div>
                            <div className="flex shrink-0 items-center gap-1">
                              <button
                                type="button"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  void navigator.clipboard.writeText(item.transcript);
                                  setCopiedHistoryId(item.id);
                                  window.setTimeout(() => setCopiedHistoryId((prev) => (prev === item.id ? null : prev)), 1600);
                                }}
                                className={cn(
                                  'flex size-8 cursor-pointer items-center justify-center rounded-lg transition-colors',
                                  copiedHistoryId === item.id
                                    ? 'bg-emerald-50 text-emerald-600'
                                    : 'text-slate-400 hover:bg-slate-100 hover:text-indigo-600'
                                )}
                                title="复制逐字稿"
                              >
                                {copiedHistoryId === item.id ? <CheckCircle2 className="size-3.5" /> : <Copy className="size-3.5" />}
                              </button>
                              <button
                                type="button"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  deleteTranscriptHistoryItem(item.id);
                                }}
                                className="flex size-8 cursor-pointer items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600"
                                title="删除记录"
                              >
                                <Trash2 className="size-3.5" />
                              </button>
                            </div>
                          </div>
                          <p className="mt-2.5 line-clamp-3 whitespace-pre-wrap text-xs leading-6 text-slate-600">
                            {item.transcript}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </main>

      {/* 视频预览弹窗 */}
      {showVideoPreview && result && previewDirectUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={() => {
            setShowVideoPreview(false);
          }}
        >
          <div
            className="relative max-h-[78vh] max-w-[92vw] overflow-hidden rounded-3xl shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => {
                setShowVideoPreview(false);
              }}
              className="absolute right-2 top-2 z-10 flex size-8 items-center justify-center rounded-full bg-black/40 text-white/80 backdrop-blur-sm transition-colors hover:bg-black/60 hover:text-white"
            >
              <X className="size-4" />
            </button>
            <video
              ref={previewVideoRef}
              key={previewProxyUrl || previewDirectUrl}
              src={previewProxyUrl || previewDirectUrl}
              controls
              autoPlay
              preload="metadata"
              className="max-h-[78vh] max-w-[92vw] bg-black"
              playsInline
              onCanPlay={(event) => {
                event.currentTarget.play().catch(() => {});
              }}
              onError={(e) => {
                const videoEl = e.currentTarget;
                const currentSrc = videoEl.currentSrc || '';
                if (currentSrc.includes('/api/') && previewDirectUrl) {
                  videoEl.src = previewDirectUrl;
                  videoEl.load();
                  videoEl.play().catch(() => {});
                } else {
                  alert('视频加载失败，可能是链接已过期，请重新解析后再试');
                  setShowVideoPreview(false);
                }
              }}
            />
          </div>
        </div>
      )}

      <SiteFooter className="px-6 pb-6 pt-2" />
    </div>
  );
}
