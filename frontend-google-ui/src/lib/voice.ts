export type VoicePlatform = 'zhipu' | 'aliyun' | 'volcengine' | 'siliconflow';

export interface VoiceConfigStatus {
  reachable: boolean;
  zhipuApiKey: boolean;
  aliyunApiKey: boolean;
  siliconFlowApiKey: boolean;
  volcAppKey: boolean;
  volcAccessKey: boolean;
  volcSpeakerId: boolean;
  volcSpeakerSlotTotal: number;
  volcSpeakerSlotUsed: number;
  volcSpeakerSlotAvailable: number;
  volcSpeakerSlotUnknown: number;
  volcSpeakerSlotSource: 'local' | 'volcengine';
  mockMode: boolean;
}

export interface ClonedVoice {
  id: string;
  name: string;
  provider: VoicePlatform;
  providerLabel: string;
  remoteVoiceId: string;
  engineModel: string;
  resourceId?: string;
  createdAt: string;
}

export interface GeneratedAudio {
  id: string;
  text: string;
  timestamp: string;
  duration: string;
  audioUrl: string;
  voiceName: string;
  providerLabel: string;
  engineModel: string;
  speechRate: number;
  speechRateSupported: boolean;
}

export interface VoiceCredentials {
  apiKey?: string;
  speakerId?: string;
}

const ALIYUN_TARGET_MODEL = 'qwen-audio-3.1-tts-flash';
const MOCK_ALIYUN_TARGET_MODEL = 'mock-cosyvoice';
const VOLC_RESOURCE_ID = 'seed-icl-2.0';
const SILICONFLOW_VOICE_MODEL = 'FunAudioLLM/CosyVoice2-0.5B';
const SILICONFLOW_RESPONSE_FORMAT = 'wav';

export function isRetiredAliyunVoice(voice: ClonedVoice) {
  return voice.provider === 'aliyun' && (/^qwen3-tts-vc-realtime(?:-|$)/.test(voice.engineModel || '')
    || /^qwen3-tts-vc-realtime(?:-|$)/.test(voice.remoteVoiceId || ''));
}

async function parseJsonSafely(response: Response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function readApiErrorMessage(json: any, fallback: string) {
  const parts = [
    typeof json?.error === 'string' ? json.error : '',
    typeof json?.detail === 'string' ? json.detail : '',
    typeof json?.upstreamBodySummary === 'string' ? json.upstreamBodySummary : '',
  ].filter(Boolean);

  return parts.length ? parts.join(' | ') : fallback;
}

function createId(prefix: string) {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function supportsVoiceSpeechRate(provider: VoicePlatform) {
  return provider === 'zhipu' || provider === 'volcengine';
}

function readFileAsDataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('读取音频文件失败，请重新选择文件。'));
    reader.readAsDataURL(file);
  });
}

function readFileAsBase64(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      resolve(base64);
    };
    reader.onerror = () => reject(new Error('读取音频文件失败，请重新选择文件。'));
    reader.readAsDataURL(file);
  });
}

function detectAudioFormat(fileName: string) {
  const extension = fileName.split('.').pop()?.toLowerCase() || '';
  if (extension === 'mp3' || extension === 'm4a' || extension === 'wav') {
    return extension;
  }
  return 'wav';
}

