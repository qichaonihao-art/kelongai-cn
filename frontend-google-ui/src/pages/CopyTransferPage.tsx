import { useEffect, useState } from 'react';
import { ArrowRight, CheckCircle2, Download, FileAudio, ImagePlus, LoaderCircle, Upload } from 'lucide-react';
import HomeBackButton from '@/src/components/HomeBackButton';
import ModuleQuickNav, { type ModuleId } from '@/src/components/ModuleQuickNav';
import CreativeSubNav from '@/src/components/CreativeSubNav';
import './copy-transfer.css';

interface Props {
  onBack: () => void;
  onNavigate: (page: ModuleId) => void;
  onSwitchToVideo: () => void;
  onSwitchToClip: () => void;
  onSwitchToCopy: () => void;
  onSwitchToVoiceTransfer: () => void;
}

type ProductField = 'name' | 'usage' | 'material' | 'structure' | 'scenes';
type Product = Record<ProductField, string>;
type Profile = { source: Product; target: Product; instructions: string };
interface Sentence {
  original: string;
  revised: string;
  speakerId: string;
  start: number;
  end: number;
  changes: { from: string; to: string }[];
  needsReview: boolean;
}
interface Row {
  key: string;
  file: File;
  stage: '待处理' | '上传中' | '分析中' | '待确认' | '待生成' | '生成中' | '已完成' | '失败';
  sourceId?: string;
  planId?: string;
  sentences?: Sentence[];
  speakers?: { speakerId: string | number; label: string; vocalUrl: string; durationSeconds: number }[];
  revisions?: string[];
  needsReview?: boolean;
  approved?: boolean;
  result?: { outputId: string; audioUrl: string; fileName: string };
  error?: string;
  detail?: string;
  progress?: number;
  startedAt?: number;
  imageMode?: 'batch' | 'same' | 'custom';
  images?: PaintingImages;
  reviewImages?: PaintingImages;
}

type PaintingImages = { source: File | null; target: File | null };

async function imageDataUrl(file: File): Promise<string> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024) {
    throw new Error('画心图片请使用 10 MB 以内的 JPG、PNG 或 WebP');
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = Math.min(1, 1200 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('图片处理失败，请重新选择');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.82);
  } finally { URL.revokeObjectURL(url); }
}

