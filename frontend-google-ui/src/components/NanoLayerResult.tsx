import { useState } from 'react';
import { Download, Loader2 } from 'lucide-react';
import type { ImageTask } from '@/src/lib/image';
import { artworkResultUrl, artworkTextFont, downloadArtworkBlob, getArtworkText } from '@/src/lib/nanoArtwork';
import type { ArtworkPsdLayer } from '@/src/lib/artworkPsd';

function loadLayer(url: string, name: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`无法读取「${name}」，请检查图层图片是否已过期`));
    image.src = url;
  });
}

export default function NanoLayerResult({ task }: { task: ImageTask }) {
  const [hidden, setHidden] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [previewUnavailable, setPreviewUnavailable] = useState(false);
  const [dimensions, setDimensions] = useState<{ width: number; height: number }>();
  const artworkText = task.nano?.source_task_id ? getArtworkText(task.nano.source_task_id, task.nano.source_index ?? 0) : undefined;
  const layerUrls = task.result_urls.map((_, position) => artworkResultUrl(task.id, position) + '?download=1');
  const names = task.result_urls.map((_, position) => position === 0 ? '背景' : `前景 ${position}`);

  async function exportPsd() {
    setBusy(true);
    setError('');
    const plate = document.createElement('canvas');
    const composite = document.createElement('canvas');
    try {
      const background = await loadLayer(layerUrls[0], names[0]);
      const { naturalWidth: width, naturalHeight: height } = background;
      if (!width || !height || width * height > 4_300_000 || Math.max(width, height) > 8192) {
        throw new Error('上游返回的图层尺寸超出 2K 分层范围');
      }
      plate.width = composite.width = width;
      plate.height = composite.height = height;
      const plateContext = plate.getContext('2d', { willReadFrequently: true });
      const compositeContext = composite.getContext('2d');
      if (!plateContext || !compositeContext) throw new Error('当前浏览器无法生成 PSD');
      const layers: ArtworkPsdLayer[] = [];
      for (const [position, url] of layerUrls.entries()) {
        const image = position === 0 ? background : await loadLayer(url, names[position]);
        if (image.naturalWidth !== width || image.naturalHeight !== height) {
          throw new Error(`「${names[position]}」的画布尺寸与背景不一致，请重新分层`);
        }
        plateContext.clearRect(0, 0, width, height);
        plateContext.drawImage(image, 0, 0);
        const pixels = plateContext.getImageData(0, 0, width, height).data;
        let hasTransparency = false;
        let hasContent = false;
        for (let offset = 3; offset < pixels.length; offset += 4) {
          hasTransparency ||= pixels[offset] < 255;
          hasContent ||= pixels[offset] > 0;
          if (hasTransparency && hasContent) break;
        }
        if (position === 0 ? hasTransparency : !hasTransparency || !hasContent) {
          throw new Error(`「${names[position]}」缺少有效的${position === 0 ? '不透明底图' : '透明前景'}，请重新分层`);
        }
        layers.push({ name: names[position], pixels });
        compositeContext.drawImage(plate, 0, 0);
      }
      if (artworkText?.value.trim()) {
        plateContext.clearRect(0, 0, width, height);
        plateContext.font = `${width * artworkText.size / 100}px ${artworkTextFont(artworkText.font).browser}`;
        await document.fonts.load(plateContext.font, artworkText.value);
        plateContext.fillStyle = artworkText.color;
        plateContext.textAlign = 'center';
        plateContext.fillText(artworkText.value.trim(), width * artworkText.x / 100, height * artworkText.y / 100);
        layers.push({ name: '平台文字（像素层）', pixels: plateContext.getImageData(0, 0, width, height).data });
        compositeContext.drawImage(plate, 0, 0);
      }
      const { writeArtworkPsd } = await import('@/src/lib/artworkPsd');
      const merged = compositeContext.getImageData(0, 0, width, height).data;
      downloadArtworkBlob(writeArtworkPsd(width, height, layers, merged), `artwork-${task.id}-layers.psd`);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '无法导出分层 PSD');
    } finally {
      plate.width = plate.height = composite.width = composite.height = 0;
      setBusy(false);
    }
  }

  return (
    <div className="max-w-lg space-y-2.5">
      <div className="relative isolate overflow-hidden rounded-lg bg-slate-200">
        {layerUrls.map((url, position) => (
          <img key={url} src={url} alt={position === 0 ? '分层合成预览' : ''} loading="lazy"
            onError={() => setPreviewUnavailable(true)}
            onLoad={position === 0 ? ({ currentTarget }) => setDimensions({ width: currentTarget.naturalWidth, height: currentTarget.naturalHeight }) : undefined}
            className={`${position === 0 ? 'relative block h-auto w-full' : 'absolute inset-0 size-full'} ${hidden.includes(position) ? 'invisible' : ''}`} />
        ))}
        {dimensions && artworkText?.value.trim() && !hidden.includes(names.length) && (
          <svg className="pointer-events-none absolute inset-0 size-full" viewBox={`0 0 ${dimensions.width} ${dimensions.height}`} aria-hidden="true">
            <text x={`${artworkText.x}%`} y={`${artworkText.y}%`} textAnchor="middle" fill={artworkText.color}
              fontFamily={artworkTextFont(artworkText.font).browser} fontSize={dimensions.width * artworkText.size / 100}>{artworkText.value.trim()}</text>
          </svg>
        )}
      </div>
      <fieldset className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-700">
        <legend className="mb-1">预览图层</legend>
        {(artworkText?.value.trim() ? [...names, '平台文字'] : names).map((name, position) => (
          <label key={name} className="inline-flex items-center gap-1">
            <input type="checkbox" checked={!hidden.includes(position)} onChange={(event) => {
              const visible = event.currentTarget.checked;
              setHidden((previous) => visible ? previous.filter((item) => item !== position) : [...previous, position]);
            }} />{name}
          </label>
        ))}
      </fieldset>
      <button type="button" disabled={busy} onClick={() => void exportPsd()}
        className="inline-flex min-h-9 bg-indigo-600 text-white hover:bg-indigo-700 items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold disabled:opacity-50">
        {busy ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
        {busy ? '正在合成 PSD…' : '下载分层 PSD'}
      </button>
      <p className="text-xs text-slate-500">
        下载包含全部图层。{artworkText?.value.trim() ? '平台添加的文字随 PSD 导出为独立像素层。' : ''}
        {task.nano?.actual_cny != null ? ` 实扣 ¥${task.nano.actual_cny.toFixed(2)}。` : ''}
      </p>
      {(error || previewUnavailable) && <p role="alert" className="text-xs text-rose-700">{error || '部分图层无法预览，图片地址可能已过期。'}</p>}
    </div>
  );
}