export async function getVoiceConfigStatus(): Promise<VoiceConfigStatus> {
  try {
    const response = await fetch('/api/config/status', {
      credentials: 'include',
    });
    const json = await parseJsonSafely(response);

    if (!response.ok) {
      throw new Error(json?.error || '读取服务端配置失败');
    }

    return {
      reachable: true,
      zhipuApiKey: !!json?.serverManaged?.zhipuApiKey,
      aliyunApiKey: !!json?.serverManaged?.aliyunApiKey,
      siliconFlowApiKey: !!json?.serverManaged?.siliconFlowApiKey,
      volcAppKey: !!json?.serverManaged?.volcAppKey,
      volcAccessKey: !!json?.serverManaged?.volcAccessKey,
      volcSpeakerId: !!json?.serverManaged?.volcSpeakerId,
      volcSpeakerSlotTotal: Number(json?.serverManaged?.volcSpeakerSlotTotal || 0),
      volcSpeakerSlotUsed: Number(json?.serverManaged?.volcSpeakerSlotUsed || 0),
      volcSpeakerSlotAvailable: Number(json?.serverManaged?.volcSpeakerSlotAvailable || 0),
      volcSpeakerSlotUnknown: Number(json?.serverManaged?.volcSpeakerSlotUnknown || 0),
      volcSpeakerSlotSource: json?.serverManaged?.volcSpeakerSlotSource === 'volcengine' ? 'volcengine' : 'local',
      mockMode: !!json?.serverManaged?.voiceCloneMockMode,
    };
  } catch {
    return {
      reachable: false,
      zhipuApiKey: false,
      aliyunApiKey: false,
      siliconFlowApiKey: false,
      volcAppKey: false,
      volcAccessKey: false,
      volcSpeakerId: false,
      volcSpeakerSlotTotal: 0,
      volcSpeakerSlotUsed: 0,
      volcSpeakerSlotAvailable: 0,
      volcSpeakerSlotUnknown: 0,
      volcSpeakerSlotSource: 'local',
      mockMode: false,
    };
  }
}

export async function createVoiceClone(options: {
  platform: VoicePlatform;
  file: File;
  preferredName: string;
  referenceText?: string;
  credentials?: VoiceCredentials;
  deviceId?: string;
  mockMode?: boolean;
}): Promise<ClonedVoice> {
  const { platform, file, preferredName, referenceText, credentials, deviceId = '', mockMode = false } = options;

  if (platform === 'zhipu') {
    const audioData = await readFileAsDataUrl(file);
    const response = await fetch('/api/voice/zhipu', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        apiKey: credentials?.apiKey || '',
        preferredName,
        audioData,
        fileName: file.name,
        sampleText: '你好，这是一个内部工具的试听文本。',
        mockMode,
      }),
    });
    const json = await parseJsonSafely(response);

    if (!response.ok) {
      throw new Error(readApiErrorMessage(json, '智谱音色创建失败'));
    }

    return {
      id: createId('voice'),
      name: preferredName,
      provider: 'zhipu',
      providerLabel: '智谱',
      remoteVoiceId: json?.voice || createId('zhipu_voice'),
      engineModel: 'glm-tts',
      createdAt: new Date().toLocaleString(),
    };
  }

  if (platform === 'aliyun') {
    const audioData = await readFileAsDataUrl(file);
    const targetModel = mockMode ? MOCK_ALIYUN_TARGET_MODEL : ALIYUN_TARGET_MODEL;
    const response = await fetch('/api/voice/aliyun', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        apiKey: credentials?.apiKey || '',
        targetModel,
        preferredName,
        audioData,
        mockMode,
      }),
    });
    const json = await parseJsonSafely(response);

    if (!response.ok) {
      throw new Error(readApiErrorMessage(json, '阿里云音色创建失败'));
    }

    const remoteVoiceId = json?.output?.voice_id || json?.output?.voice || json?.voiceId;
    if (!remoteVoiceId) throw new Error('阿里云没有返回音色 ID，请先在百炼后台核对本次创建结果。');

    return {
      id: createId('voice'),
      name: preferredName,
      provider: 'aliyun',
      providerLabel: '阿里云',
      remoteVoiceId,
      engineModel: json?.engineModel || targetModel,
      createdAt: new Date().toLocaleString(),
    };
  }

  if (platform === 'siliconflow') {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('model', SILICONFLOW_VOICE_MODEL);
    formData.append('customName', preferredName);
    formData.append('text', referenceText || '');
    formData.append('response_format', SILICONFLOW_RESPONSE_FORMAT);

    const response = await fetch('/api/siliconflow/upload-voice', {
      method: 'POST',
      credentials: 'include',
      body: formData,
    });
    const json = await parseJsonSafely(response);

    if (!response.ok) {
      throw new Error(readApiErrorMessage(json, 'SiliconFlow 参考音频上传失败'));
    }

    return {
      id: createId('voice'),
      name: preferredName,
      provider: 'siliconflow',
      providerLabel: 'SiliconFlow 声音克隆',
      remoteVoiceId: json?.uri || createId('siliconflow_voice'),
      engineModel: json?.model || SILICONFLOW_VOICE_MODEL,
      createdAt: new Date().toLocaleString(),
    };
  }

  const audioData = await readFileAsBase64(file);
  const trimmedReferenceText = String(referenceText || '').trim();
  const response = await fetch('/api/voice/volcengine', {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      preferredName,
      deviceId,
      resourceId: VOLC_RESOURCE_ID,
      audioData,
      audioFormat: detectAudioFormat(file.name),
      referenceText: trimmedReferenceText,
      mockMode,
    }),
  });
  const json = await parseJsonSafely(response);

  if (!response.ok) {
    throw new Error(json?.error || json?.message || '火山引擎音色创建失败');
  }

  return {
    id: createId('voice'),
    name: preferredName,
    provider: 'volcengine',
    providerLabel: '火山引擎',
    remoteVoiceId: json?.speaker_id || createId('volc_voice'),
    engineModel: 'volcengine-voice-clone',
    resourceId: VOLC_RESOURCE_ID,
    createdAt: new Date().toLocaleString(),
  };
}

