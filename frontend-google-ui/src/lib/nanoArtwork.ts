export const NANO_MODEL_ID = 'gemini-nano-banana-3';
export const NANO_PRICES = { '1K': 0.2688, '2K': 0.4032, '4K': 0.9072, '8K': 2.7216 };
export type NanoTier = keyof typeof NANO_PRICES;
export const NANO_UPSCALE_TIERS = ['2K', '4K', '8K'] as const;
export type NanoUpscaleTier = typeof NANO_UPSCALE_TIERS[number];
export const NANO_8K_MIN_PIXELS = 2097152;
export const nanoYuan = (...tiers: NanoTier[]) => tiers.reduce((sum, tier) => sum + NANO_PRICES[tier] * 0.667, 0);
export const NANO_LAYER_DEPOSIT = 7 * nanoYuan('2K');

export function nanoUpscaleOptions(width: number, height: number, current = '') {
  const pixels = width * height;
  return NANO_UPSCALE_TIERS.filter(tier => {
    const edge = Number.parseInt(tier) * 1024;
    return (Number.parseInt(current) || 0) < Number.parseInt(tier)
      && pixels < edge * edge
      && (tier !== '8K' || pixels * 4 > NANO_8K_MIN_PIXELS);
  });
}

export function nanoUpscaleQuote(tier: NanoUpscaleTier, width: number, height: number) {
  const intermediate = tier === '8K' && (width * height <= NANO_8K_MIN_PIXELS || Math.max(width, height) < 2048);
  return { intermediate, price: intermediate ? nanoYuan('2K', tier) : nanoYuan(tier) };
}

export interface ArtworkText {
  value: string;
  color: string;
  font: string;
  x: number;
  y: number;
  size: number;
}

export const artworkFonts = {
  'sans-serif': { label: '黑体', browser: '"PingFang SC", "Microsoft YaHei", sans-serif', photoshop: ['PingFangSC-Regular', 'MicrosoftYaHei', 'SimHei'] },
  'serif': { label: '宋体', browser: '"Songti SC", SimSun, serif', photoshop: ['STSongti-SC-Regular', 'SimSun'] },
  'kaiti': { label: '楷体', browser: 'KaiTi, "Kaiti SC", serif', photoshop: ['KaitiSC-Regular', 'KaiTi'] },
};

export const defaultArtworkText: ArtworkText = { value: '', color: '#161616', font: 'sans-serif', x: 50, y: 50, size: 8 };

export function artworkTextFont(font: string) {
  return artworkFonts[font as keyof typeof artworkFonts] || artworkFonts['sans-serif'];
}

export async function artworkTextOverlay(layer: ArtworkText, width: number, height: number) {
  const value = layer.value.trim();
  if (!value) return undefined;
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) throw new Error('浏览器无法准备画稿文字层');
  const font = `${width * layer.size / 100}px ${artworkTextFont(layer.font).browser}`;
  await document.fonts.load(font, value);
  context.font = font;
  context.textAlign = 'center';
  const metrics = context.measureText(value);
  const x = width * layer.x / 100;
  const y = height * layer.y / 100;
  const left = Math.max(0, Math.floor(x - metrics.actualBoundingBoxLeft - 2));
  const top = Math.max(0, Math.floor(y - metrics.actualBoundingBoxAscent - 2));
  const right = Math.min(width, Math.ceil(x + metrics.actualBoundingBoxRight + 2));
  const bottom = Math.min(height, Math.ceil(y + metrics.actualBoundingBoxDescent + 2));
  if (right <= left || bottom <= top) return undefined;
  canvas.width = right - left;
  canvas.height = bottom - top;
  context.font = font;
  context.textAlign = 'center';
  context.fillStyle = layer.color;
  context.fillText(value, x - left, y - top);
  const png = canvas.toDataURL('image/png');
  canvas.width = canvas.height = 0;
  if (png === 'data:,') throw new Error('浏览器无法准备画稿文字层');
  return { png, left, top };
}

