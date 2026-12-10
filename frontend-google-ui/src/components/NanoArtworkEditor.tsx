import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { Brush, Download, Layers, Loader2, RotateCcw, Type, X, ZoomIn } from 'lucide-react';
import { createImageTask, getImageTaskPreviewUrl, type ImageTask } from '@/src/lib/image';
import { artworkFonts, artworkResultUrl, artworkTextFont, downloadArtworkBlob, getArtworkText, NANO_8K_MIN_PIXELS, NANO_LAYER_DEPOSIT, NANO_MODEL_ID, nanoYuan, photoshopArtworkScript, storeArtworkText, type ArtworkText } from '@/src/lib/nanoArtwork';

const button = 'inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50';
const input = 'w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800';
const primary = 'inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50';
type Dimensions = { width: number; height: number };

function loadArtwork(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('原图无法读取，请检查上游图片是否已过期'));
    image.src = url;
  });
}

export default function NanoArtworkEditor({ task, index, onClose, onTask, onDownload }: {
  task: ImageTask;
  index: number;
  onClose: () => void;
  onTask: (task: ImageTask) => void;
  onDownload: () => void;
}) {
  const [mode, setMode] = useState<'mask' | 'text' | 'export'>(() => task.resolution.toLowerCase() === '8k' ? 'export' : 'mask');
  const [dimensions, setDimensions] = useState<Dimensions>();
  const [layer, setLayer] = useState(() => getArtworkText(task.id, index));
  const [prompt, setPrompt] = useState('');
  const [layerPrompt, setLayerPrompt] = useState('');
  const [brush, setBrush] = useState(5);
  const [marked, setMarked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sizeError, setSizeError] = useState('');
  const dialogRef = useRef<HTMLDialogElement>(null);
  const mask = useRef<HTMLCanvasElement>(null);
  const stroke = useRef<{ x: number; y: number } | null>(null);
  const original = artworkResultUrl(task.id, index);
  const preview = getImageTaskPreviewUrl(task, index, task.result_urls[index]);
  const full = original + '?download=1';
  const pixels = dimensions ? dimensions.width * dimensions.height : 0;
  const canMask = dimensions && pixels >= 250000 && pixels <= 4194304 &&
    dimensions.width / dimensions.height >= 1 / 8 && dimensions.width / dimensions.height <= 8;
  const at8K = task.resolution.toLowerCase() === '8k' || pixels >= 8192 * 8192;
  const needsIntermediate = Boolean(dimensions && (pixels <= NANO_8K_MIN_PIXELS || Math.max(dimensions.width, dimensions.height) < 2048));
  const upscaleEstimate = needsIntermediate ? nanoYuan('2K', '8K') : nanoYuan('8K');

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const opener = document.activeElement;
    dialog.showModal();
    return () => {
      dialog.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch(original + '?dimensions=1', { signal: controller.signal });
        if (response.ok) {
          const data = await response.json() as Dimensions;
          setDimensions(data);
        } else if (task.resolution.toLowerCase() !== '8k') {
          const image = await loadArtwork(full);
          if (!controller.signal.aborted) setDimensions({ width: image.naturalWidth, height: image.naturalHeight });
        } else {
          throw new Error('无法读取原图尺寸');
        }
      } catch (err) {
        if (!controller.signal.aborted) setSizeError(err instanceof Error ? err.message : '无法读取原图尺寸');
      }
    })();
    return () => controller.abort();
  }, [original, full, task.resolution]);

  function updateLayer(fields: Partial<ArtworkText>) {
    const next = { ...layer, ...fields };
    setLayer(next);
    storeArtworkText(task.id, index, next);
  }

  function draw(event: PointerEvent<HTMLCanvasElement>, start: boolean) {
    if ((!start && stroke.current === null) || event.button > 0) return;
    const canvas = event.currentTarget;
    const context = canvas.getContext('2d');
    if (!context) return;
    if (start) canvas.setPointerCapture(event.pointerId);
    const box = canvas.getBoundingClientRect();
    const point = { x: (event.clientX - box.left) * canvas.width / box.width, y: (event.clientY - box.top) * canvas.height / box.height };
    const previous = stroke.current || point;
    context.fillStyle = context.strokeStyle = '#f97316';
    context.lineWidth = Math.max(2, canvas.width * brush / 100);
    context.lineCap = context.lineJoin = 'round';
    context.beginPath();
    context.arc(point.x, point.y, context.lineWidth / 2, 0, Math.PI * 2);
    context.fill();
    context.beginPath();
    context.moveTo(previous.x, previous.y);
    context.lineTo(point.x, point.y);
    context.stroke();
    stroke.current = point;
    setMarked(true);
  }

  function resetMask() {
    const canvas = mask.current;
    if (canvas) canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
    stroke.current = null;
    setMarked(false);
  }

  async function prepareMask() {
    const canvas = mask.current;
    if (!canvas || !marked) throw new Error('请先在图上涂选要修改的位置');
    const image = await loadArtwork(full);
    const result = document.createElement('canvas');
    result.width = canvas.width;
    result.height = canvas.height;
    const context = result.getContext('2d', { willReadFrequently: true });
    const selection = canvas.getContext('2d');
    if (!context || !selection) throw new Error('浏览器无法创建蒙版');
    context.drawImage(image, 0, 0);
    const source = context.getImageData(0, 0, result.width, result.height).data;
    const binary = selection.getImageData(0, 0, result.width, result.height);
    for (let offset = 0; offset < source.length; offset += 4) {
      if (source[offset + 3] !== 255) throw new Error('局部精修要求底图不含透明像素，请选用不透明版本');
      const color = binary.data[offset + 3] >= 128 ? 255 : 0;
      binary.data[offset] = binary.data[offset + 1] = binary.data[offset + 2] = color;
      binary.data[offset + 3] = 255;
    }
    context.putImageData(binary, 0, 0);
    return result.toDataURL('image/png');
  }

  async function submit(action: 'mask' | 'upscale' | 'layers', clearText = false) {
    if (!dimensions || busy) return;
    setError('');
    setBusy(true);
    try {
      const result = await createImageTask(
        clearText ? '只清除蒙版范围内的旧文字，用周围相同的底色和纹理自然补全。保持构图、画面风格和其他元素，不添加任何新字。' : action === 'layers' ? layerPrompt.trim() : prompt.trim(),
        task.size, action, undefined, undefined, {
          model: NANO_MODEL_ID, nanoAction: action, source: { id: task.id, index, ...dimensions },
          ...(action === 'mask' ? { mask: await prepareMask() } : {}),
        },
      );
      if (layer.value.trim() && action !== 'layers') storeArtworkText(result.id, 0, layer);
      onTask(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : '提交任务失败');
    } finally {
      setBusy(false);
    }
  }

  async function exportPng() {
    if (busy) return;
    setError('');
    setBusy(true);
    try {
      const image = await loadArtwork(full);
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('浏览器无法合成原图，可使用 Photoshop 脚本导出');
      const fontSize = canvas.width * layer.size / 100;
      context.drawImage(image, 0, 0);
      context.font = `${fontSize}px ${artworkTextFont(layer.font).browser}`;
      await document.fonts.load(context.font, layer.value);
      context.fillStyle = layer.color;
      context.textAlign = 'center';
      context.textBaseline = 'alphabetic';
      context.fillText(layer.value.trim(), canvas.width * layer.x / 100, canvas.height * layer.y / 100);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
      canvas.width = canvas.height = 0;
      if (!blob) throw new Error('浏览器未能导出 PNG，可使用 Photoshop 脚本导出');
      downloadArtworkBlob(blob, `artwork-${task.id}-${index + 1}-文字版.png`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '下载失败');
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="nano-artwork-title"
      aria-busy={busy}
      className="workbench-ice-image-dialog m-auto max-h-[94dvh] w-[calc(100%_-_1.5rem)] max-w-5xl overflow-hidden rounded-2xl bg-white p-0 shadow-2xl backdrop:bg-slate-950/70 backdrop:backdrop-blur-sm"
      onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}
      onClick={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}
    >
      <section className="flex max-h-[94dvh] w-full flex-col overflow-hidden">
        <header className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
          <div>
            <h2 id="nano-artwork-title" className="font-semibold text-slate-950">精修与定稿</h2>
            <p className="mt-1 text-xs text-slate-500">版本 #{task.id}{dimensions ? ` · ${dimensions.width} × ${dimensions.height}` : ''}</p>
          </div>
          <button type="button" className={button} aria-label="关闭精修窗口" disabled={busy} onClick={onClose}><X size={16} /></button>
        </header>
        <div className="grid min-h-0 overflow-y-auto md:grid-cols-[1fr_19rem]">
          <div className="flex min-h-40 items-center justify-center bg-slate-100 p-4">
            <div className="relative overflow-hidden rounded-lg bg-slate-200 shadow-sm">
              <img src={preview} alt="画稿预览" className="block max-h-[62vh] max-w-full select-none object-contain" draggable={false} />
              {canMask && (
                <canvas
                  ref={mask}
                  width={dimensions!.width}
                  height={dimensions!.height}
                  aria-label="涂选需修改的画面区域"
                  className={`absolute inset-0 h-full w-full touch-none opacity-55 ${mode === 'mask' ? 'cursor-crosshair' : 'hidden'}`}
                  onPointerDown={(event) => draw(event, true)}
                  onPointerMove={(event) => draw(event, false)}
                  onPointerUp={() => { stroke.current = null; }}
                  onLostPointerCapture={() => { stroke.current = null; }}
                  onPointerCancel={() => { stroke.current = null; }}
                />
              )}
              {dimensions && layer.value.trim() && mode !== 'mask' && (
                <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox={`0 0 ${dimensions.width} ${dimensions.height}`}>
                  <text x={`${layer.x}%`} y={`${layer.y}%`} textAnchor="middle" fill={layer.color} fontFamily={artworkTextFont(layer.font).browser} fontSize={dimensions.width * layer.size / 100}>{layer.value.trim()}</text>
                </svg>
              )}
            </div>
          </div>
          <aside className="space-y-4 p-4 text-sm text-slate-700">
            <div className="grid grid-cols-3 gap-1">
              {([['mask', Brush, '圈选'], ['text', Type, '改字'], ['export', ZoomIn, '定稿']] as const).map(([value, Icon, label]) => (
                <button type="button" className={mode === value ? primary : button} aria-pressed={mode === value} key={value} disabled={busy} onClick={() => { setMode(value); setError(''); }}><Icon size={14} />{label}</button>
              ))}
            </div>
            {mode === 'mask' && (
              <div className="space-y-3">
                {canMask ? <>
                  <label className="flex items-center gap-2 text-xs">画笔大小<input type="range" className="min-w-0 flex-1" min={1} max={25} value={brush} onChange={(event) => setBrush(Number(event.target.value))} /></label>
                  <textarea className={input} rows={3} value={prompt} onChange={(event) => setPrompt(event.target.value)} placeholder="例如：把圈内的红色花瓣改成米白色" aria-label="局部修改要求" />
                  <div className="flex flex-wrap gap-1.5">
                    <button type="button" className={primary} disabled={busy || !marked || !prompt.trim()} onClick={() => void submit('mask')}>生成新版本</button>
                    <button type="button" className={button} disabled={!marked || busy} onClick={resetMask}><RotateCcw size={14} />清除圈选</button>
                  </div>
                  <button type="button" className={button} disabled={!marked || busy} onClick={() => void submit('mask', true)}>清除圈内旧字</button>
                  <p className="text-xs text-slate-500">此次预计约 ¥{nanoYuan(pixels <= 1048576 ? '1K' : '2K').toFixed(2)}，原图保留在历史记录。</p>
                </> : <p className="text-xs text-slate-500">{dimensions ? '圈选适用于 25 万到 419 万像素的不透明图片。画稿定版前可回到草稿精修。' : '正在读取原图尺寸…'}</p>}
              </div>
            )}
            {mode === 'text' && (
              <div className="space-y-3">
                <input className={input} value={layer.value} maxLength={80} onChange={(event) => updateLayer({ value: event.target.value })} placeholder="输入画面上要显示的文字" aria-label="画稿文字" />
                <div className="flex items-center gap-2">
                  <select className={input} value={layer.font} onChange={(event) => updateLayer({ font: event.target.value })} aria-label="文字字体">
                    {Object.entries(artworkFonts).map(([key, font]) => <option key={key} value={key}>{font.label}</option>)}
                  </select>
                  <label className="flex items-center gap-1 whitespace-nowrap text-xs">色值<input className="w-20 rounded-md border border-slate-200 px-1.5 py-2" key={layer.color} defaultValue={layer.color} maxLength={7} onBlur={(event) => {
                    const value = event.target.value.trim();
                    const hex = value.startsWith('#') ? value : '#' + value;
                    if (/^#[a-f0-9]{6}$/i.test(hex)) updateLayer({ color: hex }); else event.target.value = layer.color;
                  }} /></label>
                </div>
                {([['x', '左右', 1, 99], ['y', '上下', 1, 99], ['size', '字号', 1, 30]] as const).map(([name, label, min, max]) => (
                  <label key={name} className="flex items-center gap-2 text-xs">{label}<input type="range" className="flex-1" min={min} max={max} value={layer[name]} onChange={(event) => updateLayer({ [name]: Number(event.target.value) })} /><span className="w-7 text-right">{layer[name]}%</span></label>
                ))}
                <p className="text-xs text-slate-500">文字会随新版本保留在当前设备。要替换原图里的字，先在圈选中清除旧字。</p>
                <button type="button" className={primary} onClick={() => setMode('export')}>前往定稿</button>
              </div>
            )}
            {mode === 'export' && (
              <div className="space-y-3">
                {!at8K && <div className="space-y-1.5">
                  <button type="button" className={primary} disabled={busy || !dimensions} onClick={() => void submit('upscale')}><ZoomIn size={15} />按原比例超分到 8K</button>
                  {dimensions && <p className="text-xs text-slate-500">预计约 ¥{upscaleEstimate.toFixed(2)}{needsIntermediate ? '，含 2K 中间图' : ''}。可切换页面等待后台完成。</p>}
                </div>}
                <div className="space-y-1.5 border-y border-slate-200 py-3">
                  <label className="block text-xs font-semibold" htmlFor="nano-layer-elements">想单独编辑的元素</label>
                  <input id="nano-layer-elements" className={input} value={layerPrompt} maxLength={240} disabled={busy} onChange={(event) => setLayerPrompt(event.target.value)} placeholder="例如：牡丹、喜鹊、枝叶（可留空自动识别）" />
                  <button type="button" className={primary} disabled={busy || !dimensions} onClick={() => void submit('layers')}><Layers size={14} />AI 分层</button>
                  <p className="text-xs text-slate-500">2K 分层，预扣约 ¥{NANO_LAYER_DEPOSIT.toFixed(2)}，按实际用量结算。完成后可在生成记录里预览并下载 PSD。</p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button type="button" className={button} onClick={onDownload}><Download size={14} />原图</button>
                  <button type="button" className={button} disabled={busy || !layer.value.trim()} onClick={() => void exportPng()}>带字 PNG</button>
                  <button type="button" className={button} onClick={() => downloadArtworkBlob(new Blob([photoshopArtworkScript(layer, task.id, index)], { type: 'text/plain' }), `artwork-${task.id}-${index + 1}-photoshop.jsx`)}>Photoshop 脚本</button>
                </div>
                <p className="text-xs text-slate-500">下载原图和脚本。在 Photoshop 的「文件 → 脚本 → 浏览」中运行脚本，选择同版本原图，即可保存底图和可编辑文字层的 PSD。</p>
              </div>
            )}
            {busy && <p className="flex items-center gap-1.5 text-xs text-blue-600"><Loader2 size={14} className="animate-spin" />正在准备，请稍候…</p>}
            {(error || sizeError) && <p role="alert" className="text-xs text-rose-600">{error || sizeError}</p>}
          </aside>
        </div>
      </section>
    </dialog>
  );
}