export async function syncVolcVoiceOwnership(options: {
  deviceId: string;
  speakerIds: string[];
}) {
  const response = await fetch('/api/voice/volcengine/sync-ownership', {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      deviceId: options.deviceId,
      speakerIds: options.speakerIds,
    }),
  });
  const json = await parseJsonSafely(response);

  if (!response.ok) {
    throw new Error(readApiErrorMessage(json, '火山音色槽位同步失败'));
  }

  return json;
}

export async function releaseVolcVoiceOwnership(options: {
  deviceId: string;
  speakerId: string;
}) {
  const response = await fetch('/api/voice/volcengine/release-ownership', {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      deviceId: options.deviceId,
      speakerId: options.speakerId,
    }),
  });
  const json = await parseJsonSafely(response);

  if (!response.ok) {
    throw new Error(readApiErrorMessage(json, '火山音色槽位释放失败'));
  }

  return json;
}

async function getAudioDurationLabel(audioUrl: string) {
  return new Promise<string>((resolve) => {
    const audio = new Audio(audioUrl);
    audio.preload = 'metadata';

    const finalize = (value: string) => {
      audio.onloadedmetadata = null;
      audio.onerror = null;
      resolve(value);
    };

    audio.onloadedmetadata = () => {
      if (!Number.isFinite(audio.duration) || audio.duration <= 0) {
        finalize('未知时长');
        return;
      }

      const totalSeconds = Math.max(1, Math.round(audio.duration));
      const minutes = Math.floor(totalSeconds / 60);
      const seconds = totalSeconds % 60;
      if (minutes > 0) {
        finalize(`${minutes}分${seconds}秒`);
      } else {
        finalize(`${seconds}秒`);
      }
    };

    audio.onerror = () => finalize('未知时长');
  });
}

