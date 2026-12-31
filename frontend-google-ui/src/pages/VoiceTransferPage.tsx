import { loadPersistent, savePersistent } from '../lib/taskRecovery';
import { createCopyId } from '../lib/copyBatch';
import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AudioLines,
  CheckCircle2,
  Download,
  FileAudio,
  Film,
  Link2,
  LoaderCircle,
  Play,
  RefreshCw,
  Scissors,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Users,
  Volume2,
  WandSparkles,
  X,
} from 'lucide-react';
import HomeBackButton from '@/src/components/HomeBackButton';
import { type ModuleId } from '@/src/components/ModuleQuickNav';
import ModuleTopBar from '@/src/components/ModuleTopBar';
import CreativeSubNav from '@/src/components/CreativeSubNav';
import { BorderBeam } from '@/src/components/LightBeamEffects';
import VoiceConnecting from '../components/VoiceConnecting';
import './copy-transfer.css';
import './voice-transfer.css';
import { resolveCpExtract, type DouyinDownloadCandidate, type DouyinResolveResult } from '@/src/lib/douyin';
import { usageSession } from '@/src/lib/usageTelemetry';
import { cn } from '@/src/lib/utils';

interface VoiceTransferPageProps {
  onBack: () => void;
  onNavigate: (page: ModuleId) => void;
  onSwitchToVideo: () => void;
  onSwitchToClip: () => void;
  onSwitchToCopy: () => void;
  onSwitchToCopyTransfer?: () => void;
}

interface UploadedSource {
  sourceId: string;
  fileName: string;
  url: string;
  size: number;
  durationSeconds: number;
  hasVideo: boolean;
  defaultStartSeconds: number;
  defaultEndSeconds: number;
  sourceType?: 'local' | 'online';
}

interface DetectedSpeaker {
  speakerId: string | number;
  label: string;
  vocalId: string;
  vocalUrl: string;
  durationSeconds: number;
  sampleText: string;
}

interface SeparatedVocal {
  vocalId: string;
  vocalUrl: string;
  vocalFingerprint: string;
  durationSeconds: number;
  startSeconds: number;
  endSeconds: number;
  scene: SeparationScene;
  speakers: DetectedSpeaker[];
  requiresSpeakerSelection: boolean;
  cached: boolean;
  elapsedMs?: number;
  musicId?: string;
  musicUrl?: string;
  musicDurationSeconds?: number;
}

type BgmLevel = 'soft' | 'standard' | 'strong';

interface GeneratedResult {
  audioUrl: string;
  fileName: string;
  size: number;
  durationSeconds: number;
  reusedVoice: boolean;
  speakerLabel: string;
  textSnapshot: string;
  elapsedMs?: number;
  ttsId?: string;
  musicId?: string;
  bgmApplied?: boolean;
  bgmLevel?: BgmLevel;
  bgmSkippedReason?: string;
}

type SourceInputMode = 'link' | 'upload';
type OnlineLoadStage = 'parsing' | 'downloading' | 'checking' | 'loading';
interface OnlineLoadProgress {
  stage: OnlineLoadStage;
  percent: number;
  message: string;
}

type SeparationScene = 'Narrate' | 'Audio';
type PipelineStage = 'idle' | 'separating' | 'synthesizing';

const MAX_SLICE_SECONDS = 30;
const MIN_SLICE_SECONDS = 1;
const MAX_TEXT_LENGTH = 2000;

function formatSeconds(value: number): string {
  const safe = Math.max(0, Number.isFinite(value) ? value : 0);
  const mins = Math.floor(safe / 60);
  const secs = safe - mins * 60;
  return `${String(mins).padStart(2, '0')}:${secs.toFixed(1).padStart(4, '0')}`;
}

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatElapsedDuration(ms?: number): string {
  if (!Number.isFinite(ms) || !ms || ms < 0) return '';
  const totalSeconds = ms / 1000;
  if (totalSeconds < 60) {
    return `${totalSeconds.toFixed(1)} 秒`;
  }
  const mins = Math.floor(totalSeconds / 60);
  const secs = Math.round(totalSeconds % 60);
  return secs > 0 ? `${mins} 分 ${secs} 秒` : `${mins} 分钟`;
}

function collectOnlineVideoCandidates(result: DouyinResolveResult) {
  const seen = new Set<string>();
  const candidates: DouyinDownloadCandidate[] = [];
  const add = (value: string | DouyinDownloadCandidate | undefined, source = 'voice-transfer') => {
    const url = typeof value === 'string' ? value : value?.url;
    if (!url || seen.has(url)) return;
    seen.add(url);
    candidates.push(typeof value === 'string' ? { url, source } : value);
  };
  add(result.downloadUrl, 'downloadUrl');
  for (const candidate of result.downloadUrlCandidates || []) add(candidate);
  for (const candidate of result.videoUrlCandidates || []) add(candidate);
  add(result.previewUrl, 'previewUrl');
  for (const url of result.videoUrls || []) add(url, 'videoUrls');
  return candidates;
}

async function readApiError(response: Response, fallback: string): Promise<string> {
  try {
    const data = await response.json();
    if (typeof data?.error === 'string' && data.error.trim()) return data.error.trim();
    if (typeof data?.message === 'string' && data.message.trim()) return data.message.trim();
  } catch {}
  return fallback;
}

const VOICE_KEY = 'voice-work-v1';
const VOICE_TTL_MS = 24 * 60 * 60 * 1000;
type VoiceAttempt = { id:string; speakerLabel:string; textSnapshot:string; startedAt:number };
interface VoiceWork {
  source: UploadedSource; startSeconds:number; endSeconds:number; scene: SeparationScene;
  vocal:SeparatedVocal|null; selectedSpeakerVocalId:string; confirmedSpeakerVocalId:string;
  text:string; result:GeneratedResult|null; separationId?:string;
  output?:VoiceAttempt; expires:number;
  restoreBgm?:boolean; bgmLevel?:BgmLevel;
  autoGenerateAfterSeparate?:boolean;
}

