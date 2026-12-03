// Separate local model/task identities prevent polling official tasks through the relay.
export const APIMART_WAN_MODEL = 'apimart-wan3.0-video';
export const APIMART_WAN_TASK_PREFIX = 'apimart-wan3_';
export const isWanVideoModel = model => model === 'wan3.0-video' || model === APIMART_WAN_MODEL;
export const encodeApimartWanTaskId = id => `${APIMART_WAN_TASK_PREFIX}${id}`;
export const isApimartWanTaskId = id => String(id || '').startsWith(APIMART_WAN_TASK_PREFIX);
export const decodeApimartWanTaskId = id => String(id).slice(APIMART_WAN_TASK_PREFIX.length);

export function buildApimartWanPayload({ prompt, media = [], resolution, ratio, duration, audio, watermark = false }) {
  if (prompt.length > 20000) throw Object.assign(new Error('第三方万相3提示词超过20000字符，请精简后重试，避免被平台截断。'), { statusCode: 400 });
  for (const item of media) {
    if (!/^https?:\/\//i.test(item.url || '')) throw Object.assign(new Error('第三方万相3参考素材必须使用公网地址'), { statusCode: 400 });
  }
  return {
    model: 'wan3.0-video', prompt, resolution: resolution.toUpperCase(), size: ratio,
    duration, audio, watermark, prompt_extend: false,
    // Multiple product views are references, never first/last frames.
    generation_type: 'reference',
    ...(media.some(m => m.type === 'reference_image') ? { image_urls: media.filter(m => m.type === 'reference_image').map(m => m.url) } : {}),
    ...(media.some(m => m.type === 'reference_video') ? { video_urls: media.filter(m => m.type === 'reference_video').map(m => m.url) } : {}),
    ...(media.some(m => m.type === 'reference_audio') ? { audio_urls: media.filter(m => m.type === 'reference_audio').map(m => m.url) } : {}),
  };
}
export function normalizeApimartWanTask(payload) {
  const task = payload?.data;
  if (!task || typeof task.status !== 'string') throw new Error('第三方万相3未返回有效任务状态');
  const videos = task.result?.videos || [];
  const first = videos[0];
  const url = typeof first === 'string' ? first : first?.url;
  return {
    status: task.status.toLowerCase(), videoUrl: Array.isArray(url) ? url[0] || '' : url || '',
    errorMessage: task.error?.message || task.error_message || task.message || '',
    createdAt: task.created, updatedAt: task.completed,
    // Recovery must have matching evidence; do not invent prompt/timestamps.
    originalPrompt: task.prompt || '', payload,
  };
}