export async function generateSpeech(options: {
  voice: ClonedVoice;
  text: string;
  speechRate?: number;
  credentials?: VoiceCredentials;
  mockMode?: boolean;
  isPreview?: boolean;
}): Promise<GeneratedAudio> {
  const { voice, text, speechRate = 1, credentials, mockMode = false, isPreview = false } = options;
  if (!mockMode && isRetiredAliyunVoice(voice)) {
    throw new Error('这个阿里云音色使用的旧模型已下线，请上传原音频，用新版重新克隆。原音色档案会保留。');
  }
  const speechRateSupported = supportsVoiceSpeechRate(voice.provider);
  const effectiveSpeechRate = speechRateSupported ? speechRate : 1;
  const endpoint = voice.provider === 'zhipu'
    ? '/api/tts/zhipu'
    : voice.provider === 'aliyun'
      ? '/api/tts/aliyun'
      : voice.provider === 'siliconflow'
        ? '/api/siliconflow/create-speech'
      : '/api/tts/volcengine';
  const payload = {
    ...(voice.provider === 'zhipu'
      ? {
          apiKey: credentials?.apiKey || '',
          voice: voice.remoteVoiceId,
          text,
          speechRate: effectiveSpeechRate,
          mockMode,
        }
      : voice.provider === 'aliyun'
        ? {
          apiKey: credentials?.apiKey || '',
          model: voice.engineModel,
          voice: voice.remoteVoiceId,
          text,
          mockMode,
        }
        : voice.provider === 'siliconflow'
          ? {
            model: voice.engineModel || SILICONFLOW_VOICE_MODEL,
            input: text,
            voice: voice.remoteVoiceId,
            response_format: SILICONFLOW_RESPONSE_FORMAT,
            mockMode,
          }
        : {
          speakerId: voice.remoteVoiceId,
          resourceId: voice.resourceId || VOLC_RESOURCE_ID,
          text,
          speechRate: effectiveSpeechRate,
          mockMode,
        }),
    ...(isPreview ? { preview: true } : {}),
  };

  const response = await fetch(endpoint, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const json = await parseJsonSafely(response);
    throw new Error(readApiErrorMessage(json, `${voice.providerLabel} 语音生成失败`));
  }

  const blob = await response.blob();
  const audioUrl = URL.createObjectURL(blob);
  const duration = await getAudioDurationLabel(audioUrl);

  return {
    id: createId('audio'),
    text,
    timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    duration,
    audioUrl,
    voiceName: voice.name,
    providerLabel: voice.providerLabel,
    engineModel: voice.engineModel,
    speechRate: effectiveSpeechRate,
    speechRateSupported,
  };
}

export interface VoiceArchiveRecord {
  id: string;
  name: string;
  provider: VoicePlatform;
  providerLabel: string;
  remoteVoiceId: string;
  engineModel: string;
  resourceId?: string;
  createdBy: string;
  createdAt: string;
}

export async function getVoiceArchive(): Promise<VoiceArchiveRecord[]> {
  try {
    const response = await fetch('/api/voice/archive', { credentials: 'include' });
    const json = await parseJsonSafely(response);
    if (!response.ok) {
      throw new Error(json?.error || '读取音色档案失败');
    }
    const records = Array.isArray(json?.records) ? json.records : [];
    return records.filter((r: unknown) => {
      if (!r || typeof r !== 'object') return false;
      const item = r as Record<string, unknown>;
      return (
        typeof item.id === 'string' &&
        typeof item.name === 'string' &&
        typeof item.provider === 'string' &&
        typeof item.remoteVoiceId === 'string'
      );
    });
  } catch {
    return [];
  }
}

export async function syncVoiceArchive(voices: ClonedVoice[], deviceId: string) {
  const response = await fetch('/api/voice/archive/sync', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ voices, deviceId }),
  });
  const json = await parseJsonSafely(response);
  if (!response.ok) {
    throw new Error(readApiErrorMessage(json, '同步音色档案失败'));
  }
  return json as { ok: boolean; added: number; skipped: number };
}

export async function deleteVoiceArchive(id: string) {
  const response = await fetch(`/api/voice/archive/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    credentials: 'include',
  });
  const json = await parseJsonSafely(response);
  if (!response.ok) {
    throw new Error(readApiErrorMessage(json, '删除音色档案失败'));
  }
  return json;
}

export async function updateVoiceArchiveName(id: string, name: string) {
  const response = await fetch(`/api/voice/archive/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ name }),
  });
  const json = await parseJsonSafely(response);
  if (!response.ok) {
    throw new Error(readApiErrorMessage(json, '更新音色名称失败'));
  }
  return json;
}