export default function VoiceTransferPage({
  onBack,
  onNavigate,
  onSwitchToVideo,
  onSwitchToClip,
  onSwitchToCopy,
  onSwitchToCopyTransfer,
}: VoiceTransferPageProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const mediaPreviewRef = useRef<HTMLMediaElement | null>(null);
  const [saved] = useState(()=>loadPersistent<VoiceWork>(VOICE_KEY));
  const [expires,setExpires] = useState(saved?.expires || 0);
  const [separationId,setSeparationId] = useState(saved?.separationId);
  const [synthesisPhase, setSynthesisPhase] = useState('正在准备音色');
  const [output,setOutput] = useState(saved?.output);
  const workflowIdRef = useRef<string>(crypto.randomUUID());

  const [sourceMode, setSourceMode] = useState<SourceInputMode>('link');
  const [linkInput, setLinkInput] = useState('');
  const [onlineLoading, setOnlineLoading] = useState(false);
  const [onlineProgress, setOnlineProgress] = useState<OnlineLoadProgress | null>(null);
  const [onlineElapsedSeconds, setOnlineElapsedSeconds] = useState(0);

  const [source, setSource] = useState<UploadedSource | null>(saved?.source ?? null);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [draggingFile, setDraggingFile] = useState(false);

  const [startSeconds, setStartSeconds] = useState(saved?.startSeconds ?? 0);
  const [endSeconds, setEndSeconds] = useState(saved?.endSeconds ?? 15);
  const [scene, setScene] = useState<SeparationScene>(saved?.scene ?? 'Narrate');
  const [previewingRange, setPreviewingRange] = useState(false);

  const [vocal, setVocal] = useState<SeparatedVocal | null>(saved?.vocal ?? null);
  const [selectedSpeakerVocalId, setSelectedSpeakerVocalId] = useState(saved?.selectedSpeakerVocalId ?? '');
  const [confirmedSpeakerVocalId, setConfirmedSpeakerVocalId] = useState(saved?.confirmedSpeakerVocalId ?? '');
  const [pendingGenerateAfterConfirm, setPendingGenerateAfterConfirm] = useState(saved?.autoGenerateAfterSeparate ?? false);

  const [text, setText] = useState(saved?.text ?? '');
  const [restoreBgm, setRestoreBgm] = useState(saved?.restoreBgm ?? false);
  const [bgmLevel, setBgmLevel] = useState<BgmLevel>(saved?.bgmLevel ?? 'standard');
  const [remixing, setRemixing] = useState(false);
  const [stage, setStage] = useState<PipelineStage>('idle');
  const [stageStartedAt, setStageStartedAt] = useState(Date.now());
  const [stageNow, setStageNow] = useState(Date.now());
  const [separationProgress, setSeparationProgress] = useState({ stage: '准备音频', percent: 5 });
  const [result, setResult] = useState<GeneratedResult | null>(saved?.result ?? null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(()=>{
    const ttl = Math.max(60_000, (expires || Date.now() + VOICE_TTL_MS) - Date.now());
    savePersistent(VOICE_KEY, source ? {source,startSeconds,endSeconds,scene,vocal,selectedSpeakerVocalId,
      confirmedSpeakerVocalId,text,result,separationId,output,expires: expires || Date.now() + VOICE_TTL_MS,
      restoreBgm,bgmLevel,autoGenerateAfterSeparate:pendingGenerateAfterConfirm} : null, ttl);
  },[source,startSeconds,endSeconds,scene,vocal,selectedSpeakerVocalId,confirmedSpeakerVocalId,text,result,separationId,output,expires,restoreBgm,bgmLevel,pendingGenerateAfterConfirm]);

  useEffect(() => {
    if (!onlineLoading) return;
    const timer = window.setInterval(() => {
      setOnlineElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [onlineLoading]);

  const isPipelineRunning = stage !== 'idle';

  useEffect(() => {
    if (!isPipelineRunning) return;
    const start = Date.now();
    setStageStartedAt(start);
    setStageNow(start);
    const timer = window.setInterval(() => setStageNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [isPipelineRunning]);

  // Refresh or reopening tab restores prior task progress automatically until manually reset.
  useEffect(()=>{
    const controller = new AbortController();
    if (saved?.separationId) {
      void (async () => {
        const extracted = await runSeparateVocal(saved.separationId, controller.signal);
        if (controller.signal.aborted || !extracted) return;
        if (saved.autoGenerateAfterSeparate && saved.text?.trim()) {
          if (extracted.requiresSpeakerSelection) {
            setPendingGenerateAfterConfirm(true);
            setNotice(`检测到 ${extracted.speakers.length} 种音色！请先在左侧试听并确认音色后生成 MP3。`);
          } else {
            setPendingGenerateAfterConfirm(false);
            const singleSpeaker = extracted.speakers[0];
            await runSynthesizeWithVocal(
              singleSpeaker?.vocalId || extracted.vocalId,
              singleSpeaker?.label || '音色 1',
              saved.text.trim(),
              undefined,
              extracted.musicId
            );
          }
        }
      })();
    } else if (saved?.output) {
      void checkOutput(saved.output, controller.signal);
    }
    return ()=>controller.abort();
  },[]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(''), 3500);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const isBusy = onlineLoading || uploadProgress !== null || stage !== 'idle';
  const roundedStart = Math.round(startSeconds * 10) / 10;
  const roundedEnd = Math.round(endSeconds * 10) / 10;
  const selectedDuration = Math.max(0, Math.round((roundedEnd - roundedStart) * 10) / 10);

  const vocalMatchesCurrentSelection = Boolean(
    vocal &&
      source &&
      Math.abs(vocal.startSeconds - roundedStart) < 0.05 &&
      Math.abs(vocal.endSeconds - roundedEnd) < 0.05 &&
      vocal.scene === scene
  );

  const activeSpeakers = vocalMatchesCurrentSelection && vocal ? vocal.speakers : [];
  const hasMultipleSpeakers = activeSpeakers.length > 1;
  const selectedSpeaker = activeSpeakers.find((sp) => sp.vocalId === selectedSpeakerVocalId) || activeSpeakers[0] || null;
  const confirmedSpeaker = activeSpeakers.find((sp) => sp.vocalId === confirmedSpeakerVocalId) || null;
  const needsSpeakerConfirmation = Boolean(vocalMatchesCurrentSelection && hasMultipleSpeakers && !confirmedSpeaker);

  function cleanupRemote(oldSource?: UploadedSource | null, oldVocal?: SeparatedVocal | null) {
    if (!oldSource && !oldVocal) return;
    const vocalIds = [
      oldVocal?.vocalId,
      ...(oldVocal?.speakers.map((sp) => sp.vocalId) || []),
    ].filter(Boolean);
    void fetch('/api/voice-transfer/cleanup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        sourceId: oldSource?.sourceId,
        vocalIds,
      }),
    }).catch(() => {});
  }

  function stopRangePreview() {
    const player = mediaPreviewRef.current;
    if (player && !player.paused) player.pause();
    setPreviewingRange(false);
  }

  function activateSource(nextSource: UploadedSource, prevSource?: UploadedSource | null, prevVocal?: SeparatedVocal | null) {
    cleanupRemote(prevSource, prevVocal);
    setExpires(Date.now()+VOICE_TTL_MS);
    setOutput(undefined); setSeparationId(undefined);
    setSource(nextSource);
    setStartSeconds(nextSource.defaultStartSeconds);
    setEndSeconds(nextSource.defaultEndSeconds);
    setVocal(null);
    setSelectedSpeakerVocalId('');
    setConfirmedSpeakerVocalId('');
    setPendingGenerateAfterConfirm(false);
    setResult(null);
    setError('');
    setNotice('');
  }

  function handleUploadFile(file: File) {
    if (!file) return;
    setError('');
    setNotice('');
    stopRangePreview();
    const prevSource = source;
    const prevVocal = vocal;

    setUploadProgress(1);
    workflowIdRef.current = crypto.randomUUID();
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', '/api/voice-transfer/source');
    xhr.withCredentials = true;
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
    xhr.setRequestHeader('X-File-Name', encodeURIComponent(file.name || 'source-media'));
    xhr.setRequestHeader('X-Usage-Session', usageSession());
    xhr.setRequestHeader('X-Usage-Workflow', workflowIdRef.current);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        setUploadProgress(Math.max(1, Math.min(99, Math.round((event.loaded / event.total) * 100))));
      }
    };

    xhr.onload = () => {
      setUploadProgress(null);
      let payload: any = null;
      try {
        payload = JSON.parse(xhr.responseText || '{}');
      } catch {}
      if (xhr.status < 200 || xhr.status >= 300 || !payload?.ok) {
        setError(payload?.error || '素材上传失败，请检查文件格式后重试');
        return;
      }
      const duration = Number(payload.durationSeconds || 0);
      activateSource(
        {
          sourceId: String(payload.sourceId),
          fileName: String(payload.fileName || file.name),
          url: String(payload.url),
          size: Number(payload.size || file.size),
          durationSeconds: duration,
          hasVideo: Boolean(payload.hasVideo),
          defaultStartSeconds: Number(payload.defaultStartSeconds || 0),
          defaultEndSeconds: Number(payload.defaultEndSeconds || Math.min(15, duration)),
          sourceType: 'local',
        },
        prevSource,
        prevVocal
      );
    };

    xhr.onerror = () => {
      setUploadProgress(null);
      setError('上传过程中网络中断，请重试');
    };

    xhr.send(file);
  }

  async function parseAndLoadOnlineVideo() {
    const input = linkInput.trim();
    if (!input) {
      setError('请先粘贴视频链接或完整分享文字。');
      return;
    }
    setOnlineLoading(true);
    setOnlineElapsedSeconds(0);
    setOnlineProgress({ stage: 'parsing', percent: 4, message: '正在识别平台并解析视频地址…' });
    setError('');
    setNotice('');
    stopRangePreview();
    const prevSource = source;
    const prevVocal = vocal;

    try {
      const parsed = await resolveCpExtract(input);
      const candidates = collectOnlineVideoCandidates(parsed);
      if (candidates.length === 0) throw new Error('没有解析到可用视频，请改用本地上传。');
      setOnlineProgress({ stage: 'downloading', percent: 25, message: '链接解析成功，正在下载视频…' });

      const response = await fetch('/api/clips/import-url-stream', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          downloadUrl: candidates[0]?.url,
          downloadUrlCandidates: candidates,
          videoUrls: parsed.videoUrls || [],
          title: parsed.title || `${parsed.authorName || '在线'}视频`,
          sourceUrl: parsed.sourceUrl || input,
          platform: parsed.platform || '',
        }),
      });
      if (!response.ok) throw new Error(await readApiError(response, '在线视频载入失败'));
      if (!response.body) throw new Error('浏览器无法读取载入进度，请刷新后重试。');

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let imported: any = null;

      const handleEvent = (event: any) => {
        if (event?.type === 'error') throw new Error(String(event.message || '在线视频载入失败'));
        if (event?.type === 'done' && event.source) {
          imported = event.source;
          setOnlineProgress({ stage: 'loading', percent: 100, message: '视频已载入，准备提取音色…' });
          return;
        }
        if (event?.type !== 'progress') return;
        const progressStage: OnlineLoadStage =
          event.stage === 'checking' ? 'checking' : event.stage === 'loading' ? 'loading' : 'downloading';
        setOnlineProgress((current) => ({
          stage: progressStage,
          percent: Math.max(
            current?.percent || 0,
            Math.max(0, Math.min(99, Number(event.percent) || (progressStage === 'checking' ? 84 : 25)))
          ),
          message: String(event.message || '正在载入视频…'),
        }));
      };

      while (true) {
        const { done, value } = await reader.read();
        buffer += decoder.decode(value || new Uint8Array(), { stream: !done });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';
        for (const line of lines) if (line.trim()) handleEvent(JSON.parse(line));
        if (done) break;
      }
      if (buffer.trim()) handleEvent(JSON.parse(buffer));
      if (!imported?.sourceId) throw new Error('视频载入未完成，请重试或改用本地上传。');

      const duration = Number(imported.durationSeconds || 0);
      activateSource(
        {
          sourceId: String(imported.sourceId),
          fileName: String(imported.fileName || parsed.title || '在线视频.mp4'),
          url: String(imported.url),
          size: Number(imported.size || 0),
          durationSeconds: duration,
          hasVideo: true,
          defaultStartSeconds: 0,
          defaultEndSeconds: Math.round(Math.min(15, duration) * 10) / 10,
          sourceType: 'online',
        },
        prevSource,
        prevVocal
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '视频解析失败，请重试或改用本地上传。');
    } finally {
      setOnlineLoading(false);
    }
  }

  function handleStartChange(nextValue: number) {
    if (!source) return;
    const maxStart = Math.max(0, source.durationSeconds - MIN_SLICE_SECONDS);
    const clampedStart = Math.max(0, Math.min(maxStart, Math.round(nextValue * 10) / 10));
    let nextEnd = endSeconds;
    if (nextEnd - clampedStart < MIN_SLICE_SECONDS) {
      nextEnd = Math.min(source.durationSeconds, clampedStart + MIN_SLICE_SECONDS);
    } else if (nextEnd - clampedStart > MAX_SLICE_SECONDS) {
      nextEnd = Math.min(source.durationSeconds, clampedStart + MAX_SLICE_SECONDS);
    }
    setStartSeconds(clampedStart);
    setEndSeconds(Math.round(nextEnd * 10) / 10);
  }

  function handleEndChange(nextValue: number) {
    if (!source) return;
    const clampedEnd = Math.max(MIN_SLICE_SECONDS, Math.min(source.durationSeconds, Math.round(nextValue * 10) / 10));
    let nextStart = startSeconds;
    if (clampedEnd - nextStart < MIN_SLICE_SECONDS) {
      nextStart = Math.max(0, clampedEnd - MIN_SLICE_SECONDS);
    } else if (clampedEnd - nextStart > MAX_SLICE_SECONDS) {
      nextStart = Math.max(0, clampedEnd - MAX_SLICE_SECONDS);
    }
    setStartSeconds(Math.round(nextStart * 10) / 10);
    setEndSeconds(clampedEnd);
  }

  function toggleRangePreview() {
    const player = mediaPreviewRef.current;
    if (!player || !source) return;
    if (previewingRange && !player.paused) {
      stopRangePreview();
      return;
    }
    player.currentTime = roundedStart;
    setPreviewingRange(true);
    void player.play().catch(() => {
      setPreviewingRange(false);
    });
  }

  function handleMediaTimeUpdate() {
    const player = mediaPreviewRef.current;
    if (!player || !previewingRange) return;
    if (player.currentTime >= roundedEnd - 0.05) {
      player.pause();
      setPreviewingRange(false);
    }
  }

  const failedSeparation = useRef('');
  async function runSeparateVocal(resumeId?:string,signal?:AbortSignal): Promise<SeparatedVocal | null> {
    if (!source) {
      setError('请先解析在线视频链接或上传本地视频/音频');
      return null;
    }
    setError('');
    setNotice('');
    setStage('separating');
    setSeparationProgress({ stage: '准备音频', percent: 5 });
    const separationKey = JSON.stringify([source.sourceId, roundedStart, roundedEnd, scene]);
    const separateStartedAt = Date.now();
    try {
      let jobId = resumeId;
      if (!jobId) {
        const operationId = createCopyId().replaceAll('-','');
        setSeparationId(operationId);
        const response = await fetch('/api/voice-transfer/separate', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Usage-Workflow': workflowIdRef.current,
            ...(failedSeparation.current === separationKey ? { 'X-Usage-Retry': 'manual' } : {}),
          },
          credentials: 'include',
          body: JSON.stringify({
            operationId, sourceId: source.sourceId,
            startSeconds: roundedStart,
            endSeconds: roundedEnd,
            scene,
            restoreBgm,
          }),
        });
        if (!response.ok) {
          if (response.status < 500) setSeparationId(undefined);
          throw new Error(await readApiError(response, '人声与 BGM 分离失败，请重试'));
        }
        const submitted = await response.json();
        if (!submitted.jobId) throw new Error('未能创建分离任务，请重试');
        jobId = String(submitted.jobId);
        setSeparationId(jobId);
      }
      let data: any;
      let connectionFailures = 0;
      const deadline = Date.now() + 10 * 60 * 1000;
      while (Date.now() < deadline) {
        await new Promise((resolve) => window.setTimeout(resolve, 2000));
        if (signal?.aborted) return null;
        try {
          const poll = await fetch(`/api/voice-transfer/separation-job/${encodeURIComponent(jobId)}`, { credentials: 'include',signal });
          if (!poll.ok) throw new Error(await readApiError(poll, '查询分离进度失败'));
          const job = await poll.json();
          connectionFailures = 0;
          setSeparationProgress({ stage: String(job.stage || '正在分离'), percent: Number(job.percent) || 0 });
          if (job.status === 'failed') { data = job; break; }
          if (job.status === 'completed') { data = job.result; break; }
        } catch (pollError) {
          if (++connectionFailures < 5) {
            setSeparationProgress((current) => ({ ...current, stage: '连接短暂中断，正在恢复进度' }));
            continue;
          }
          throw pollError;
        }
      }
      if (signal?.aborted) return null;
      if (data && data.errorCode !== 'JOB_INTERRUPTED') setSeparationId(undefined);
      if (data?.status === 'failed') {
        failedSeparation.current = separationKey;
        throw new Error(data.error || '人声与 BGM 分离失败');
      }
      if (data?.vocalId) failedSeparation.current = '';
      if (!data?.vocalId) throw new Error('分离任务等待超时，请重新提取音色');
      const speakers: DetectedSpeaker[] = Array.isArray(data.speakers) && data.speakers.length > 0
        ? data.speakers.map((sp: any, idx: number) => ({
            speakerId: sp.speakerId ?? idx,
            label: String(sp.label || `音色 ${idx + 1}`),
            vocalId: String(sp.vocalId || data.vocalId),
            vocalUrl: String(sp.vocalUrl || data.vocalUrl),
            durationSeconds: Number(sp.durationSeconds || 0),
            sampleText: String(sp.sampleText || ''),
          }))
        : [
            {
              speakerId: 0,
              label: '音色 1',
              vocalId: String(data.vocalId),
              vocalUrl: String(data.vocalUrl),
              durationSeconds: Number(data.durationSeconds || 0),
              sampleText: '',
            },
          ];

      const requiresSpeakerSelection = Boolean(data.requiresSpeakerSelection && speakers.length > 1);
      const extracted: SeparatedVocal = {
        vocalId: String(data.vocalId),
        vocalUrl: String(data.vocalUrl),
        vocalFingerprint: String(data.vocalFingerprint || ''),
        durationSeconds: Number(data.durationSeconds || 0),
        startSeconds: Number(data.startSeconds ?? roundedStart),
        endSeconds: Number(data.endSeconds ?? roundedEnd),
        scene: (data.scene === 'Audio' ? 'Audio' : 'Narrate') as SeparationScene,
        speakers,
        requiresSpeakerSelection,
        cached: Boolean(data.cached),
        elapsedMs: Math.max(0, Date.now() - separateStartedAt),
        musicId: data.musicId ? String(data.musicId) : undefined,
        musicUrl: data.musicUrl ? String(data.musicUrl) : undefined,
        musicDurationSeconds: Number(data.musicDurationSeconds || 0),
      };
      setVocal(extracted);
      setSelectedSpeakerVocalId(speakers[0].vocalId);
      setConfirmedSpeakerVocalId(requiresSpeakerSelection ? '' : speakers[0].vocalId);
      if (data.retried) setNotice('分离服务短暂波动，已自动重试成功。');
      return extracted;
    } catch (caught) {
      if (!signal?.aborted) setError(caught instanceof Error ? caught.message : '人声与 BGM 分离失败');
      return null;
    } finally {
      if (!signal?.aborted) setStage('idle');
    }
  }

  function finishOutput(data: GeneratedResult, {speakerLabel,textSnapshot:trimmedText,startedAt}:VoiceAttempt) {
    setOutput(undefined);
    setResult({
      audioUrl: String(data.audioUrl),
      fileName: String(data.fileName || '音色转移.mp3'),
      size: Number(data.size || 0),
      durationSeconds: Number(data.durationSeconds || 0),
      reusedVoice: Boolean(data.reusedVoice),
      speakerLabel,
      textSnapshot: trimmedText,
      elapsedMs: Math.max(0, Date.now() - startedAt),
      ttsId: data.ttsId ? String(data.ttsId) : undefined,
      musicId: data.musicId ? String(data.musicId) : undefined,
      bgmApplied: Boolean(data.bgmApplied),
      bgmLevel: (data.bgmLevel === 'soft' || data.bgmLevel === 'strong' ? data.bgmLevel : 'standard') as BgmLevel,
      bgmSkippedReason: data.bgmSkippedReason ? String(data.bgmSkippedReason) : '',
    });
    if (data.musicId) {
      setVocal((prev) => prev ? { ...prev, musicId: String(data.musicId) } : prev);
    }
    if (data.bgmSkippedReason) setNotice(String(data.bgmSkippedReason));
  }

  async function checkOutput(attempt:VoiceAttempt, signal?:AbortSignal) {
    setStage('synthesizing');
    try {
      for (let i=0;i<300;i++) {
        await new Promise(resolve=>setTimeout(resolve,2000));
        if (signal?.aborted) return;
        let job;
        try {
          const response = await fetch('/api/voice-transfer/output-job/'+encodeURIComponent(attempt.id),{
            credentials:'include', signal:AbortSignal.timeout(10000), cache:'no-store',
          });
          if (response.status === 429 || response.status >= 500 || (response.status === 404 && i < 4)) continue;
          if (!response.ok) break;
          job = await response.json();
        } catch {
          if (signal?.aborted) return;
          setSynthesisPhase('正在重新查询合成进度');
          continue;
        }
        if (signal?.aborted) return;
        if (job.phase) setSynthesisPhase(job.phase);
        if (job.status==='completed') { finishOutput(job.result,attempt); return; }
        if (job.status==='failed') {
          if (job.errorCode !== 'JOB_INTERRUPTED') setOutput(undefined);
          throw new Error(job.error);
        }
      }
      throw new Error('合成结果待确认，请刷新核对。');
    } catch (e) {
      if (!signal?.aborted) setError(e instanceof Error ? e.message : '合成结果待确认');
    } finally { if (!signal?.aborted) setStage('idle'); }
  }

  async function runSynthesizeWithVocal(targetVocalId: string, speakerLabel: string, trimmedText: string, overallStartedAt?: number, targetMusicId?: string) {
    if (output && !window.confirm('上次合成结果未确认，继续可能重复计费。确定重新合成？')) return;
    setError('');
    setNotice('');
    setStage('synthesizing');
    const startedAt = overallStartedAt ?? Date.now();
    setSynthesisPhase('正在准备音色');
    const attempt = {id:createCopyId().replaceAll('-',''),speakerLabel,textSnapshot:trimmedText,startedAt};
    setOutput(attempt);
    try {
      const response = await fetch('/api/voice-transfer/synthesize', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Usage-Workflow': workflowIdRef.current,
        },
        credentials: 'include',
        body: JSON.stringify({
          operationId:attempt.id, vocalId: targetVocalId,
          sourceId: source?.sourceId || undefined,
          scene,
          text: trimmedText,
          restoreBgm,
          bgmLevel,
          musicId: targetMusicId || vocal?.musicId || undefined,
          async: true,
        }),
      });
      if (response.status === 202 || response.status >= 500) { await checkOutput(attempt); return; }
      if (!response.ok) {
        setOutput(undefined);
        throw new Error(await readApiError(response, '音色克隆或 MP3 生成失败，请稍后重试'));
      }
      const data = await response.json();
      finishOutput(data,attempt);
    } catch (caught) {
      if (caught instanceof TypeError || caught instanceof SyntaxError) await checkOutput(attempt);
      else setError(caught instanceof Error ? caught.message : '音色克隆或 MP3 生成失败');
    } finally {
      setStage('idle');
    }
  }

  async function handleRemixBgm(nextRestoreBgm: boolean, nextLevel: BgmLevel) {
    if (!result?.ttsId || remixing || isBusy) return;
    setError('');
    setNotice('');
    setRestoreBgm(nextRestoreBgm);
    setBgmLevel(nextLevel);
    setRemixing(true);
    const startedAt = Date.now();
    try {
      const response = await fetch('/api/voice-transfer/remix', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          ttsId: result.ttsId,
          sourceId: source?.sourceId || undefined,
          scene,
          musicId: result.musicId || vocal?.musicId || undefined,
          restoreBgm: nextRestoreBgm,
          bgmLevel: nextLevel,
        }),
      });
      if (!response.ok) {
        throw new Error(await readApiError(response, '重新混音失败，请重新生成 MP3'));
      }
      const data = await response.json();
      setResult((prev) => prev ? {
        ...prev,
        audioUrl: String(data.audioUrl),
        fileName: String(data.fileName || prev.fileName),
        size: Number(data.size || 0),
        durationSeconds: Number(data.durationSeconds || 0),
        elapsedMs: Math.max(0, Date.now() - startedAt),
        musicId: data.musicId ? String(data.musicId) : prev.musicId,
        bgmApplied: Boolean(data.bgmApplied),
        bgmLevel: (data.bgmLevel === 'soft' || data.bgmLevel === 'strong' ? data.bgmLevel : 'standard') as BgmLevel,
        bgmSkippedReason: data.bgmSkippedReason ? String(data.bgmSkippedReason) : '',
      } : prev);
      if (data.musicId) {
        setVocal((prev) => prev ? { ...prev, musicId: String(data.musicId) } : prev);
      }
      if (data.bgmSkippedReason) setNotice(String(data.bgmSkippedReason));
      else setNotice(data.bgmApplied ? '已免费重新混入原文件 BGM（未重新调用配音）。' : '已切换为纯人声输出（未重新调用配音）。');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '重新混音失败');
    } finally {
      setRemixing(false);
    }
  }

  async function handleSeparateOnly() {
    if (isBusy) return;
    setPendingGenerateAfterConfirm(false);
    if (separationId && !window.confirm('上一次分离结果待核对，继续可能重复计费。确定重新处理？')) return;
    const extracted = await runSeparateVocal();
    if (extracted?.requiresSpeakerSelection) {
      setNotice(`检测到 ${extracted.speakers.length} 种音色，请先在左侧试听并确认要使用的音色。`);
    }
  }

  async function handleConfirmSpeaker(andGenerate = false) {
    if (isBusy || !selectedSpeaker) return;
    setConfirmedSpeakerVocalId(selectedSpeaker.vocalId);
    setPendingGenerateAfterConfirm(false);
    setError('');
    setNotice(`已确认使用「${selectedSpeaker.label}」。`);

    const trimmedText = text.trim();
    if (andGenerate && trimmedText) {
      await runSynthesizeWithVocal(selectedSpeaker.vocalId, selectedSpeaker.label, trimmedText);
    }
  }

  async function handleGenerateMp3() {
    if (isBusy) return;
    if (!source) {
      setError('请先在左侧解析视频链接或上传本地视频/音频');
      return;
    }
    const trimmedText = text.trim();
    if (!trimmedText) {
      setError('请在右侧输入需要配音的目标文案');
      return;
    }

    setError('');
    setNotice('');
    stopRangePreview();
    const taskStartedAt = Date.now();

    if (separationId && !window.confirm('上一次分离结果待核对，继续可能重复计费。确定重新处理？')) return;
    let activeVocal = vocalMatchesCurrentSelection ? vocal : null;
    if (!activeVocal) {
      setPendingGenerateAfterConfirm(true);
      activeVocal = await runSeparateVocal();
      if (!activeVocal) { setPendingGenerateAfterConfirm(false); return; }
      if (activeVocal.requiresSpeakerSelection) {
        setNotice(`检测到 ${activeVocal.speakers.length} 种音色！请先在左侧试听「音色 1 / 音色 2」，点击确认后再生成 MP3。`);
        return;
      }
      setPendingGenerateAfterConfirm(false);
    }

    if (activeVocal.requiresSpeakerSelection) {
      const targetSpeaker = activeVocal.speakers.find((sp) => sp.vocalId === confirmedSpeakerVocalId);
      if (!targetSpeaker) {
        setPendingGenerateAfterConfirm(true);
        setNotice(`检测到 ${activeVocal.speakers.length} 种音色，请先在左侧试听并点击「确认使用」后再生成 MP3。`);
        return;
      }
      await runSynthesizeWithVocal(targetSpeaker.vocalId, targetSpeaker.label, trimmedText, taskStartedAt, activeVocal.musicId);
      return;
    }

    const singleSpeaker = activeVocal.speakers[0];
    await runSynthesizeWithVocal(
      singleSpeaker?.vocalId || activeVocal.vocalId,
      singleSpeaker?.label || '音色 1',
      trimmedText,
      taskStartedAt,
      activeVocal.musicId
    );
  }

  function handleResetSource() {
    if (isBusy) return;
    stopRangePreview();
    cleanupRemote(source, vocal);
    setOutput(undefined); setSeparationId(undefined);
    setSource(null);
    setVocal(null);
    setSelectedSpeakerVocalId('');
    setConfirmedSpeakerVocalId('');
    setPendingGenerateAfterConfirm(false);
    setResult(null);
    setError('');
    setNotice('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  const rangeStartPercent = source && source.durationSeconds > 0 ? Math.min(100, (roundedStart / source.durationSeconds) * 100) : 0;
  const rangeWidthPercent =
    source && source.durationSeconds > 0
      ? Math.max(2, Math.min(100 - rangeStartPercent, ((roundedEnd - roundedStart) / source.durationSeconds) * 100))
      : 100;

  return (
    <div className="voice-transfer flex min-h-screen flex-col">
      <input
        ref={fileInputRef}
        type="file"
        accept="video/*,audio/*,.mp4,.mov,.m4v,.mkv,.webm,.avi,.mp3,.wav,.m4a,.aac,.flac,.ogg"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) handleUploadFile(file);
        }}
      />

      {/* 顶部导航栏 */}
      <ModuleTopBar
        current="creative"
        onBack={onBack}
        onNavigate={onNavigate}
        subLeft={
          <CreativeSubNav
            current="voice-transfer"
            onSwitchVideo={onSwitchToVideo}
            onSwitchClip={onSwitchToClip}
            onSwitchCopy={onSwitchToCopy}
            onSwitchVoiceTransfer={() => {}}
            onSwitchCopyTransfer={onSwitchToCopyTransfer}
          />
        }
        subRight={
          <div className="glacier-bar-pill hidden sm:inline-flex">
            <span
              className={cn(
                'size-1.5 rounded-full',
                isBusy
                  ? 'animate-pulse bg-sky-500 motion-reduce:animate-none'
                  : result
                    ? 'bg-emerald-500'
                    : source
                      ? 'bg-sky-500'
                      : 'bg-sky-300'
              )}
            />
            <span className="tabular-nums">
              {onlineLoading
                ? '正在载入素材'
                : uploadProgress !== null
                  ? `上传中 ${uploadProgress}%`
                  : stage === 'separating'
                    ? '正在提取音色'
                    : stage === 'synthesizing'
                      ? synthesisPhase
                      : result
                        ? 'MP3 已就绪'
                        : source
                          ? '原声已就绪'
                          : '等待素材'}
            </span>
          </div>
        }
      />

      <main className="mx-auto w-full max-w-5xl flex-1 space-y-5 px-4 pb-20 pt-6 md:px-6">
        {/* 极简页头 */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-violet-600 to-indigo-600 text-white shadow-[0_6px_16px_-4px_rgba(124,58,237,0.45)]">
              <AudioLines className="size-4.5" strokeWidth={1.8} />
            </span>
            <h1 className="text-lg font-semibold tracking-tight text-slate-900">音色转移</h1>
          </div>

          {/* 精简步骤状态 */}
          <div className="hidden items-center gap-2 rounded-full border border-slate-200/70 bg-white/80 px-3 py-1 text-xs text-slate-400 md:flex">
            <span className={cn('font-medium', source ? 'text-emerald-700' : 'text-violet-700')}>1. 导入原声</span>
            <span className="text-slate-300">→</span>
            <span
              className={cn(
                'font-medium',
                vocalMatchesCurrentSelection && !needsSpeakerConfirmation
                  ? 'text-emerald-700'
                  : source
                    ? 'text-violet-700'
                    : 'text-slate-400'
              )}
            >
              2. 提取音色
            </span>
            <span className="text-slate-300">→</span>
            <span className={cn('font-medium', result ? 'text-emerald-700' : 'text-slate-400')}>3. 生成 MP3</span>
          </div>
        </div>

        {/* 轻量悬浮 Toast（普通通知，不撑开页面，自动消失） */}
        {notice && !error && (
          <div
            role="status"
            aria-live="polite"
            className="ai-toast-in pointer-events-none fixed left-1/2 top-16 z-50 flex max-w-[min(92vw,440px)] -translate-x-1/2 items-center gap-2 rounded-full border border-white/10 bg-slate-900/92 px-4 py-2 text-xs font-medium text-white shadow-[0_12px_32px_-8px_rgba(15,23,42,0.4)] backdrop-blur-md"
          >
            <CheckCircle2 className="size-3.5 shrink-0 text-emerald-400" />
            <span className="truncate">{notice}</span>
          </div>
        )}

        {/* 错误提示保留内联展示 */}
        {error && (
          <div
            role="alert"
            aria-live="polite"
            className="flex items-start justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50/85 px-4 py-3 text-xs font-medium text-rose-800"
          >
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 size-4 shrink-0 text-rose-600" />
              <span className="leading-5">{error}</span>
              {!isBusy && output && <button type="button" className="underline" onClick={()=>void checkOutput(output)}>查询合成结果</button>}
              {!isBusy && separationId && <button type="button" className="underline" onClick={()=>void runSeparateVocal(separationId)}>查询分离结果</button>}
            </div>
            <button
              type="button"
              aria-label="关闭提示"
              onClick={() => setError('')}
              className="cursor-pointer rounded-md p-0.5 text-slate-400 transition-colors hover:bg-black/5 hover:text-slate-700"
            >
              <X className="size-3.5" />
            </button>
          </div>
        )}

        {/* 主工作区：左原声提取 · 右文案合成 */}
        <div className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-2">
          {/* 左栏：Step 1 原声素材 */}
          <section className="flex flex-col rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_8px_24px_-12px_rgba(124,58,237,0.08)] sm:p-6">
            <div className="mb-4 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-violet-50 text-[11px] font-bold text-violet-700 ring-1 ring-violet-200/70 tabular-nums">
                  1
                </span>
                <h2 className="text-sm font-semibold text-slate-900">原声素材</h2>
              </div>
              {source && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={handleResetSource}
                  className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-600 transition-colors hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/30 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Trash2 className="size-3.5" />
                  更换素材
                </button>
              )}
            </div>

            {!source ? (
              <div className="flex flex-1 flex-col">
                {/* 统一分段切换 */}
                <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1" role="tablist" aria-label="原声来源">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={sourceMode === 'link'}
                    disabled={onlineLoading || uploadProgress !== null}
                    onClick={() => setSourceMode('link')}
                    className={cn(
                      'flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-lg text-xs font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 disabled:cursor-not-allowed disabled:opacity-50',
                      sourceMode === 'link'
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-500 hover:text-slate-800'
                    )}
                  >
                    <Link2 className="size-3.5" />
                    在线链接
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={sourceMode === 'upload'}
                    disabled={onlineLoading || uploadProgress !== null}
                    onClick={() => setSourceMode('upload')}
                    className={cn(
                      'flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-lg text-xs font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 disabled:cursor-not-allowed disabled:opacity-50',
                      sourceMode === 'upload'
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-500 hover:text-slate-800'
                    )}
                  >
                    <Upload className="size-3.5" />
                    本地上传
                  </button>
                </div>

                {sourceMode === 'link' ? (
                  <div className="mt-4 flex flex-1 flex-col">
                    <textarea
                      value={linkInput}
                      disabled={onlineLoading}
                      onChange={(event) => setLinkInput(event.target.value)}
                      onKeyDown={(event) => {
                        if ((event.metaKey || event.ctrlKey) && event.key === 'Enter' && linkInput.trim() && !onlineLoading) {
                          void parseAndLoadOnlineVideo();
                        }
                      }}
                      rows={5}
                      placeholder="粘贴抖音、快手或微信视频号链接 / 分享文案…"
                      className="min-h-[160px] w-full flex-1 resize-none rounded-xl border border-slate-200 bg-slate-50/40 px-3.5 py-3 text-sm leading-6 text-slate-900 outline-none transition-colors placeholder:text-slate-400 hover:border-slate-300 focus-visible:border-indigo-500 focus-visible:bg-white focus-visible:ring-2 focus-visible:ring-indigo-500/20 disabled:cursor-not-allowed disabled:opacity-60"
                    />
                    <div className="mt-3 flex items-center justify-end gap-3">
                      <button
                        type="button"
                        disabled={onlineLoading || !linkInput.trim()}
                        onClick={() => void parseAndLoadOnlineVideo()}
                        className="inline-flex h-10 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 px-5 text-xs font-semibold text-white shadow-[0_6px_16px_-6px_rgba(124,58,237,0.55)] transition-all hover:from-violet-500 hover:to-indigo-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500/40 disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none"
                      >
                        {onlineLoading ? (
                          <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" />
                        ) : (
                          <WandSparkles className="size-4" />
                        )}
                        {onlineLoading ? '正在解析并载入…' : '解析并载入'}
                      </button>
                    </div>

                    {onlineLoading && onlineProgress && (
                      <div
                        className="relative mt-4 overflow-hidden rounded-xl border border-indigo-200/80 bg-white p-3.5"
                        role="status"
                        aria-live="polite"
                      >
                        <BorderBeam
                          trigger="always"
                          active
                          colorFrom="#4f46e5"
                          colorTo="#06b6d4"
                          borderWidth={1.5}
                          duration={3.2}
                        />
                        <div className="relative flex items-center justify-between gap-3">
                          <div className="flex min-w-0 items-center gap-2">
                            <LoaderCircle className="size-3.5 shrink-0 animate-spin text-indigo-600 motion-reduce:animate-none" />
                            <div className="truncate text-xs font-medium text-slate-800">{onlineProgress.message}</div>
                          </div>
                          <div className="shrink-0 font-mono text-xs font-semibold text-indigo-700 tabular-nums">
                            {Math.round(onlineProgress.percent)}% · {onlineElapsedSeconds}s
                          </div>
                        </div>
                        <div className="relative mt-2.5 grid grid-cols-4 gap-1.5">
                          {([
                            ['parsing', '解析链接'],
                            ['downloading', '下载视频'],
                            ['checking', '校验素材'],
                            ['loading', '载入页面'],
                          ] as const).map(([stageKey, label], index, stages) => {
                            const activeIndex = stages.findIndex(([value]) => value === onlineProgress.stage);
                            const done = index < activeIndex;
                            const active = stageKey === onlineProgress.stage;
                            return (
                              <div
                                key={stageKey}
                                className={cn(
                                  'rounded-lg border px-1.5 py-1 text-center text-[11px] font-medium transition-colors',
                                  done
                                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                                    : active
                                      ? 'border-indigo-300 bg-white text-indigo-700 shadow-2xs'
                                      : 'border-slate-200/70 bg-white/60 text-slate-400'
                                )}
                              >
                                {label}
                              </div>
                            );
                          })}
                        </div>
                        <div className="relative mt-2.5 h-1.5 overflow-hidden rounded-full bg-violet-100">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-violet-600 via-indigo-500 to-cyan-500 transition-[width] duration-500"
                            style={{ width: `${Math.max(4, onlineProgress.percent)}%` }}
                          />
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="mt-4 flex flex-1">
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => {
                        if (!isBusy) fileInputRef.current?.click();
                      }}
                      onKeyDown={(event) => {
                        if ((event.key === 'Enter' || event.key === ' ') && !isBusy) {
                          event.preventDefault();
                          fileInputRef.current?.click();
                        }
                      }}
                      onDragOver={(event) => {
                        event.preventDefault();
                        if (!isBusy) setDraggingFile(true);
                      }}
                      onDragLeave={() => setDraggingFile(false)}
                      onDrop={(event) => {
                        event.preventDefault();
                        setDraggingFile(false);
                        const file = event.dataTransfer.files?.[0];
                        if (file && !isBusy) handleUploadFile(file);
                      }}
                      className={cn(
                        'group flex min-h-[212px] flex-1 cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed p-6 text-center transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500/40',
                        draggingFile
                          ? 'border-violet-500 bg-violet-50/70 shadow-inner'
                          : 'border-violet-200/90 bg-gradient-to-b from-violet-50/35 to-white hover:border-violet-400 hover:from-violet-50/60',
                        isBusy && 'cursor-not-allowed opacity-60'
                      )}
                    >
                      {uploadProgress !== null ? (
                        <div className="w-full max-w-xs space-y-3">
                          <LoaderCircle className="mx-auto size-6 animate-spin text-indigo-600 motion-reduce:animate-none" />
                          <div className="text-sm font-semibold text-slate-800 tabular-nums">正在上传并解析… {uploadProgress}%</div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                            <div
                              className="h-full rounded-full bg-indigo-600 transition-[width] duration-300"
                              style={{ width: `${uploadProgress}%` }}
                            />
                          </div>
                        </div>
                      ) : (
                        <>
                          <span
                            className={cn(
                              'flex size-10 items-center justify-center rounded-xl border bg-white text-slate-600 shadow-2xs transition-colors',
                              draggingFile
                                ? 'border-indigo-300 text-indigo-600'
                                : 'border-slate-200 group-hover:border-indigo-200 group-hover:text-indigo-600'
                            )}
                          >
                            <Upload className="size-4" />
                          </span>
                          <p className="mt-3 text-sm font-medium text-slate-800">点击或拖拽上传视频 / 音频</p>
                          <p className="mt-1 text-xs text-slate-400">MP4 / MOV / MP3 / WAV / M4A</p>
                        </>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-4">
                {/* 文件信息条 */}
                <div className="voice-source-info flex items-center gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5">
                  <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-slate-200/80 bg-white text-slate-600">
                    {source.hasVideo ? <Film className="size-4" /> : <FileAudio className="size-4" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-semibold text-slate-900">{source.fileName}</span>
                      {source.sourceType === 'online' && (
                        <span className="shrink-0 rounded-full bg-slate-200/70 px-2 py-0.5 text-[10px] font-medium text-slate-700">
                          在线链接
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500 tabular-nums">
                      {formatSeconds(source.durationSeconds)} · {formatFileSize(source.size)}
                    </div>
                  </div>
                </div>

                {/* 原素材播放器 */}
                <div className="overflow-hidden rounded-xl border border-slate-200/80 bg-slate-950">
                  {source.hasVideo ? (
                    <video
                      ref={(node) => {
                        mediaPreviewRef.current = node;
                      }}
                      src={source.url}
                      controls
                      preload="metadata"
                      onTimeUpdate={handleMediaTimeUpdate}
                      onPause={() => setPreviewingRange(false)}
                      onEnded={() => setPreviewingRange(false)}
                      className="max-h-56 w-full object-contain"
                    />
                  ) : (
                    <div className="bg-slate-900 p-4">
                      <audio
                        ref={(node) => {
                          mediaPreviewRef.current = node;
                        }}
                        src={source.url}
                        controls
                        preload="metadata"
                        onTimeUpdate={handleMediaTimeUpdate}
                        onPause={() => setPreviewingRange(false)}
                        onEnded={() => setPreviewingRange(false)}
                        className="w-full"
                      />
                    </div>
                  )}
                </div>

                {/* 截取区间控制 + 可视化选区条 */}
                <div className="voice-range rounded-xl border border-slate-200/80 bg-slate-50/60 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                      <Scissors className="size-3.5 text-indigo-600" />
                      截取人声片段
                    </div>
                    <button
                      type="button"
                      onClick={toggleRangePreview}
                      className={cn(
                        'inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/30',
                        previewingRange
                          ? 'border-indigo-600 bg-indigo-600 text-white'
                          : 'border-slate-200 bg-white text-slate-700 hover:border-indigo-300 hover:text-indigo-700'
                      )}
                    >
                      {previewingRange ? <Square className="size-3 fill-current" /> : <Play className="size-3 fill-current" />}
                      {previewingRange ? '停止试听' : '试听选区'}
                    </button>
                  </div>

                  {/* 可视化时间轴选区条 */}
                  <div className="mt-3">
                    <div className="relative h-2 w-full overflow-hidden rounded-full bg-slate-200/80">
                      <div
                        className="absolute inset-y-0 rounded-full bg-gradient-to-r from-violet-600 to-indigo-500 transition-all duration-150"
                        style={{ left: `${rangeStartPercent}%`, width: `${rangeWidthPercent}%` }}
                      />
                    </div>
                  </div>

                  <div className="mt-3 grid grid-cols-2 gap-4">
                    <label className="block">
                      <div className="mb-1 flex items-center justify-between text-[11px] font-medium text-slate-500">
                        <span>开始时间</span>
                        <span className="font-mono font-semibold text-indigo-700 tabular-nums">{formatSeconds(roundedStart)}</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={Math.max(0, Math.round((source.durationSeconds - MIN_SLICE_SECONDS) * 10) / 10)}
                        step={0.1}
                        value={roundedStart}
                        disabled={isBusy || source.durationSeconds <= MIN_SLICE_SECONDS}
                        onChange={(event) => handleStartChange(Number(event.target.value))}
                        className="w-full cursor-pointer accent-indigo-600 disabled:cursor-not-allowed"
                      />
                    </label>

                    <label className="block">
                      <div className="mb-1 flex items-center justify-between text-[11px] font-medium text-slate-500">
                        <span>结束时间</span>
                        <span className="font-mono font-semibold text-indigo-700 tabular-nums">{formatSeconds(roundedEnd)}</span>
                      </div>
                      <input
                        type="range"
                        min={MIN_SLICE_SECONDS}
                        max={Math.max(MIN_SLICE_SECONDS, Math.round(source.durationSeconds * 10) / 10)}
                        step={0.1}
                        value={roundedEnd}
                        disabled={isBusy || source.durationSeconds <= MIN_SLICE_SECONDS}
                        onChange={(event) => handleEndChange(Number(event.target.value))}
                        className="w-full cursor-pointer accent-indigo-600 disabled:cursor-not-allowed"
                      />
                    </label>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/70 pt-3 text-[11px] text-slate-500">
                    <span className="tabular-nums">
                      已选 <strong className="font-mono text-slate-900">{selectedDuration.toFixed(1)} 秒</strong>（范围 1～30 秒）
                    </span>
                    <div className="inline-flex items-center rounded-lg bg-slate-200/70 p-0.5">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setScene('Narrate')}
                        className={cn(
                          'cursor-pointer rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors disabled:cursor-not-allowed',
                          scene === 'Narrate' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500 hover:text-slate-800'
                        )}
                      >
                        口播（去音乐+音效）
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setScene('Audio')}
                        className={cn(
                          'cursor-pointer rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors disabled:cursor-not-allowed',
                          scene === 'Audio' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500 hover:text-slate-800'
                        )}
                      >
                        通用（去背景音）
                      </button>
                    </div>
                  </div>
                </div>

                {/* 分离后的纯净人声 & 多音色试听确认区 */}
                <div
                  className={cn(
                    'rounded-xl border p-4 transition-colors',
                    needsSpeakerConfirmation
                      ? 'border-amber-300 bg-amber-50/60'
                      : vocalMatchesCurrentSelection
                        ? 'border-emerald-200/80 bg-emerald-50/35'
                        : 'border-slate-200/80 bg-slate-50/40'
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                      {hasMultipleSpeakers ? (
                        <Users className="size-4 text-amber-600" />
                      ) : (
                        <Volume2 className={cn('size-4', vocalMatchesCurrentSelection ? 'text-emerald-600' : 'text-slate-500')} />
                      )}
                      {hasMultipleSpeakers ? `检测到 ${activeSpeakers.length} 种音色 · 请试听并选择` : '纯净人声提取'}
                    </div>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleSeparateOnly()}
                      className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition-colors hover:border-indigo-300 hover:text-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/30 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {stage === 'separating' ? (
                        <LoaderCircle className="size-3.5 animate-spin motion-reduce:animate-none" />
                      ) : (
                        <RefreshCw className="size-3.5" />
                      )}
                      {stage === 'separating' ? '分离中…' : vocalMatchesCurrentSelection ? '重新提取' : '提前提取音色'}
                    </button>
                  </div>

                  {vocalMatchesCurrentSelection && vocal ? (
                    hasMultipleSpeakers ? (
                      <div className="mt-3 space-y-2.5">
                        <div className="space-y-2" role="radiogroup" aria-label="选择目标说话人音色">
                          {activeSpeakers.map((sp) => {
                            const isSelected = selectedSpeaker?.vocalId === sp.vocalId;
                            const isConfirmed = confirmedSpeaker?.vocalId === sp.vocalId;
                            return (
                              <div
                                key={sp.vocalId}
                                role="radio"
                                aria-checked={isSelected}
                                tabIndex={0}
                                onClick={() => {
                                  if (!isBusy) {
                                    setSelectedSpeakerVocalId(sp.vocalId);
                                    if (confirmedSpeakerVocalId && confirmedSpeakerVocalId !== sp.vocalId) {
                                      setConfirmedSpeakerVocalId('');
                                    }
                                  }
                                }}
                                onKeyDown={(event) => {
                                  if ((event.key === 'Enter' || event.key === ' ') && !isBusy) {
                                    event.preventDefault();
                                    setSelectedSpeakerVocalId(sp.vocalId);
                                    if (confirmedSpeakerVocalId && confirmedSpeakerVocalId !== sp.vocalId) {
                                      setConfirmedSpeakerVocalId('');
                                    }
                                  }
                                }}
                                className={cn(
                                  'cursor-pointer rounded-xl border bg-white p-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40',
                                  isSelected ? 'border-indigo-500 ring-1 ring-indigo-500/30' : 'border-slate-200 hover:border-slate-300'
                                )}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-2">
                                    <span
                                      className={cn(
                                        'size-4 shrink-0 rounded-full border-2 transition-colors',
                                        isSelected
                                          ? 'border-indigo-600 bg-indigo-600 shadow-[inset_0_0_0_3px_white]'
                                          : 'border-slate-300'
                                      )}
                                    />
                                    <span className="text-xs font-semibold text-slate-900">{sp.label}</span>
                                    <span className="text-[11px] text-slate-400 tabular-nums">有效语音 {sp.durationSeconds.toFixed(1)} 秒</span>
                                  </div>
                                  {isConfirmed && (
                                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                                      <CheckCircle2 className="size-3" />
                                      已确认
                                    </span>
                                  )}
                                </div>
                                {sp.sampleText && <p className="mt-1.5 line-clamp-1 text-[11px] text-slate-500">“{sp.sampleText}”</p>}
                                <audio
                                  controls
                                  src={sp.vocalUrl}
                                  onClick={(event) => event.stopPropagation()}
                                  className="mt-2 h-8 w-full"
                                />
                              </div>
                            );
                          })}
                        </div>

                        {selectedSpeaker && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleConfirmSpeaker(pendingGenerateAfterConfirm || Boolean(text.trim()))}
                            className="flex h-9 w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <CheckCircle2 className="size-4" />
                            {text.trim() ? `确认使用「${selectedSpeaker.label}」并生成 MP3` : `确认使用「${selectedSpeaker.label}」`}
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="mt-2.5 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-medium text-emerald-700 tabular-nums">
                          <span className="inline-flex items-center gap-1.5">
                            <CheckCircle2 className="size-3.5" />
                            纯人声已就绪（{vocal.durationSeconds.toFixed(1)} 秒）
                          </span>
                          {vocal.elapsedMs !== undefined && (
                            <span className="rounded-md bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600 ring-1 ring-slate-200/70">
                              分离耗时 {formatElapsedDuration(vocal.elapsedMs)}
                            </span>
                          )}
                        </div>
                        <audio controls src={vocal.vocalUrl} className="h-8 w-full" />
                      </div>
                    )
                  ) : null}
                </div>
              </div>
            )}
          </section>

          {/* 右栏：Step 2 目标文案与输出 */}
          <section className="flex flex-col rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_8px_24px_-12px_rgba(124,58,237,0.08)] sm:p-6">
            <div className="mb-4 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-violet-50 text-[11px] font-bold text-violet-700 ring-1 ring-violet-200/70 tabular-nums">
                  2
                </span>
                <h2 className="text-sm font-semibold text-slate-900">目标文案与音频</h2>
              </div>
              {text.trim() && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => setText('')}
                  className="cursor-pointer rounded-lg px-2 py-1 text-xs font-medium text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  清空
                </button>
              )}
            </div>

            <div className="flex flex-1 flex-col">
              <textarea
                value={text}
                onChange={(event) => setText(event.target.value.slice(0, MAX_TEXT_LENGTH))}
                onKeyDown={(event) => {
                  if ((event.metaKey || event.ctrlKey) && event.key === 'Enter' && !isBusy && source && text.trim() && !needsSpeakerConfirmation) {
                    void handleGenerateMp3();
                  }
                }}
                disabled={isBusy}
                rows={8}
                placeholder="在这里输入你想让该音色朗读的新文案…&#10;&#10;提示：合理使用逗号、句号可控制语速停顿；再次修改文案生成无需重新克隆音色。"
                className="min-h-[228px] w-full flex-1 resize-y rounded-xl border border-slate-200 bg-slate-50/40 p-4 text-sm leading-7 text-slate-900 outline-none transition-colors placeholder:text-slate-400 hover:border-slate-300 focus-visible:border-indigo-500 focus-visible:bg-white focus-visible:ring-2 focus-visible:ring-indigo-500/20 disabled:cursor-not-allowed disabled:opacity-60"
              />

              <div className="mt-2 flex items-center justify-end text-xs text-slate-400">
                <span className="font-mono tabular-nums">
                  {text.length} / {MAX_TEXT_LENGTH}
                </span>
              </div>

              <div className="mt-3 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-800">
                    <input
                      type="checkbox"
                      checked={restoreBgm}
                      disabled={isBusy || remixing}
                      onChange={(event) => setRestoreBgm(event.target.checked)}
                      className="size-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500/40"
                    />
                    <span>还原原文件 BGM</span>
                  </label>
                  {restoreBgm && (
                    <div className="flex items-center gap-1">
                      <span className="mr-1 text-[11px] text-slate-500">BGM 音量</span>
                      {([
                        ['soft', '柔和'],
                        ['standard', '标准'],
                        ['strong', '偏强'],
                      ] as const).map(([level, label]) => (
                        <button
                          key={level}
                          type="button"
                          disabled={isBusy || remixing}
                          onClick={() => setBgmLevel(level)}
                          className={cn(
                            'cursor-pointer rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50',
                            bgmLevel === level
                              ? 'bg-indigo-600 text-white shadow-xs'
                              : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100'
                          )}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <p className="mt-1.5 text-[11px] leading-relaxed text-slate-500">
                  {restoreBgm
                    ? '优先使用原视频全程 BGM 铺底：新文案更长时自动从头无缝循环，更短时自动截取并平滑淡出，统一响度。'
                    : '默认关闭，保持纯人声 MP3 输出；勾选后自动提取原视频全程背景音乐混入。'}
                </p>
              </div>

              {needsSpeakerConfirmation && stage === 'idle' && (
                <div className="mt-4 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50/80 px-3.5 py-2.5 text-xs font-medium text-amber-900">
                  <Users className="size-4 shrink-0 text-amber-600" />
                  <span>左侧检测到 {activeSpeakers.length} 种音色，请先试听并确认目标说话人。</span>
                </div>
              )}

              {stage !== 'idle' && (
                <div
                  className="relative mt-4 overflow-hidden rounded-xl border border-violet-200/80 bg-white p-4 shadow-[0_4px_16px_-8px_rgba(124,58,237,0.16)]"
                  role="status"
                  aria-live="polite"
                >
                  <div className="relative flex items-center justify-between gap-2 text-xs font-semibold text-slate-900">
                    <span className="flex items-center gap-2.5">
                      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-violet-50 text-violet-600 ring-1 ring-violet-200/70">
                        <AudioLines className="size-4" />
                      </span>
                      <span>
                        {stage === 'separating'
                          ? '第 1/2 步 · 分离背景音并检测音色'
                          : `第 2/2 步 · 克隆${confirmedSpeaker ? `「${confirmedSpeaker.label}」` : '音色'}并生成 MP3`}
                      </span>
                    </span>
                    <span className="rounded-full bg-slate-50 px-2.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-violet-700 ring-1 ring-violet-200/70">
                      {Math.floor(Math.max(0, stageNow - stageStartedAt) / 60000)}分
                      {String(Math.floor(Math.max(0, stageNow - stageStartedAt) / 1000) % 60).padStart(2, '0')}秒
                    </span>
                  </div>
                  <p className="relative mt-2 text-xs text-slate-500">
                    {stage === 'separating'
                      ? `${separationProgress.stage} · ${separationProgress.percent}%（检测到多种音色时会暂停供你试听）`
                      : '首次生成可能需要等待音色部署；再次生成会复用当前音色。'}
                  </p>
                  <VoiceConnecting />
                  <div className="relative mt-3 h-1.5 overflow-hidden rounded-full bg-violet-100/80">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-violet-600 via-indigo-500 to-cyan-500 transition-[width] duration-700"
                      style={{ width: stage === 'separating' ? `${Math.max(6, separationProgress.percent)}%` : '85%' }}
                    />
                  </div>
                  <div className="relative mt-3 grid grid-cols-2 gap-2 text-center text-[11px] font-medium">
                    <span
                      className={cn(
                        'flex items-center justify-center gap-1.5 rounded-lg border px-2 py-1.5',
                        stage === 'separating'
                          ? 'border-violet-300 bg-violet-50/50 text-violet-700'
                          : 'border-emerald-200 bg-emerald-50 text-emerald-700'
                      )}
                    >
                      {stage === 'synthesizing' ? '✓ ' : ''}人声分离
                    </span>
                    <span
                      className={cn(
                        'flex items-center justify-center gap-1.5 rounded-lg border px-2 py-1.5',
                        stage === 'synthesizing'
                          ? 'border-violet-300 bg-violet-50/50 text-violet-700'
                          : 'border-slate-200/70 bg-white text-slate-400'
                      )}
                    >
                      音色克隆与导出
                    </span>
                  </div>
                </div>
              )}

              <button
                type="button"
                disabled={isBusy || !source || !text.trim() || needsSpeakerConfirmation}
                onClick={() => void handleGenerateMp3()}
                className="btn-light-sweep mt-4 flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 px-5 text-sm font-semibold text-white shadow-[0_6px_16px_-6px_rgba(124,58,237,0.55)] transition-all hover:from-violet-500 hover:to-indigo-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500/40 disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none"
              >
                {stage !== 'idle' ? (
                  <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" />
                ) : (
                  <Sparkles className="size-4" />
                )}
                {stage === 'separating'
                  ? '正在分离 BGM 并检测音色…'
                  : stage === 'synthesizing'
                    ? synthesisPhase + '…'
                    : needsSpeakerConfirmation
                      ? '请先在左侧试听并确认音色'
                      : vocalMatchesCurrentSelection && confirmedSpeaker
                        ? `使用「${confirmedSpeaker.label}」生成 MP3`
                        : '一键分离人声并生成 MP3'}
              </button>

              {result && (
                <div className="mt-4 rounded-xl border border-emerald-200/80 bg-emerald-50/45 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <CheckCircle2 className="size-4 text-emerald-600" />
                      <span className="text-sm font-semibold text-slate-900">MP3 生成完成</span>
                      <span className="rounded-md bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 ring-1 ring-slate-200/70">
                        {result.speakerLabel}
                      </span>
                      {result.reusedVoice && (
                        <span className="rounded-md bg-emerald-100/80 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                          已复用音色
                        </span>
                      )}
                      <span className={cn(
                        'rounded-md px-2 py-0.5 text-[11px] font-medium',
                        result.bgmApplied
                          ? 'bg-violet-100/80 text-violet-700'
                          : 'bg-slate-100 text-slate-600'
                      )}>
                        {result.bgmApplied
                          ? `含原 BGM · ${{ soft: '柔和', standard: '标准', strong: '偏强' }[result.bgmLevel || 'standard']}`
                          : '纯人声'}
                      </span>
                      {result.elapsedMs !== undefined && (
                        <span className="rounded-md bg-white px-2 py-0.5 text-[11px] font-medium text-indigo-700 ring-1 ring-indigo-200/70 tabular-nums">
                          完成耗时 {formatElapsedDuration(result.elapsedMs)}
                        </span>
                      )}
                    </div>
                    <span className="text-xs text-slate-500 tabular-nums">
                      {result.durationSeconds > 0 ? `${result.durationSeconds.toFixed(1)} 秒 · ` : ''}
                      {formatFileSize(result.size)}
                    </span>
                  </div>

                  <audio controls src={result.audioUrl} className="mt-3 h-9 w-full" />

                  {result.bgmSkippedReason && (
                    <p className="mt-2 text-[11px] font-medium text-amber-700">
                      提示：{result.bgmSkippedReason}
                    </p>
                  )}

                  {result.ttsId && (result.musicId || vocal?.musicId || source?.sourceId) && (
                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5 rounded-lg bg-white/80 px-2.5 py-2 ring-1 ring-emerald-200/70">
                      <span className="mr-1 text-[11px] font-medium text-slate-600">免费切换混音（不重扣配音费）：</span>
                      <button
                        type="button"
                        disabled={remixing || isBusy}
                        onClick={() => void handleRemixBgm(false, bgmLevel)}
                        className={cn(
                          'cursor-pointer rounded-md px-2 py-0.5 text-[11px] font-semibold transition-colors disabled:opacity-50',
                          !result.bgmApplied
                            ? 'bg-slate-800 text-white'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        )}
                      >
                        纯人声
                      </button>
                      {([
                        ['soft', 'BGM 柔和'],
                        ['standard', 'BGM 标准'],
                        ['strong', 'BGM 偏强'],
                      ] as const).map(([level, label]) => (
                        <button
                          key={level}
                          type="button"
                          disabled={remixing || isBusy}
                          onClick={() => void handleRemixBgm(true, level)}
                          className={cn(
                            'cursor-pointer rounded-md px-2 py-0.5 text-[11px] font-semibold transition-colors disabled:opacity-50',
                            result.bgmApplied && (result.bgmLevel || 'standard') === level
                              ? 'bg-indigo-600 text-white'
                              : 'bg-indigo-50 text-indigo-700 hover:bg-indigo-100'
                          )}
                        >
                          {label}
                        </button>
                      ))}
                      {remixing && (
                        <span className="inline-flex items-center gap-1 text-[11px] text-indigo-600">
                          <LoaderCircle className="size-3 animate-spin" />
                          混音中…
                        </span>
                      )}
                    </div>
                  )}

                  <div className="mt-3 flex items-center justify-between gap-3">
                    <span className="truncate text-xs text-slate-500">{result.fileName}</span>
                    <a
                      href={`${result.audioUrl}?download=1&filename=${encodeURIComponent(result.fileName)}`}
                      download={result.fileName}
                      className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40"
                    >
                      <Download className="size-3.5" />
                      下载 MP3
                    </a>
                  </div>
                </div>
              )}
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
