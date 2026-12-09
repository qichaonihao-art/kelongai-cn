export const NANO_IMAGE_MODEL = 'gemini-nano-banana-3';
export const NANO_RESOLUTIONS = { '1K': 0.2688, '2K': 0.4032, '4K': 0.9072, '8K': 2.7216 };
const YUAN_PER_USD = 6.67;
const YUAN_PER_CREDIT = YUAN_PER_USD / 10;
export const NANO_UPSCALE_MIN_PIXELS = 2097152;
const ASPECT_RATIOS = new Set(['auto', '1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9', '1:4', '4:1', '1:8', '8:1']);

export function nanoEstimate(...tiers) {
  return Number(tiers.reduce((total, tier) => total + NANO_RESOLUTIONS[tier] * YUAN_PER_CREDIT, 0).toFixed(4));
}

export function nanoActualCost(task) {
  for (const [amount, rate] of [[task.credits_cost, YUAN_PER_CREDIT], [task.cost, YUAN_PER_USD]]) {
    if (amount != null && amount !== '' && Number.isFinite(Number(amount)) && Number(amount) >= 0) {
      return Number(amount) * rate;
    }
  }
  return null;
}

export function nanoPngDimensions(bytes) {
  if (bytes.length < 24 || bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' ||
      bytes.toString('ascii', 12, 16) !== 'IHDR') return null;
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

export function isNanoImageDataUrl(url) {
  return typeof url === 'string' && /^data:image\/(png|jpeg|webp);base64,/i.test(url) && url.length <= 27962054;
}

export function planNanoImage({ body, sourceUrl, sourceSize }) {
  const prompt = String(body.prompt || '').trim();
  const action = body.nano_action || 'generate';
  let size = String(body.size || '1:1');
  let resolution = String(body.resolution || '1K').toUpperCase();
  const payload = { model: NANO_IMAGE_MODEL, n: 1, output_format: 'png' };
  let intermediate = false;
  let tier;
  if (action === 'generate') {
    if (!prompt) throw new Error('请输入提示词');
    if (!ASPECT_RATIOS.has(size) || !Object.hasOwn(NANO_RESOLUTIONS, resolution)) throw new Error('Nano Banana 3 不支持此比例或分辨率');
    const images = Array.isArray(body.image_urls) ? body.image_urls : [];
    if (images.length > 14 || images.some((url) => !isNanoImageDataUrl(url)) ||
        images.reduce((total, url) => total + url.length, 0) > 64 * 1024 * 1024 * 4 / 3) {
      throw new Error('参考图须为 PNG、JPEG 或 WebP，最多 14 张，每张不超过 20MB，合计不超过 64MB');
    }
    Object.assign(payload, { prompt, size, resolution, thinking_level: resolution === '1K' ? 'minimal' : 'medium' });
    if (images.length) payload.image_urls = images;
    if (body.background === 'transparent') payload.background = 'transparent';
    tier = resolution;
  } else {
    const width = Number(body.source_width);
    const height = Number(body.source_height);
    if (!sourceUrl || !Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width > 16384 || height > 16384) {
      throw new Error('无法读取来源图片，请重新打开精修窗口');
    }
    size = sourceSize || 'auto';
    const pixels = width * height;
    payload.image_urls = [sourceUrl];
    if (action === 'mask') {
      if (!prompt) throw new Error('请输入局部修改要求');
      if (pixels < 250000 || pixels > 4194304 || width / height < 1 / 8 || width / height > 8) {
        throw new Error('局部精修支持 25 万到 419 万像素，请选择符合范围的草稿');
      }
      const mask = String(body.mask_url || '');
      const prefix = 'data:image/png;base64,';
      const dimensions = mask.startsWith(prefix) && mask.length < 8 * 1024 * 1024
        ? nanoPngDimensions(Buffer.from(mask.slice(prefix.length, prefix.length + 40), 'base64')) : null;
      if (!dimensions || dimensions.width !== width || dimensions.height !== height) throw new Error('圈选蒙版必须与来源图片尺寸一致');
      Object.assign(payload, { prompt, mask_url: mask });
      resolution = pixels <= 1048576 ? '1K' : '2K';
      tier = resolution;
    } else if (action === 'upscale') {
      if (width / height < 1 / 8 || width / height > 8) throw new Error('超分图片比例须在 1:8 到 8:1 之间');
      if (pixels >= 8192 * 8192) throw new Error('该图片已经达到 8K 档面积');
      if (pixels * 4 <= NANO_UPSCALE_MIN_PIXELS) throw new Error('图片尺寸过小，放大到 2 倍仍无法满足 8K 门槛。请使用更高清的底图');
      intermediate = pixels <= NANO_UPSCALE_MIN_PIXELS || Math.max(width, height) < 2048;
      tier = intermediate ? '2K' : '8K';
      resolution = '8K';
      Object.assign(payload, { task: 'upscale', resolution: tier });
    } else {
      throw new Error('不支持此图片操作');
    }
  }
  const estimatedCny = intermediate ? nanoEstimate('2K', '8K') : nanoEstimate(tier);
  return { payload, action, size, resolution, tier, intermediate, estimatedCny, heavy: resolution === '8K' };
}