function PaintingPicker({ label, file, onChange, disabled, readOnly = false }: { label: string; file: File | null; onChange: (file: File | null) => void; disabled: boolean; readOnly?: boolean }) {
  const [preview, setPreview] = useState('');
  useEffect(() => {
    if (!file) { setPreview(''); return; }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return (
    <div className="flex min-w-0 items-center gap-3 rounded-xl border border-amber-200/70 bg-white p-2.5">
      {preview ? (
        <img src={preview} alt={`${label}预览`} className="size-11 shrink-0 rounded-lg object-cover ring-1 ring-black/[0.06]" />
      ) : (
        <span className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-amber-500/[0.09] text-amber-600">
          <ImagePlus className="size-4" />
        </span>
      )}
      <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold text-slate-800">{label}</p>
        <p className="mt-0.5 truncate text-xs text-slate-400">{file?.name || '未选择'}</p>
      </div>
      {!readOnly && file && (
        <button type="button" disabled={disabled} onClick={() => onChange(null)} className="text-xs text-slate-400 transition-colors hover:text-red-600 disabled:opacity-40">
          移除
        </button>
      )}
      {!readOnly && (
        <label className="cursor-pointer rounded-lg border border-amber-200 bg-amber-50/70 px-2.5 py-1.5 text-xs font-medium text-amber-800 transition-colors hover:bg-amber-100/80">
          选择
          <input
            hidden
            type="file"
            accept="image/jpeg,image/png,image/webp"
            disabled={disabled}
            onChange={(event) => {
              onChange(event.target.files?.[0] || null);
              event.target.value = '';
            }}
          />
        </label>
      )}
    </div>
  );
}

const fields: { key: ProductField; label: string; sourceHint: string; targetHint: string }[] = [
  { key: 'name', label: '产品名称 / 形态 *', sourceHint: '曾国藩无纺布挂画', targetHint: '曾国藩铝合金边框摆台' },
  { key: 'usage', label: '使用 / 安装方式 *', sourceHint: '挂在墙上', targetHint: '摆放在桌面上' },
  { key: 'material', label: '材质', sourceHint: '无纺布画面', targetHint: '木板画芯' },
  { key: 'structure', label: '结构 / 配件', sourceHint: '无边框、挂绳', targetHint: '铝合金边框、一体支撑' },
  { key: 'scenes', label: '适用场景', sourceHint: '卧室床头墙、客厅墙面', targetHint: '床头柜、书桌、玄关柜' },
];
const emptyProduct = (): Product => ({ name: '', usage: '', material: '', structure: '', scenes: '' });
const emptyProfile = (): Profile => ({ source: emptyProduct(), target: emptyProduct(), instructions: '' });

function normalizeProfile(saved: any): Profile {
  const empty = emptyProfile();
  if (!saved || typeof saved !== 'object') return empty;
  // Keep an earlier browser-saved conversion usable after the paired-field upgrade.
  const source = saved.source || { name: saved.sourceProduct };
  const target = saved.target || saved;
  return {
    source: Object.fromEntries(fields.map(({ key }) => [key, String(source?.[key] || '')])) as Product,
    target: Object.fromEntries(fields.map(({ key }) => [key, String(target?.[key] || '')])) as Product,
    instructions: String(saved.instructions || ''),
  };
}

async function parseResponse(response: Response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `请求失败（HTTP ${response.status}）`);
  return data;
}

async function waitForJob(jobId: string, onUpdate: (stage: string, percent: number) => void) {
  for (;;) {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    const job = await parseResponse(await fetch(`/api/copy-transfer/job/${encodeURIComponent(jobId)}`, { credentials: 'include' }));
    onUpdate(String(job.stage || '排队等待'), Number(job.percent || 0));
    if (job.status === 'completed') return job.result;
    if (job.status === 'failed') throw new Error(job.error || '任务失败');
  }
}

function uploadFile(file: File, onProgress: (percent: number) => void): Promise<{ sourceId: string }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', '/api/copy-transfer/source');
    xhr.withCredentials = true;
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
    xhr.setRequestHeader('X-File-Name', encodeURIComponent(file.name));
    xhr.upload.onprogress = (event) => { if (event.lengthComputable) onProgress(Math.round(event.loaded / event.total * 100)); };
    xhr.onerror = () => reject(new Error('上传连接中断，请重试'));
    xhr.onload = () => {
      try {
        const data = JSON.parse(xhr.responseText || '{}');
        if (xhr.status < 200 || xhr.status >= 300) throw new Error(data.error || `上传失败（HTTP ${xhr.status}）`);
        resolve(data);
      } catch (error) { reject(error); }
    };
    xhr.send(file);
  });
}