export async function renderArtworkPng(url: string, layer: ArtworkText) {
  const image = new Image();
  image.src = url;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  try {
    const context = canvas.getContext('2d');
    if (!context) throw new Error('当前浏览器无法合成带字 PNG');
    context.drawImage(image, 0, 0);
    const overlay = await artworkTextOverlay(layer, canvas.width, canvas.height);
    if (overlay) {
      const text = new Image();
      text.src = overlay.png;
      await text.decode();
      context.drawImage(text, overlay.left, overlay.top);
    }
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('浏览器未能导出带字 PNG');
    return blob;
  } finally {
    canvas.width = canvas.height = 0;
  }
}

const artworkTextKey = (id: number, index: number) => `image-artwork-text:${id}:${index}`;

export function getArtworkText(id: number, index: number): ArtworkText {
  try {
    const raw = localStorage.getItem(artworkTextKey(id, index));
    return raw ? { ...defaultArtworkText, ...JSON.parse(raw) } : defaultArtworkText;
  } catch {
    return defaultArtworkText;
  }
}

export function storeArtworkText(id: number, index: number, layer: ArtworkText) {
  try {
    localStorage.setItem(artworkTextKey(id, index), JSON.stringify(layer));
  } catch {
    // The open editor can still export the current layer.
  }
}

export function artworkResultUrl(id: number, index: number) {
  return `/api/image/tasks/${id}/results/${index}`;
}

export function downloadArtwork(url: string, name?: string) {
  const link = document.createElement('a');
  link.href = url;
  if (name) link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

export function downloadArtworkBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  downloadArtwork(url, name);
  window.setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export function photoshopArtworkScript(layer: ArtworkText, id: number, index: number) {
  const js = (value: string) => JSON.stringify(value).replace(/[^ -~]/g, (char) => '\\u' + char.charCodeAt(0).toString(16).padStart(4, '0'));
  const fonts = artworkTextFont(layer.font).photoshop.map(js).join(', ');
  return `#target photoshop
(function () {
  var base = File.openDialog(${js(`选择画稿底图 artwork-${id}-${index + 1}（先在平台下载原图）`)});
  if (!base) return;
  var doc = app.open(base);
  var rulerUnits = app.preferences.rulerUnits;
  try {
    app.preferences.rulerUnits = Units.PIXELS;
    if (${js(layer.value.trim())}) {
      var layer = doc.artLayers.add();
      layer.kind = LayerKind.TEXT;
      layer.name = ${js('可编辑文字')};
      var item = layer.textItem;
      item.contents = ${js(layer.value.trim())};
      item.justification = Justification.CENTER;
      var fonts = [${fonts}];
      var appliedFont = false;
      for (var i = 0; i < fonts.length; i++) {
        try { item.font = fonts[i]; appliedFont = item.font === fonts[i]; if (appliedFont) break; } catch (_) {}
      }
      if (!appliedFont) alert(${js('未找到所选字体，已保留可编辑文字。可在 Photoshop 中选用已安装的字体。')});
      item.size = UnitValue(doc.width.as('px') * ${Number(layer.size)} / 100 * 72 / doc.resolution, 'pt');
      item.position = [UnitValue(doc.width.as('px') * ${Number(layer.x)} / 100, 'px'), UnitValue(doc.height.as('px') * ${Number(layer.y)} / 100, 'px')];
      var color = new SolidColor();
      color.rgb.hexValue = ${js(layer.color.slice(1))};
      item.color = color;
    }
    var target = File.saveDialog(${js('保存可编辑 PSD')});
    if (!target) return;
    if (!/\\.psd$/i.test(target.name)) target = new File(target.fsName + '.psd');
    var options = new PhotoshopSaveOptions();
    options.layers = true;
    doc.saveAs(target, options, true, Extension.LOWERCASE);
  } finally {
    app.preferences.rulerUnits = rulerUnits;
  }
})();
`;
}
