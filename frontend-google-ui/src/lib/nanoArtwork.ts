export const NANO_MODEL_ID = 'gemini-nano-banana-3';
export const NANO_PRICES = { '1K': 0.2688, '2K': 0.4032, '4K': 0.9072, '8K': 2.7216 };
export type NanoTier = keyof typeof NANO_PRICES;
export const NANO_8K_MIN_PIXELS = 2097152;
export const nanoYuan = (...tiers: NanoTier[]) => tiers.reduce((sum, tier) => sum + NANO_PRICES[tier] * 0.667, 0);
export const NANO_LAYER_DEPOSIT = 7 * nanoYuan('2K');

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