export default function CopyTransferPage({ onBack, onNavigate, onSwitchToVideo, onSwitchToClip, onSwitchToCopy, onSwitchToVoiceTransfer }: Props) {
  const [templates, setTemplates] = useState<{ label: string; profile: Profile }[]>(() => {
    try { const saved = JSON.parse(localStorage.getItem('copy-transfer-templates') || '[]'); return Array.isArray(saved) ? saved.map((item) => ({ label: String(item.label || ''), profile: normalizeProfile(item.profile) })) : []; }
    catch { return []; }
  });
  const [profile, setProfile] = useState<Profile>(() => {
    try { return normalizeProfile(JSON.parse(localStorage.getItem('copy-transfer-profile') || '{}')); }
    catch { return emptyProfile(); }
  });
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [message, setMessage] = useState('');
  const [archive, setArchive] = useState<{ archiveUrl: string; fileName: string } | null>(null);
  const [paintingChanged, setPaintingChanged] = useState(false);
  const [batchImages, setBatchImages] = useState<PaintingImages>({ source: null, target: null });
  const patch = (key: string, update: Partial<Row>) => setRows((current) => current.map((row) => row.key === key ? { ...row, ...update } : row));
  useEffect(() => {
    if (!busy) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [busy]);

  async function analyzeOne(row: Row, currentProfile: Profile) {
    try {
      const images = row.imageMode === 'same' ? null : row.imageMode === 'custom' ? row.images : paintingChanged ? batchImages : null;
      if (row.imageMode === 'custom' && !images?.target) throw new Error('请上传这条素材的目标画心图片');
      if (images && !images.target) throw new Error('画面不同时，请上传目标画心图片');
      const painting = images?.target ? {
        target: await imageDataUrl(images.target),
        ...(images.source ? { source: await imageDataUrl(images.source) } : {}),
      } : undefined;
      let sourceId = row.sourceId;
      if (!sourceId) {
        patch(row.key, { stage: '上传中', detail: '上传本地素材', progress: 0, startedAt: Date.now(), error: '' });
        const source = await uploadFile(row.file, (percent) => patch(row.key, { detail: percent === 100 ? '上传完成，服务端正在校验音轨' : `上传本地素材 · ${percent}%`, progress: percent }));
        sourceId = source.sourceId;
        patch(row.key, { sourceId });
      }
      patch(row.key, { stage: '分析中', detail: '进入分析队列', progress: 0, startedAt: Date.now() });
      const task = await parseResponse(await fetch('/api/copy-transfer/analyze', {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sourceId, profile: currentProfile, painting }),
      }));
      const plan = await waitForJob(task.jobId, (detail, progress) => patch(row.key, { detail, progress }));
      const reviewedRow: Row = {
        ...row, sourceId, planId: plan.planId, sentences: plan.sentences, speakers: plan.speakers,
        revisions: plan.sentences.map((s: Sentence) => s.revised), needsReview: plan.needsReview,
        approved: !plan.needsReview, stage: plan.needsReview ? '待确认' : '待生成', detail: plan.needsReview ? '等待试听并核对文案' : '文案分析完成', progress: 100,
      };
      patch(row.key, {
        planId: plan.planId, sentences: plan.sentences, speakers: plan.speakers, revisions: plan.sentences.map((s: Sentence) => s.revised), reviewImages: images?.target ? images : undefined,
        needsReview: plan.needsReview, stage: plan.needsReview ? '待确认' : '待生成', approved: !plan.needsReview, detail: plan.needsReview ? '等待试听并核对文案' : '文案分析完成', progress: 100,
      });
      if (!plan.needsReview) await renderOne(reviewedRow);
    } catch (error) {
      patch(row.key, { stage: '失败', detail: '处理遇到问题', error: error instanceof Error ? error.message : '分析失败' });
    }
  }

  async function analyzeAll() {
    if (busy || !profile.source.name.trim() || !profile.source.usage.trim() || !profile.target.name.trim() || !profile.target.usage.trim()) { setMessage('请先填写原产品和目标产品的名称、使用方式'); return; }
    if (paintingChanged && !batchImages.target && rows.some((row) => (row.stage === '待处理' || row.stage === '失败') && (!row.imageMode || row.imageMode === 'batch'))) { setMessage('画面不同时，请先上传本批次的目标画心，或为每条素材单独设置'); return; }
    setBusy(true);
    setMessage('正在逐条分析，普通条目自动生成；复杂素材需要你确认。请保持页面打开。');
    try {
      // One at a time, including upload and ASR, to protect the shared server.
      for (const row of rows.filter((item) => item.stage === '待处理' || item.stage === '失败')) await analyzeOne(row, profile);
    } finally { setBusy(false); }
  }

  async function renderOne(row: Row) {
    if (!row.planId || !row.revisions) return;
    patch(row.key, { stage: '生成中', detail: '准备阿里云配音', progress: 0, startedAt: Date.now(), error: '' });
    try {
      const task = await parseResponse(await fetch('/api/copy-transfer/render', {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ planId: row.planId, revisions: row.revisions }),
      }));
      const result = await waitForJob(task.jobId, (detail, progress) => patch(row.key, { detail, progress }));
      patch(row.key, { result, stage: '已完成', detail: 'MP3 已就绪', progress: 100 });
    } catch (error) {
      patch(row.key, { stage: '失败', detail: '音频生成遇到问题', error: error instanceof Error ? error.message : '生成失败' });
    }
  }

  async function renderAll() {
    if (busy) return;
    setBusy(true);
    setMessage('正在按顺序生成音频。请保持页面打开。');
    try {
      for (const row of rows.filter((item) => item.planId && item.approved && item.stage !== '已完成')) await renderOne(row);
    } finally { setBusy(false); }
  }

  async function downloadAll() {
    if (busy) return;
    setBusy(true);
    setMessage('正在打包已完成的 MP3…');
    try {
      const task = await parseResponse(await fetch('/api/copy-transfer/bundle', {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ outputIds: rows.map((row) => row.result?.outputId).filter(Boolean) }),
      }));
      const result = await waitForJob(task.jobId, (detail) => setMessage(`正在打包 · ${detail}`));
      setArchive(result);
      setMessage('打包完成，可以下载 MP3 合集。');
    } catch (error) { setMessage(error instanceof Error ? error.message : '打包失败'); }
    finally { setBusy(false); }
  }

  const sourceFieldInput =
    'w-full rounded-xl border border-slate-200/90 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none transition-colors placeholder:text-slate-400 focus:border-slate-400 focus:ring-4 focus:ring-slate-200/60 disabled:opacity-60';
  const targetFieldInput =
    'w-full rounded-xl border border-amber-200/90 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none transition-colors placeholder:text-slate-400 focus:border-amber-500 focus:ring-4 focus:ring-amber-500/15 disabled:opacity-60';
  const input =
    'w-full rounded-xl border border-slate-200/90 bg-[#f8f9fb] px-3.5 py-2.5 text-sm text-slate-900 outline-none transition-colors placeholder:text-slate-400 focus:border-amber-400 focus:bg-white focus:ring-4 focus:ring-amber-500/10 disabled:opacity-60';
  const activeRow = rows.find((row) => ['上传中', '分析中', '生成中'].includes(row.stage));
  const doneCount = rows.filter((row) => row.stage === '已完成').length;
  const reviewCount = rows.filter((row) => row.stage === '待确认').length;
  function saveTemplate() {
    if (!profile.source.name.trim() || !profile.source.usage.trim() || !profile.target.name.trim() || !profile.target.usage.trim()) { setMessage('先填写两边的产品名称与使用方式'); return; }
    const label = `${profile.source.name} → ${profile.target.name}`;
    const next = [...templates.filter((item) => item.label !== label), { label, profile }].slice(-30);
    setTemplates(next);
    localStorage.setItem('copy-transfer-templates', JSON.stringify(next));
    localStorage.setItem('copy-transfer-profile', JSON.stringify(profile));
    setMessage(`已保存「${label}」`);
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#f7f8fa] text-slate-900">
      <header className="sticky top-0 z-30 flex min-h-14 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-black/[0.06] bg-white/85 px-4 py-2 backdrop-blur-md md:px-6">
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <HomeBackButton onClick={onBack} />
          <ModuleQuickNav current="creative" onNavigate={onNavigate} />
          <CreativeSubNav
            current="copy-transfer"
            onSwitchVideo={onSwitchToVideo}
            onSwitchClip={onSwitchToClip}
            onSwitchCopy={onSwitchToCopy}
            onSwitchVoiceTransfer={onSwitchToVoiceTransfer}
            onSwitchCopyTransfer={() => {}}
          />
        </div>
        <div className="hidden items-center gap-2.5 rounded-full bg-amber-50 px-3 py-1 text-xs font-medium text-amber-800 sm:flex">
          {activeRow && (
            <span className="flex items-center gap-1.5 font-semibold text-amber-700">
              <span className="size-1.5 animate-pulse rounded-full bg-amber-500" />
              {activeRow.stage}
            </span>
          )}
          <span className="tabular-nums">已完成 {doneCount}/{rows.length}</span>
          {reviewCount > 0 && <span className="font-semibold text-orange-700">待确认 {reviewCount}</span>}
        </div>
      </header>

      <main className="mx-auto w-full max-w-[74rem] flex-1 space-y-5 px-4 pb-20 pt-6 md:px-6">
        {/* 极简页头 */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-1">
          <div className="flex items-center gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-amber-500/[0.12] text-amber-600">
              <FileAudio className="size-5" strokeWidth={2} />
            </span>
            <div>
              <h1 className="text-xl font-semibold tracking-[-0.025em] text-slate-900">文案转移</h1>
              <p className="text-xs text-slate-500">对照产品信息，局部改文案并生成 MP3</p>
            </div>
          </div>
        </div>

        {/* 产品信息对照 */}
        <section className="rounded-[22px] border border-black/[0.06] bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_10px_28px_-14px_rgba(15,23,42,0.08)] sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-slate-900">产品信息对照</h2>
              <p className="mt-0.5 text-xs text-slate-500">原产品与目标产品逐项对应；原产品填写了某项，目标产品也要填写</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {templates.length > 0 && (
                <select
                  className="h-9 max-w-[220px] rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 outline-none transition-colors focus:border-amber-400"
                  defaultValue=""
                  disabled={busy}
                  onChange={(e) => {
                    const item = templates.find((t) => t.label === e.target.value);
                    if (item) setProfile(item.profile);
                  }}
                >
                  <option value="">选择已保存方案</option>
                  {templates.map((item) => (
                    <option key={item.label} value={item.label}>
                      {item.label}
                    </option>
                  ))}
                </select>
              )}
              <button
                type="button"
                disabled={busy}
                onClick={saveTemplate}
                className="h-9 rounded-xl border border-amber-200 bg-amber-50/80 px-3.5 text-xs font-medium text-amber-800 transition-colors hover:bg-amber-100/80 disabled:opacity-50"
              >
                保存方案
              </button>
            </div>
          </div>

          <div className="mt-5 grid items-stretch gap-4 lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
            {/* 左侧独立面板：原产品 */}
            <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-slate-50/75">
              <div className="bg-slate-800 px-5 py-3.5 text-center">
                <h3 className="text-base font-bold tracking-wide text-white">原产品</h3>
              </div>
              <div className="space-y-3 p-4 sm:p-5">
                {fields.map(({ key, label, sourceHint }) => (
                  <label key={key} className="block">
                    <span className="mb-1 block text-xs font-semibold text-slate-600">{label}</span>
                    <input
                      className={sourceFieldInput}
                      aria-label={`原产品${label}`}
                      value={profile.source[key]}
                      placeholder={sourceHint}
                      disabled={busy}
                      onChange={(e) => setProfile((value) => ({ ...value, source: { ...value.source, [key]: e.target.value } }))}
                    />
                  </label>
                ))}
              </div>
            </div>

            {/* 中间流向指示 */}
            <div className="hidden items-center justify-center lg:flex">
              <span className="flex size-9 items-center justify-center rounded-full border border-amber-200 bg-amber-50 text-amber-600 shadow-2xs">
                <ArrowRight className="size-4" strokeWidth={2.2} />
              </span>
            </div>

            {/* 右侧独立面板：目标产品 */}
            <div className="overflow-hidden rounded-2xl border border-amber-200/90 bg-amber-50/45">
              <div className="bg-amber-600 px-5 py-3.5 text-center">
                <h3 className="text-base font-bold tracking-wide text-white">目标产品</h3>
              </div>
              <div className="space-y-3 p-4 sm:p-5">
                {fields.map(({ key, label, targetHint }) => (
                  <label key={key} className="block">
                    <span className="mb-1 block text-xs font-semibold text-amber-900/80">{label}</span>
                    <input
                      className={targetFieldInput}
                      aria-label={`目标产品${label}`}
                      value={profile.target[key]}
                      placeholder={targetHint}
                      disabled={busy}
                      onChange={(e) => setProfile((value) => ({ ...value, target: { ...value.target, [key]: e.target.value } }))}
                    />
                  </label>
                ))}
              </div>
            </div>
          </div>

          <label className="mt-5 block text-xs font-semibold text-slate-600">
            额外调整要求 <span className="font-normal text-slate-400">（可选）</span>
            <textarea
              className={`${input} mt-1.5 min-h-[72px] resize-y`}
              value={profile.instructions}
              placeholder="例如：保留曾国藩的故事和寓意，只调整产品表述"
              disabled={busy}
              onChange={(e) => setProfile((value) => ({ ...value, instructions: e.target.value }))}
            />
          </label>
        </section>

        {/* 画心内容 */}
        <section className="rounded-[22px] border border-black/[0.06] bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_10px_28px_-14px_rgba(15,23,42,0.08)] sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-slate-900">画心内容</h2>
              <p className="mt-0.5 text-xs text-slate-500">默认画面相同；只有画心内容不同，才需要提供图片供模型对照</p>
            </div>
            <label
              className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors ${
                paintingChanged
                  ? 'border-amber-200 bg-amber-50 text-amber-800'
                  : 'border-slate-200 bg-[#f8f9fb] text-slate-700 hover:bg-slate-100'
              }`}
            >
              <input
                type="checkbox"
                checked={paintingChanged}
                disabled={busy}
                onChange={(event) => setPaintingChanged(event.target.checked)}
                className="size-3.5 accent-amber-600"
              />
              画心内容有变化
            </label>
          </div>
          {paintingChanged && (
            <div className="mt-4 rounded-2xl border border-amber-200/70 bg-amber-50/40 p-4">
              <p className="mb-3 text-xs text-amber-900/80">以下图片默认用于本批次；不同画心的素材可在下方队列中单独覆盖。原画心选传，目标画心必传。</p>
              <div className="grid gap-3 md:grid-cols-2">
                <PaintingPicker label="原产品画心（选填）" file={batchImages.source} disabled={busy} onChange={(source) => setBatchImages((images) => ({ ...images, source }))} />
                <PaintingPicker label="目标产品画心（必填）" file={batchImages.target} disabled={busy} onChange={(target) => setBatchImages((images) => ({ ...images, target }))} />
              </div>
            </div>
          )}
        </section>

        {/* 上传与处理 */}
        <section className="rounded-[22px] border border-black/[0.06] bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_10px_28px_-14px_rgba(15,23,42,0.08)] sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-slate-900">上传与处理</h2>
              <p className="mt-0.5 text-xs text-slate-500">选择本地音视频；普通条目自动生成，复杂素材会停下供你核对</p>
            </div>
            <span className="text-xs text-slate-400 tabular-nums">{rows.length} 条素材 · {doneCount} 条完成</span>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2.5">
            <label className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-dashed border-amber-300 bg-amber-50/60 px-4 text-xs font-semibold text-amber-800 transition-colors hover:border-amber-400 hover:bg-amber-100/70">
              <Upload className="size-3.5" />
              添加本地音视频
              <input
                hidden
                type="file"
                multiple
                accept="audio/*,video/*,.mp3,.wav,.m4a,.mp4,.mov"
                disabled={busy}
                onChange={(e) => {
                  const files = Array.from(e.target.files || []).filter(
                    (file) => file.type.startsWith('audio/') || file.type.startsWith('video/') || /\.(mp3|wav|m4a|mp4|mov)$/i.test(file.name)
                  );
                  setRows((old) => [...old, ...files.map((file) => ({ key: crypto.randomUUID(), file, stage: '待处理' as const }))]);
                  e.target.value = '';
                }}
              />
            </label>

            <button
              type="button"
              disabled={busy || !rows.some((row) => row.stage === '待处理' || row.stage === '失败')}
              onClick={analyzeAll}
              className="h-10 rounded-xl bg-amber-600 px-5 text-xs font-medium text-white shadow-[0_8px_20px_-8px_rgba(217,119,6,0.5)] transition-colors hover:bg-amber-700 disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none"
            >
              开始批量处理
            </button>

            <button
              type="button"
              disabled={busy || !rows.some((row) => row.approved && row.planId && row.stage !== '已完成')}
              onClick={renderAll}
              className="h-10 rounded-xl border border-slate-200 bg-white px-4 text-xs font-medium text-slate-700 transition-colors hover:border-amber-200 hover:bg-amber-50/50 hover:text-amber-800 disabled:opacity-40"
            >
              生成已确认的 MP3
            </button>

            <button
              type="button"
              disabled={busy || !rows.some((row) => row.result)}
              onClick={downloadAll}
              className="h-10 rounded-xl border border-emerald-200 bg-emerald-50/80 px-4 text-xs font-medium text-emerald-700 transition-colors hover:bg-emerald-100/80 disabled:opacity-40"
            >
              打包已完成音频
            </button>

            {archive && (
              <a
                className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-xs font-medium text-white transition-colors hover:bg-emerald-700"
                href={archive.archiveUrl}
                download={archive.fileName}
              >
                <Download className="size-3.5" />
                下载 MP3 合集
              </a>
            )}
          </div>

          {activeRow && (
            <div role="status" aria-live="polite" className="relative mt-4 overflow-hidden rounded-2xl border border-amber-200/80 bg-amber-50/55 p-4">
              <div className="copy-transfer-scan pointer-events-none absolute inset-y-0 left-0 w-1/2 bg-gradient-to-r from-transparent via-amber-300/30 to-transparent" />
              <div className="relative flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-white text-amber-600 shadow-2xs ring-1 ring-amber-200/70">
                    <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" />
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="size-1.5 animate-pulse rounded-full bg-amber-500" />
                      <span className="truncate text-xs font-semibold text-slate-900">
                        {activeRow.stage} · {activeRow.file.name}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {activeRow.detail || '正在准备'} · 已用时 {Math.floor(Math.max(0, now - (activeRow.startedAt || now)) / 60000)}分
                      {String(Math.floor(Math.max(0, now - (activeRow.startedAt || now)) / 1000) % 60).padStart(2, '0')}秒
                    </p>
                  </div>
                </div>
                <span className="font-mono text-lg font-bold tabular-nums text-amber-700">{activeRow.progress ?? 0}%</span>
              </div>
              <div className="relative mt-3 h-2 overflow-hidden rounded-full bg-amber-100">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-amber-500 to-orange-400 transition-[width] duration-700"
                  style={{ width: `${activeRow.progress ?? 0}%` }}
                />
              </div>
            </div>
          )}

          {!activeRow && message && (
            <p className="mt-4 rounded-xl border border-amber-200/70 bg-amber-50/60 px-4 py-2.5 text-xs font-medium text-amber-900">{message}</p>
          )}

          <p className="mt-4 text-xs text-slate-400">
            单条最长 3 分钟；临时音轨保留约 2 小时，页面关闭会停止后续排队任务。
          </p>
        </section>

        {/* 素材队列与文案核对 */}
        {rows.length > 0 && (
          <div className="space-y-4">
            <h2 className="px-1 text-[15px] font-semibold tracking-[-0.015em] text-slate-900">素材队列与文案核对</h2>
            {rows.map((row) => {
              const isRowActive = ['上传中', '分析中', '生成中'].includes(row.stage);
              return (
                <article
                  key={row.key}
                  className={`overflow-hidden rounded-[22px] border bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_10px_28px_-14px_rgba(15,23,42,0.08)] transition-colors sm:p-6 ${
                    isRowActive ? 'border-amber-300' : 'border-black/[0.06]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <span
                        className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${
                          row.stage === '已完成' ? 'bg-emerald-50 text-emerald-600' : 'bg-amber-50 text-amber-700'
                        }`}
                      >
                        {row.stage === '已完成' ? <CheckCircle2 className="size-4" /> : <FileAudio className="size-4" />}
                      </span>
                      <div className="min-w-0">
                        <h3 className="truncate text-sm font-semibold text-slate-900">{row.file.name}</h3>
                        <p
                          className={`mt-0.5 text-xs ${
                            row.stage === '失败' ? 'text-red-600' : row.stage === '待确认' ? 'text-amber-700' : 'text-slate-500'
                          }`}
                        >
                          {row.stage}
                          {row.detail ? ` · ${row.detail}` : ''}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {row.result && (
                        <a
                          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-emerald-700"
                          href={row.result.audioUrl}
                          download={row.result.fileName}
                        >
                          <Download className="size-3.5" />
                          下载 MP3
                        </a>
                      )}
                      {!busy && row.stage === '待处理' && (
                        <button
                          type="button"
                          className="text-xs font-medium text-slate-400 transition-colors hover:text-red-600"
                          onClick={() => setRows((old) => old.filter((item) => item.key !== row.key))}
                        >
                          移除
                        </button>
                      )}
                    </div>
                  </div>

                  {(row.stage === '待处理' || row.stage === '失败') && (
                    <div className="mt-4 rounded-2xl border border-amber-100 bg-amber-50/35 p-3.5">
                      <label className="text-xs font-medium text-slate-600">
                        这条素材的画心
                        <select
                          value={row.imageMode || 'batch'}
                          disabled={busy}
                          className="ml-2 rounded-lg border border-amber-200 bg-white px-2.5 py-1 text-xs text-slate-700 outline-none"
                          onChange={(event) => patch(row.key, { imageMode: event.target.value as Row['imageMode'] })}
                        >
                          <option value="batch">{paintingChanged ? '沿用本批次图片' : '画面相同（默认）'}</option>
                          <option value="same">画面相同，不传图</option>
                          <option value="custom">单独上传图片</option>
                        </select>
                      </label>
                      {row.imageMode === 'custom' && (
                        <div className="mt-3 grid gap-3 md:grid-cols-2">
                          <PaintingPicker
                            label="原画心（选填）"
                            file={row.images?.source || null}
                            disabled={busy}
                            onChange={(source) => patch(row.key, { images: { source, target: row.images?.target || null } })}
                          />
                          <PaintingPicker
                            label="目标画心（必填）"
                            file={row.images?.target || null}
                            disabled={busy}
                            onChange={(target) => patch(row.key, { images: { source: row.images?.source || null, target } })}
                          />
                        </div>
                      )}
                    </div>
                  )}

                  {isRowActive && (
                    <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-amber-100">
                      <div className="h-full rounded-full bg-amber-500 transition-[width] duration-700" style={{ width: `${row.progress ?? 0}%` }} />
                    </div>
                  )}

                  {row.error && <p className="mt-3 text-xs font-medium text-red-600">{row.error}</p>}

                  {row.sourceId && (
                    <label className="mt-3 block text-xs text-slate-500">
                      原素材试听
                      <audio className="mt-1 h-8 w-full max-w-sm" controls src={`/uploads/${row.sourceId}_vt_source`} />
                    </label>
                  )}

                  {row.speakers && row.speakers.length > 1 && (
                    <div className="mt-3 flex flex-wrap gap-3">
                      {row.speakers.map((speaker) => (
                        <label key={speaker.vocalUrl} className="text-xs text-slate-600">
                          {speaker.label} · {speaker.durationSeconds.toFixed(1)} 秒
                          <audio className="mt-1 h-8 w-52" controls src={speaker.vocalUrl} />
                        </label>
                      ))}
                    </div>
                  )}

                  {row.reviewImages && (
                    <div className="mt-4 grid gap-3 md:grid-cols-2">
                      {row.reviewImages.source && <PaintingPicker label="本条原画心" file={row.reviewImages.source} disabled readOnly onChange={() => {}} />}
                      <PaintingPicker label="本条目标画心" file={row.reviewImages.target} disabled readOnly onChange={() => {}} />
                    </div>
                  )}

                  {row.sentences && (
                    <div className="mt-4 space-y-3">
                      {row.sentences.map((sentence, index) => {
                        const changed = sentence.changes.length > 0 || row.revisions?.[index] !== sentence.original;
                        return (
                          <div
                            key={index}
                            className={`rounded-2xl border p-4 text-sm ${
                              changed ? 'border-amber-200/80 bg-amber-50/45' : 'border-black/[0.05] bg-[#f8f9fb]'
                            }`}
                          >
                            <p className="text-xs text-slate-500">
                              {sentence.start.toFixed(1)}–{sentence.end.toFixed(1)} 秒 · 说话人 {sentence.speakerId}
                              {sentence.needsReview ? ' · 需检查长度' : ''}
                            </p>
                            <p className="mt-1.5 text-xs leading-5 text-slate-500">原文：{sentence.original}</p>
                            <input
                              className="mt-2 w-full rounded-xl border border-amber-200/80 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none transition-colors focus:border-amber-400 focus:ring-4 focus:ring-amber-500/10 disabled:opacity-60"
                              aria-label={`第 ${index + 1} 句新文案`}
                              value={row.revisions?.[index] || ''}
                              disabled={busy || row.stage === '已完成'}
                              onChange={(e) => {
                                const revisions = [...(row.revisions || [])];
                                revisions[index] = e.target.value;
                                patch(row.key, { revisions, approved: false, stage: '待确认' });
                              }}
                            />
                            {sentence.changes.length > 0 && (
                              <p className="mt-1.5 text-xs text-amber-800">
                                修改：{sentence.changes.map((change) => `${change.from} → ${change.to}`).join('；')}
                              </p>
                            )}
                          </div>
                        );
                      })}
                      {row.stage !== '已完成' && (
                        <button
                          type="button"
                          disabled={busy}
                          className="rounded-xl bg-amber-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-amber-700 disabled:opacity-40"
                          onClick={() => patch(row.key, { approved: true, stage: '待生成', error: '' })}
                        >
                          确认这条文案
                        </button>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
