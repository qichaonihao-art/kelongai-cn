import { noteVideoStatusQuery, observeVideoActivity, recordVideoSubmissionIssue } from './creativeTaskActivity';

export interface CreativeHistoryItem {
  role: 'user' | 'assistant';
  content: string;
}

export type OrnamentView = 'front' | 'back' | 'side';

const ORNAMENT_VIEW_FIELDS: Record<OrnamentView, string> = {
  front: 'ornamentFrontFile',
  back: 'ornamentBackFile',
  side: 'ornamentSideFile',
};

export interface SelectedCreativeMedia {
  ornamentView?: OrnamentView;
  kind: 'image' | 'video';
  file: File;
  previewUrl: string;
  fileName: string;
  serverMediaToken?: string;
}

export interface SeedanceReferenceFile {
  ornamentView?: OrnamentView;
  id: string;
  kind: 'image' | 'video' | 'audio';
  file: File;
  previewUrl?: string;
  fileName: string;
  source?: 'manual' | 'reverse-image' | 'clip-audio' | 'clip-required-image';
}

interface CreativeConfigStatus {
  reachable: boolean;
  arkApiKey: boolean;
  dashscopeApiKey: boolean;
  seedanceApiKey: boolean;
  minimaxApiKey: boolean;
  gptImageApiKey: boolean;
  publicBaseUrl: boolean;
  doubaoMultimodalModel?: string;
  qwenMultimodalModel?: string;
}

export type CreativeReverseModel = 'doubao' | 'qwen';

export const isWanVideoModel = (model: unknown) => model === 'wan3.0-video' || model === 'apimart-wan3.0-video';

export function getVideoGenerationDurationLimits(model: string) {
  return isWanVideoModel(model)
    ? { min: 2, max: 30 }
    : model === 'doubao-seedance-2-5-260628'
      ? { min: 4, max: 30 }
      : { min: 4, max: 15 };
}

export function normalizeVideoGenerationDuration(value: unknown, model: string): number | null {
  const seconds = Number(value);
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  const { min, max } = getVideoGenerationDurationLimits(model);
  const rounded = Math.round(seconds);
  return rounded >= min && rounded <= max ? rounded : null;
}

/** 最终生成指令在完整反推结果中的范围；兼容旧版十一/十二段和精简版一/二段。 */
export function findFinalVideoPromptRange(text: string): { start: number; end: number } | null {
  const source = String(text || '');
  const start = /(?:^|\n)\s*(?:#{1,6}\s*)?(?:\*\*\s*)?(?:(?:十一|11)|(?:一|1))[、.．]\s*最终可直接用于[^\n]*/i.exec(source);
  if (!start) return null;
  const contentStart = start.index + start[0].length;
  const remainder = source.slice(contentStart);
  const end = /(?:^|\n)\s*(?:#{1,6}\s*)?(?:\*\*\s*)?(?:(?:十二|12)|(?:二|2))[、.．]\s*负面提示词/i.exec(remainder);
  return { start: contentStart, end: contentStart + (end?.index ?? remainder.length) };
}

/** 只取反推回复中真正交给视频模型的正向部分，不让后面的负面提示词干扰参数。 */
export function extractFinalVideoPromptSection(text: string): string | null {
  const range = findFinalVideoPromptRange(text);
  return range ? String(text || '').slice(range.start, range.end).trim() : null;
}

/** 从“额外调整”中提取用户指定的原话，不依赖 AI 转述。 */
export function extractRequestedDialogueLines(text: string): string[] {
  const source = String(text || '');
  const cue = '(?:台词|对白|口播(?:内容)?|旁白(?:内容)?|配音(?:内容)?|说(?:出)?|讲出|念(?:出)?|读(?:出)?|朗读)';
  const patterns = [
    new RegExp(`${cue}[^。；;\\n“”「」『』]{0,24}[“「『]([^”」』\\n]{1,160})[”」』]`, 'g'),
    new RegExp(`${cue}[^。；;\\n"]{0,24}"([^"\\n]{1,160})"`, 'g'),
  ];
  const matches: Array<{ index: number; line: string }> = [];
  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) {
      const prefix = source.slice(Math.max(0, (match.index ?? 0) - 4), match.index ?? 0);
      if (/(?:不要|不再|禁止|别|避免)$/.test(prefix)) continue;
      const line = match[1].trim();
      if (line) matches.push({ index: match.index ?? 0, line });
    }
  }
  // 用户经常直接写“中间女士说话内容为：……”而不加引号。只有带冒号的强提示才走
  // 这条分支，并在下一条明确的制作指令前结束，避免把时长、人物改造等要求吞进台词。
  const unquotedCue = /(?:人物|老人|老年人|女士|女性|女人|男士|男性|男人|中间人|画面中人物|中间女士|中间男士)?[^。；;\n：:]{0,12}?(?:说话内容|台词内容|对白内容|口播内容|旁白内容|配音内容|人物台词|台词|对白|说(?:出)?|讲出|念(?:出)?|读(?:出)?|朗读)\s*(?:为|是)?\s*[：:]\s*/g;
  for (const match of source.matchAll(unquotedCue)) {
    const index = match.index ?? 0;
    const prefix = source.slice(Math.max(0, index - 4), index);
    if (/(?:不要|不再|禁止|别|避免)$/.test(prefix)) continue;
    const start = index + match[0].length;
    // 已被上面的引号分支识别时不再生成一条带引号的重复内容。
    if (/^\s*[“「『"]/.test(source.slice(start))) continue;
    const remainder = source.slice(start);
    const boundary = /[。；;\n](?=\s*(?:注意|请|要求|视频(?:时长|设置|比例|画面)|时长|把.{0,16}(?:调整|改成|替换|设为)|将.{0,16}(?:调整|改成|替换|设为)|人物(?:年龄|改造|设定)|镜头|字幕|不要|禁止|去掉|开启|关闭))/i.exec(remainder);
    const end = boundary
      ? start + boundary.index + (boundary[0] === '\n' ? 0 : boundary[0].length)
      : Math.min(source.length, start + 500);
    const line = source.slice(start, end).trim();
    if (line) matches.push({ index, line });
  }
  matches.sort((left, right) => left.index - right.index);
  return [...new Set(matches.map((match) => match.line))];
}

/**
 * 用户指定的原话是硬约束。反推模型若在最终生成部分漏写，程序把缺失原话补回；
 * 已经完整出现的台词不重复追加。没有标准最终生成部分时把锁放在整份提示词最前面。
 */
export function ensureRequestedDialogueInFinalPrompt(prompt: string, lines: string[]): string {
  const source = String(prompt || '').trim();
  const requested = [...new Set(lines.map((line) => String(line || '').trim()).filter(Boolean))];
  if (requested.length === 0) return source;
  const missing = requested.filter((line) => findDialogueOccurrencesInFinalPrompt(source, [line]).length === 0);
  if (missing.length === 0) return source;
  const lock = `【用户指定人物台词，必须逐字说出】\n${missing.map((line, index) => `${index + 1}. “${line}”`).join('\n')}\n禁止省略、改写、缩写或仅用口型代替；人物必须在原片对应镜头和时段内完整说出。`;
  const range = findFinalVideoPromptRange(source);
  if (!range) return `${lock}\n\n${source}`;
  const finalSection = source.slice(range.start, range.end);
  const durationLine = /^(?:[ \t]*)(?:总时长|目标视频总时长|新视频总时长|成片总时长|视频总时长)\s*[：:].*$/gim.exec(finalSection);
  // “总时长”必须保持为正向提示词最后一行；若模型漏台词，把兜底锁插到它前面。
  const insertAt = durationLine ? range.start + durationLine.index : range.end;
  return `${source.slice(0, insertAt).trimEnd()}\n\n${lock}\n\n${source.slice(insertAt).trimStart()}`;
}

export type ExternalAudioDialogueMode = 'original' | 'voice';

/**
 * 使用外部 MP3 时，反推模型识别出的台词不再具有决定权。
 * 这里只清理明确处在“说话/台词”语境里的文字；屏幕标题、贴纸、字幕等视觉文字保留。
 */
export function removeInferredDialogueForExternalAudio(
  prompt: string,
  mode: ExternalAudioDialogueMode,
): string {
  const authority = mode === 'original' ? '外部原音频' : '用户指定台词';
  const replacement = `（具体说话内容仅以${authority}为准）`;
  const speechCue = /(?:声音与逐字台词|逐字台词|人物台词|说话内容|台词内容|对白内容|口播内容|旁白内容|配音内容|台词|对白|口播|旁白|配音|口型(?:逐字)?匹配|开口说|说出|说道|念出|读出|朗读|(?:人物|老人|老年人|女士|女性|女人|男士|男性|男人|说话人)[^，。；;\n]{0,12}(?:说|讲|念|读))/;
  const visualCue = /(?:屏幕|画面|字幕|标题|贴纸|横幅|水印|标牌|牌匾|文字叠加|屏显)(?:上|中|内|内容)?(?:显示|出现|写有|写着|文字|文案|字幕|标题)?/;
  let source = String(prompt || '');

  // 常见的独立字段会把无引号台词整段写在冒号后；整字段改为权威来源说明。
  source = source.replace(
    /(^|\n)([ \t]*(?:[-*\d.、][ \t]*)?(?:声音与逐字台词|逐字台词|人物台词|说话内容|台词内容|对白内容|口播内容|旁白内容|配音内容)[ \t]*[：:])[^\n]*/g,
    (_match, lineStart: string, label: string) => `${lineStart}${label}${replacement}`,
  );

  // 时间轴里也可能写成“0-2秒老人说：……”而没有引号，只清掉冒号后的这一句。
  source = source.replace(
    /((?:人物|老人|老年人|女士|女性|女人|男士|男性|男人|说话人)[^，。；;\n]{0,12}(?:说|讲|念|读)(?:出)?[ \t]*[：:])[ \t]*[^。；;\n]{1,500}/g,
    (_match, cue: string) => `${cue}${replacement}`,
  );

  // 散落在动作或时间轴里的引号文字，只在最近语境属于说话时清理。
  // 最近语境若是屏幕文字则保留，避免误删需要保留的视觉字幕、标题和贴纸。
  source = source.replace(/[“「『"]([^”」』"\n]{1,500})[”」』"]/g, (quoted, _content, offset: number, full: string) => {
    const context = full.slice(Math.max(0, offset - 48), offset);
    const lastSpeech = Math.max(...[...context.matchAll(new RegExp(speechCue.source, 'g'))].map((match) => match.index ?? -1), -1);
    const lastVisual = Math.max(...[...context.matchAll(new RegExp(visualCue.source, 'g'))].map((match) => match.index ?? -1), -1);
    return lastSpeech > lastVisual ? replacement : quoted;
  });

  return source.replace(/\n{3,}/g, '\n\n').trim();
}

const SILENT_DIALOGUE_DIRECTIVE_START = '【本条视频静音要求】';
const SILENT_DIALOGUE_DIRECTIVE_END = '【/本条视频静音要求】';

/** 普通视频复刻的可选静音操作：保留画面、镜头和动作，只移除人声台词。 */
export function removeSpokenDialogueForSilentVideo(prompt: string, knownDialogueLines: string[] = []): string {
  let cleanPrompt = removeInferredDialogueForExternalAudio(prompt, 'original')
    .replaceAll('（具体说话内容仅以外部原音频为准）', '（无台词、无人声）')
    .replace(new RegExp(`\\n*${SILENT_DIALOGUE_DIRECTIVE_START}[\\s\\S]*?${SILENT_DIALOGUE_DIRECTIVE_END}`, 'g'), '')
    .replace(/\n*【用户指定人物台词，必须逐字说出】[\s\S]*?(?=\n{2,}|$)/g, '');
  for (const line of [...new Set(knownDialogueLines.map((item) => item.trim()).filter(Boolean))]) {
    cleanPrompt = cleanPrompt.split(line).join('');
  }
  cleanPrompt = cleanPrompt.replace(/\n{3,}/g, '\n\n').trim();
  const directive = `${SILENT_DIALOGUE_DIRECTIVE_START}\n全片不生成任何人物台词、对白、旁白、口播、配音或其他人声，保持静音；屏幕字幕、标题、贴纸、横幅和说明文字都只属于画面，禁止朗读。严格保留原提示词中的镜头、构图、人物动作、节奏和画面内容，不得因为去掉人声而删改镜头或动作。\n${SILENT_DIALOGUE_DIRECTIVE_END}`;
  return `${cleanPrompt}\n\n${directive}`;
}

export function hasRequestedDialogueIntent(text: string): boolean {
  return /(?:台词|对白|口播内容|旁白内容|配音内容|(?:说|念|读|朗读)\s*[：:])/i.test(String(text || ''));
}

/** 台词核对只忽略排版空白和标点；汉字、数字及其顺序仍须逐字一致。 */
function normalizeDialogueForMatch(text: string): { text: string; starts: number[]; ends: number[] } {
  let normalized = '';
  const starts: number[] = [];
  const ends: number[] = [];
  for (let offset = 0; offset < text.length;) {
    const character = String.fromCodePoint(text.codePointAt(offset)!);
    const nextOffset = offset + character.length;
    const folded = character.normalize('NFKC');
    for (const foldedCharacter of folded) {
      if (!/[\p{White_Space}\p{P}]/u.test(foldedCharacter)) {
        normalized += foldedCharacter;
        for (let unit = 0; unit < foldedCharacter.length; unit += 1) {
          starts.push(offset);
          ends.push(nextOffset);
        }
      }
    }
    offset = nextOffset;
  }
  return { text: normalized, starts, ends };
}

/** 在最终生成指令中核对原话；标点差异不算改词，分析区出现同一句不算通过。 */
export function findDialogueOccurrencesInFinalPrompt(prompt: string, lines: string[]): Array<{ line: string; start: number; end: number }> {
  const source = String(prompt || '');
  const finalRange = findFinalVideoPromptRange(source);
  if (!finalRange && /核心主体信息/.test(source)) return [];
  const start = finalRange?.start ?? 0;
  const end = finalRange?.end ?? source.length;
  const searchable = normalizeDialogueForMatch(source.slice(start, end));
  const hits: Array<{ line: string; start: number; end: number }> = [];
  for (const line of lines) {
    if (!line) continue;
    const needle = normalizeDialogueForMatch(line).text;
    if (!needle) continue;
    let cursor = 0;
    let normalizedIndex = searchable.text.indexOf(needle, cursor);
    while (normalizedIndex !== -1) {
      const index = start + searchable.starts[normalizedIndex];
      const matchEnd = start + searchable.ends[normalizedIndex + needle.length - 1];
      const clauseStart = Math.max(start, source.lastIndexOf('。', index) + 1, source.lastIndexOf('；', index) + 1, source.lastIndexOf('\n', index) + 1);
      const precedingClause = source.slice(clauseStart, index);
      const attachedBefore = /[\p{L}\p{N}]$/u.test(source.slice(0, index));
      const attachedAfter = /^[\p{L}\p{N}]/u.test(source.slice(matchEnd));
      if (!attachedBefore && !attachedAfter && !/(?:禁止|严禁|不得|不要|避免|不说|不念|不读|不口播)/.test(precedingClause)) {
        hits.push({ line, start: index, end: matchEnd });
      }
      cursor = normalizedIndex + needle.length;
      normalizedIndex = searchable.text.indexOf(needle, cursor);
    }
  }
  return hits.sort((left, right) => left.start - right.start);
}

export function extractVideoGenerationDurationFromPrompt(prompt: string): number | null {
  const source = extractFinalVideoPromptSection(prompt) ?? String(prompt || '');
  // 独立的总时长字段优先级最高；负面约束里引用的“原视频时长”不能覆盖它。
  const totalFields = [...source.matchAll(/(?:目标视频总时长|新视频总时长|成片总时长|视频总时长|总时长)\s*[：:]\s*(\d{1,3}(?:\.\d+)?)\s*(?:秒钟?|s(?:ec(?:onds?)?)?)/gim)]
    .filter((match) => !/(?:原|源)(?:视频)?$/.test(source.slice(Math.max(0, (match.index ?? 0) - 3), match.index ?? 0)));
  if (totalFields.length > 0) return Math.round(Number(totalFields.at(-1)![1]));
  const candidates: Array<{ index: number; seconds: number }> = [];
  const patterns = [
    /(?:目标视频总时长|新视频总时长|成片总时长|视频总时长|总时长|视频时长|成片时长|最终时长|目标时长|视频长度|成片长度)\s*(?:必须严格(?:控制)?为|严格为|设置为|设定为|调整为|改成|延长到|缩短到|控制在|约为|为|是|到|[：:])?\s*(\d{1,3}(?:\.\d+)?)\s*(?:秒钟?|s(?:ec(?:onds?)?)?)/gi,
    /(?:最终视频|新视频|成片|全片|(?<![原源])视频)\s*(?:设置|设定|调整|修改|改成|制作|做成|控制)?\s*(?:到|至|为|成|[：:])?\s*(\d{1,3}(?:\.\d+)?)\s*(?:秒钟?|s(?:ec(?:onds?)?)?)/gi,
  ];
  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) {
      const seconds = Number(match[1]);
      if (Number.isFinite(seconds) && seconds > 0) {
        candidates.push({ index: match.index ?? 0, seconds: Math.round(seconds) });
      }
    }
  }
  candidates.sort((left, right) => left.index - right.index);
  return candidates.at(-1)?.seconds ?? null;
}

/** 仅识别明确的有声或全片静音要求；没有说清楚时交给素材人声标记或保留手动设置。 */
export function extractExplicitAudioPreference(text: string): boolean | null {
  const clauses = String(text || '').split(/[。；;，,\n]|但/);
  let preference: boolean | null = null;
  const sound = '(?:人声|台词|对白|口播|旁白|配音|对话|背景音乐|背景音|配乐|环境音(?:效)?|音效|原声|声音|音频|声轨|音轨)';
  const declaredSound = /(?:背景音乐|背景音|配乐|环境音(?:效)?|音效|人声|旁白|口播|对白|台词)\s*[:：]\s*(?!\s|[（(]?(?:无|没有|关闭|不需要|不生成))\S/;
  const fullSilence = /(?:全片|全程|视频|成片)?\s*(?:保持|设为|设置为|输出为)?\s*(?:完全)?\s*(?:静音|无声)|(?:不要|不用|无需|不需要|不生成|关闭|去掉|移除|删除|不保留|禁止)\s*(?:生成)?\s*(?:任何|全部|所有)?\s*(?:声音|音频|声轨|音轨)/;
  const audible = new RegExp(`(?:保留|增加|添加|加入|加上|生成|开启|需要|包含|伴随|配有|配上|带有).{0,8}?${sound}|(?:^|视频|画面|全片|全程)有.{0,8}?${sound}|${sound}\\s*(?:为|是|持续|存在|清晰可闻|可听见)`);
  for (const raw of clauses) {
    const clause = raw.trim();
    if (!clause) continue;
    if (!/(?:禁止|避免|不得)\s*(?:出现)?\s*(?:静音|无声)/.test(clause) && fullSilence.test(clause)) {
      preference = false;
    } else if (!/(?:禁止|严禁|避免|不得|不要|不用|无需|不需要|不生成|关闭|去掉|移除|删除|不保留)/.test(clause) && (audible.test(clause) || declaredSound.test(clause))) {
      preference = true;
    }
  }
  return preference;
}

export function extractRequestedVideoDurationFromText(text: string): number | null {
  const source = String(text || '');
  // “原视频只有3秒”描述的是素材，不是生成目标。先按分句屏蔽这类来源时长，
  // 保留字符串长度以便后续多个目标表达仍能按原始先后顺序裁决。
  const searchableSource = source.replace(
    /(?:原|源)视频(?:的)?[^，。；;\n]{0,24}?\d{1,3}(?:\.\d+)?\s*秒(?:钟)?/gi,
    (segment) => ' '.repeat(segment.length),
  );
  const candidates: Array<{ index: number; seconds: number }> = [];
  const patterns = [
    /(?:总时长|时长|视频时长|视频时间|成片时长|最终时长|目标时长)\s*(?:必须严格(?:控制)?为|设置|设定|调整|修改|改成|改为|变成|延长|缩短|控制|约为|为|到|至|成|是|[：:])?\s*(\d{1,3}(?:\.\d+)?)\s*秒/gi,
    /(?:新视频|最终视频|生成视频|生成的视频|成片|(?<![原源])视频)(?:的)?(?:总时长|时长|时间)?\s*(?:设置|设定|调整|修改|改成|延长|缩短|制作|做成|控制)?\s*(?:到|至|为|成|[：:])?\s*(\d{1,3}(?:\.\d+)?)\s*秒/gi,
    /(?:延长|缩短)(?:新视频|最终视频|视频|成片)?(?:的)?(?:总时长|时长|时间)?\s*(?:到|至|为|成|[：:])\s*(\d{1,3}(?:\.\d+)?)\s*秒/gi,
    /(?:做成|制作成|生成为?)\s*(?:一个|一条)?\s*(\d{1,3}(?:\.\d+)?)\s*秒(?:钟)?(?:的)?(?:新视频|视频|成片)/gi,
    /(?:把|将)?\s*(?:(?:这个|该|当前|最终|生成的|新)?\s*(?:视频|成片|它)(?:的)?\s*)?(?:总时长|时长|时间)?\s*(?:延长|缩短|改成|改为|变成|调整为|修改为|设置为|设为)\s*(?:到|至|为|成)?\s*(\d{1,3}(?:\.\d+)?)\s*秒/gi,
  ];
  for (const pattern of patterns) {
    for (const match of searchableSource.matchAll(pattern)) {
      const seconds = Number(match[1]);
      if (Number.isFinite(seconds) && seconds > 0) {
        candidates.push({ index: match.index ?? 0, seconds: Math.round(seconds) });
      }
    }
  }
  candidates.sort((left, right) => left.index - right.index);
  return candidates.at(-1)?.seconds ?? null;
}

export interface SeedanceTaskResult {
  ok: boolean;
  taskId: string;
  status?: string;
  videoUrl?: string;
  createdAt?: number;
  updatedAt?: number;
  errorMessage?: string;
  executionExpiresAfter?: number;
  directionNumber?: number;
  variationRound?: number;
  response: unknown;
}

function extractResponseText(payload: unknown) {
  if (!payload || typeof payload !== 'object') return '';
  const record = payload as Record<string, unknown>;

  if (typeof record.answer === 'string' && record.answer) return record.answer;
  if (typeof record.output_text === 'string' && record.output_text) return record.output_text;

  const response = record.response;
  if (response && typeof response === 'object') {
    const responseRecord = response as Record<string, unknown>;
    if (typeof responseRecord.output_text === 'string' && responseRecord.output_text) {
      return responseRecord.output_text;
    }
  }

  const choices = Array.isArray(record.choices) ? record.choices : [];
  for (const choice of choices) {
    if (!choice || typeof choice !== 'object') continue;
    const choiceRecord = choice as Record<string, unknown>;
    const message = choiceRecord.message;
    if (message && typeof message === 'object') {
      const messageRecord = message as Record<string, unknown>;
      if (typeof messageRecord.content === 'string' && messageRecord.content) {
        return messageRecord.content;
      }
    }
  }

  const containers = [record, response].filter(Boolean) as Array<Record<string, unknown>>;
  const parts: string[] = [];

  for (const item of containers) {
    if (typeof item.text === 'string' && item.text) {
      parts.push(item.text);
    }

    if (!Array.isArray(item.content)) continue;
    for (const contentItem of item.content) {
      if (!contentItem || typeof contentItem !== 'object') continue;
      const contentRecord = contentItem as Record<string, unknown>;
      if (typeof contentRecord.text === 'string' && contentRecord.text) {
        parts.push(contentRecord.text);
      }
    }
  }

  return parts.join('\n').trim();
}

function isReasoningEvent(value: unknown) {
  return /reason|think|analysis/i.test(String(value || ''));
}

function isDeltaEvent(value: unknown) {
  return /delta/i.test(String(value || ''));
}

function extractStreamDelta(payload: unknown): string {
  if (!payload || typeof payload !== 'object') return '';
  const record = payload as Record<string, unknown>;
  if (isReasoningEvent(record.type)) return '';

  if (typeof record.delta === 'string') return record.delta;

  if (record.delta && typeof record.delta === 'object') {
    const deltaRecord = record.delta as Record<string, unknown>;
    if (!isReasoningEvent(deltaRecord.type) && typeof deltaRecord.text === 'string') {
      return deltaRecord.text;
    }
  }

  const choices = Array.isArray(record.choices) ? record.choices : [];
  for (const choice of choices) {
    if (!choice || typeof choice !== 'object') continue;
    const choiceRecord = choice as Record<string, unknown>;
    const delta = choiceRecord.delta;
    if (delta && typeof delta === 'object') {
      const deltaRecord = delta as Record<string, unknown>;
      if (typeof deltaRecord.content === 'string') {
        return deltaRecord.content;
      }
    }
  }

  const containers = [record.delta, record.item, record.data].filter(Boolean) as Array<Record<string, unknown>>;
  for (const item of containers) {
    if (isReasoningEvent(item.type)) continue;
    if (typeof item.text === 'string' && item.text) return item.text;
    if (!Array.isArray(item.content)) continue;
    for (const contentItem of item.content) {
      if (!contentItem || typeof contentItem !== 'object') continue;
      const contentRecord = contentItem as Record<string, unknown>;
      if (!isReasoningEvent(contentRecord.type) && typeof contentRecord.text === 'string') {
        return contentRecord.text;
      }
    }
  }

  return '';
}

function getIncrementalText(baseText: string, incomingText: string) {
  if (!incomingText) return '';
  if (!baseText) return incomingText;
  if (incomingText === baseText) return '';
  if (incomingText.startsWith(baseText)) return incomingText.slice(baseText.length);

  const maxOverlap = Math.min(baseText.length, incomingText.length);
  for (let overlap = maxOverlap; overlap > 0; overlap -= 1) {
    if (baseText.slice(-overlap) === incomingText.slice(0, overlap)) {
      return incomingText.slice(overlap);
    }
  }

  return incomingText;
}

function normalizeCompareText(value: string) {
  return String(value || '')
    .toLowerCase()
    .replace(/[#*_`>\-\s]/g, '')
    .replace(/[，。、“”‘’；：:,.!?！？（）()【】\[\]《》<>]/g, '');
}

function normalizeDisplayText(value: string) {
  const raw = String(value || '').replace(/\r\n/g, '\n').trim();
  if (!raw) return '';

  const lines = raw.split('\n').map((line) => line.trim());
  const deduped: string[] = [];

  for (const line of lines) {
    if (!line && deduped[deduped.length - 1] === '') continue;
    if (line && deduped[deduped.length - 1] === line) continue;
    deduped.push(line);
  }

  const filtered: string[] = [];
  for (let i = 0; i < deduped.length; i += 1) {
    const current = deduped[i];
    if (!current) {
      filtered.push(current);
      continue;
    }

    const currentNormalized = normalizeCompareText(current);
    let duplicated = false;

    for (let span = 2; span <= 6; span += 1) {
      const nextLines = deduped.slice(i + 1, i + 1 + span).filter(Boolean);
      if (nextLines.length < span) continue;
      if (normalizeCompareText(nextLines.join('')) === currentNormalized) {
        duplicated = true;
        break;
      }
    }

    if (!duplicated) filtered.push(current);
  }

  return filtered.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

function parseSseBlock(rawBlock: string) {
  const lines = rawBlock.split(/\r?\n/);
  let eventName = '';
  const dataLines: string[] = [];

  for (const line of lines) {
    if (line.startsWith('event:')) {
      eventName = line.slice(6).trim();
      continue;
    }
    if (line.startsWith('data:')) {
      dataLines.push(line.slice(5).trimStart());
    }
  }

  const rawData = dataLines.join('\n').trim();
  if (!rawData) return null;
  if (rawData === '[DONE]') {
    return { done: true, event: eventName || 'done' };
  }

  let payload: unknown = null;
  try {
    payload = JSON.parse(rawData);
  } catch {
    return null;
  }

  const payloadRecord = payload as Record<string, unknown>;

  return {
    event: eventName || String(payloadRecord?.type || 'message'),
    done:
      payloadRecord?.type === 'response.completed' ||
      payloadRecord?.type === 'response.done' ||
      payloadRecord?.done === true,
    error:
      typeof payloadRecord?.error === 'string'
        ? payloadRecord.error
        : payloadRecord?.error && typeof payloadRecord.error === 'object'
          ? String((payloadRecord.error as Record<string, unknown>).message || '流式响应失败')
          : payloadRecord?.type === 'error'
            ? String(payloadRecord?.message || '流式响应失败')
            : '',
    delta: extractStreamDelta(payload),
    fullText: extractResponseText(payload),
  };
}

async function consumeStreamResponse(
  response: Response,
  onDelta?: (text: string) => void
) {
  if (!response.body) {
    throw new Error('当前环境不支持流式读取');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let answer = '';
  let finalTextCandidate = '';
  let sawDelta = false;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const chunks = buffer.split(/\n\n/);
    buffer = chunks.pop() || '';

    for (const block of chunks) {
      const parsed = parseSseBlock(block);
      if (!parsed) continue;
      console.log('[creative sse] event', {
        event: parsed.event,
        done: parsed.done,
        hasDelta: !!parsed.delta,
        deltaPreview: parsed.delta ? parsed.delta.slice(0, 50) : '',
        hasFullText: !!parsed.fullText,
        fullTextPreview: parsed.fullText ? parsed.fullText.slice(0, 50) : ''
      });
      if (parsed.error) throw new Error(parsed.error);
      if (isReasoningEvent(parsed.event)) continue;

      if (parsed.fullText) {
        finalTextCandidate = parsed.fullText;
      }

      if (isDeltaEvent(parsed.event) && parsed.delta) {
        const nextDelta = getIncrementalText(answer, parsed.delta);
        if (!nextDelta) continue;
        sawDelta = true;
        answer += nextDelta;
        onDelta?.(answer);
      }

      if (parsed.done && parsed.fullText) {
        finalTextCandidate = parsed.fullText;
      }
    }
  }

  const tail = decoder.decode();
  if (tail) {
    buffer += tail;
  }

  if (buffer.trim()) {
    const parsed = parseSseBlock(buffer);
    if (parsed) {
      if (parsed.error) throw new Error(parsed.error);
      if (!isReasoningEvent(parsed.event)) {
        if (parsed.fullText) {
          finalTextCandidate = parsed.fullText;
        }
        if (isDeltaEvent(parsed.event) && parsed.delta) {
          const nextDelta = getIncrementalText(answer, parsed.delta);
          if (nextDelta) {
            sawDelta = true;
            answer += nextDelta;
            onDelta?.(answer);
          }
        }
      }
    }
  }

  return normalizeDisplayText(finalTextCandidate || (!sawDelta ? answer : '') || answer).trim();
}

export function createMediaPreviewUrl(file: File) {
  try {
    return URL.createObjectURL(file);
  } catch {
    throw new Error(file.type.startsWith('video/') ? '视频预览生成失败，请换一个文件再试。' : '图片预览生成失败，请换一张再试。');
  }
}

export async function getCreativeConfigStatus(): Promise<CreativeConfigStatus> {
  try {
    const response = await fetch('/api/config/status', {
      credentials: 'include',
    });
    const json = await response.json();

    if (!response.ok) {
      throw new Error(json?.error || '读取服务端配置失败');
    }

    return {
      reachable: true,
      arkApiKey: !!json?.serverManaged?.arkApiKey,
      dashscopeApiKey: !!json?.serverManaged?.dashscopeApiKey,
      seedanceApiKey: !!json?.serverManaged?.seedanceApiKey,
      minimaxApiKey: !!json?.serverManaged?.minimaxApiKey,
      gptImageApiKey: !!json?.serverManaged?.gptImageApiKey,
      publicBaseUrl: !!json?.serverManaged?.publicBaseUrl,
      doubaoMultimodalModel: json?.serverManaged?.doubaoMultimodalModel || '',
      qwenMultimodalModel: json?.serverManaged?.qwenMultimodalModel || '',
    };
  } catch {
    return {
      reachable: false,
      arkApiKey: false,
      dashscopeApiKey: false,
      seedanceApiKey: false,
      minimaxApiKey: false,
      gptImageApiKey: false,
      publicBaseUrl: false,
    };
  }
}

export async function sendCreativeMessage(options: {
  question: string;
  media?: SelectedCreativeMedia | SelectedCreativeMedia[] | null;
  history: CreativeHistoryItem[];
  onDelta?: (text: string) => void;
  model?: string;
  provider?: CreativeReverseModel;
  enableThinking?: boolean;
}) {
  const mediaArray = options.media
    ? Array.isArray(options.media)
      ? options.media
      : [options.media]
    : [];

  const buildRequest = (stream: boolean): { headers: Record<string, string>; body: BodyInit } => {
    const headers: Record<string, string> = {
      Accept: stream ? 'text/event-stream, application/json' : 'application/json',
    };

    if (mediaArray.length > 0) {
      const formData = new FormData();
      formData.append('question', options.question);
      formData.append('history', JSON.stringify(options.history));
      formData.append('stream', String(stream));
      if (options.model) {
        formData.append('model', options.model);
      }
      formData.append('enable_thinking', 'false');
      const serverMedia = mediaArray.find((media) => media.serverMediaToken);
      if (serverMedia?.serverMediaToken) {
        formData.append('clip_media_token', serverMedia.serverMediaToken);
        formData.append('clip_media_kind', serverMedia.kind);
      }
      if (mediaArray.length === 1) {
        formData.append('media_kind', mediaArray[0].kind);
        if (!mediaArray[0].serverMediaToken) {
          formData.append('file', mediaArray[0].file, mediaArray[0].fileName);
        }
      } else {
        const kinds: string[] = [];
        for (const media of mediaArray) {
          if (media.serverMediaToken) continue;
          if (media.ornamentView) {
            formData.append(ORNAMENT_VIEW_FIELDS[media.ornamentView], media.file, media.fileName);
          } else {
            formData.append('files', media.file, media.fileName);
            kinds.push(media.kind);
          }
        }
        formData.append('files_kinds', JSON.stringify(kinds));
      }
      return { headers, body: formData };
    }

    headers['Content-Type'] = 'application/json';
    return {
      headers,
      body: JSON.stringify({
        question: options.question,
        history: options.history,
        stream,
        enable_thinking: false,
        ...(options.model ? { model: options.model } : {}),
      }),
    };
  };

  const isRetriableNetworkError = (error: unknown) => {
    const message = error instanceof Error ? error.message : String(error || '');
    return /network|fetch|failed|timeout|timed out|abort|terminated|connection|econn|socket|网络|连接|中断|超时|408|429|500|502|503|504|SSE 流无内容|answer 为空/i.test(message);
  };

  let serverHandlesRetry = false;
  const runRequest = async (stream: boolean, retry = false) => {
    const { headers, body } = buildRequest(stream);
    if (retry) headers['X-Usage-Retry'] = 'automatic';
    const provider = options.provider || 'doubao';
    const providerLabel = provider === 'qwen' ? '千问' : '豆包';
    const response = await fetch(provider === 'qwen' ? '/api/qwen/multimodal' : '/api/doubao/multimodal', {
      method: 'POST',
      credentials: 'include',
      headers,
      body,
    });

    serverHandlesRetry = response.headers.get('X-Video-Retry-Owner') === 'server';
    if (!response.ok) {
      let message = `${providerLabel}回答失败（HTTP ${response.status}）`;
      let hadErrorDetails = false;
      try {
        const json = await response.json();
        if (json?.error) {
          hadErrorDetails = true;
          message = String(json.error);
          if (response.status >= 500 && typeof json?.diagnostic?.message === 'string') {
            message = `${json.diagnostic.message}（请求编号：${json.diagnostic.requestId}）${json.error ? ` 原始错误：${String(json.error).slice(0, 240)}` : ''}`;
          }
          if (json?.debug?.stage) {
            message += `，阶段：${String(json.debug.stage)}`;
          }
        } else if (json?.upstream) {
          hadErrorDetails = true;
          message = typeof json.upstream === 'string'
            ? json.upstream
            : JSON.stringify(json.upstream);
        }
      } catch {
        try {
          const text = await response.text();
          if (text) message = text;
        } catch {}
      }
      if (response.status === 504 && !hadErrorDetails) {
        message = `${providerLabel}请求返回 504，网关或模型服务超时；服务端未返回可核实的原因。`;
      }
      throw new Error(message);
    }

    const contentType = String(response.headers.get('content-type') || '').toLowerCase();
    if (contentType.includes('text/event-stream')) {
      const answer = await consumeStreamResponse(response, options.onDelta);
      if (!answer) {
        throw new Error('模型已返回结果，但 answer 为空（SSE 流无内容）');
      }
      return answer;
    }

    const json = await response.json();
    const answer = String(json?.answer || '').trim();
    if (!answer) {
      const debugInfo = json?.debug
        ? `（响应字段：${json.debug.responseKeys?.join(', ') || '无'}）`
        : '';
      throw new Error(`模型已返回结果，但 answer 为空${debugInfo}`);
    }
    return answer;
  };

  try {
    return await runRequest(true);
  } catch (error) {
    if (serverHandlesRetry || !isRetriableNetworkError(error)) {
      throw error;
    }
    console.warn('[creative] stream request failed, retrying once in stream mode after backoff:', error);
    await new Promise((resolve) => setTimeout(resolve, 1500));
    try {
      return await runRequest(true, true);
    } catch (retryError) {
      if (isRetriableNetworkError(retryError)) {
        const providerLabel = options.provider === 'qwen' ? '千问' : '豆包';
        const detail = retryError instanceof Error && retryError.message ? `（${retryError.message.slice(0, 160)}）` : '';
        throw new Error(`${providerLabel}连接偶发中断，已自动重试但仍未成功${detail}。请稍后再试。`);
      }
      throw retryError;
    }
  }
}

// A lost response is recovered by GET only. Never replay a paid creation request.
export async function waitVideoReceipt(id: string, signal?: AbortSignal): Promise<Response> {
  for (let i = 0; i < 100; i++) {
    signal?.throwIfAborted();
    await new Promise(resolve => setTimeout(resolve, i < 4 ? 1000 : 3000));
    signal?.throwIfAborted();
    try {
      const response = await fetch('/api/seedance/submissions/' + id, {
        credentials: 'include', cache: 'no-store', signal: AbortSignal.timeout(12000),
      });
      if (response.status === 202 || response.status >= 500 || (response.status === 404 && i < 5)) continue;
      if (response.status === 404) break;
      return response;
    } catch { /* Temporary network failure: only retry the status query. */ }
  }
  throw new Error('暂未查到提交结果，请刷新核对原任务，避免重复计费。');
}

export async function createSeedanceTask(options: {
  submissionId?: string;
  productType?: PaintingProductType;
  model: 'doubao-seedance-2-0-260128' | 'doubao-seedance-2-0-fast-260128' | 'doubao-seedance-2-0-mini-260615' | 'doubao-seedance-2-5-260628' | 'doubao-seedance-2-6-flash-261215' | 'MiniMax-H3' | 'wan3.0-video' | 'apimart-wan3.0-video';
  taskMode?: 'generate' | 'video_edit';
  prompt: string;
  resolution: '480p' | '720p' | '768p' | '1080p' | '4k';
  ratio: string;
  duration: number;
  generateAudio: boolean;
  watermark: boolean;
  references?: SeedanceReferenceFile[];
  imageHash?: string;
  directionNumber?: number;
  variationRound?: number;
  creativeSessionId?: string;
}): Promise<SeedanceTaskResult> {
  let headers: Record<string, string> | undefined = {
    'Content-Type': 'application/json',
  };
  let body: BodyInit;

  if (options.references?.length) {
    const formData = new FormData();
    formData.append('prompt', options.prompt);
    if (options.productType) formData.append('productType', options.productType);
    formData.append('model', options.model);
    formData.append('taskMode', options.taskMode || 'generate');
    formData.append('resolution', options.resolution);
    formData.append('ratio', options.ratio);
    formData.append('duration', String(options.duration));
    formData.append('generateAudio', String(options.generateAudio));
    formData.append('watermark', String(options.watermark));
    if (options.imageHash) formData.append('imageHash', options.imageHash);
    if (options.directionNumber) formData.append('directionNumber', String(options.directionNumber));
    if (options.variationRound) formData.append('variationRound', String(options.variationRound));
    if (options.creativeSessionId) formData.append('creativeSessionId', options.creativeSessionId);
    for (const reference of options.references) {
      const field = reference.ornamentView ? ORNAMENT_VIEW_FIELDS[reference.ornamentView] : 'files';
      formData.append(field, reference.file, reference.fileName);
    }
    headers = undefined;
    body = formData;
  } else {
    body = JSON.stringify({
      prompt: options.prompt,
      productType: options.productType,
      model: options.model,
      taskMode: options.taskMode || 'generate',
      resolution: options.resolution,
      ratio: options.ratio,
      duration: options.duration,
      generateAudio: options.generateAudio,
      watermark: options.watermark,
      imageHash: options.imageHash || undefined,
      directionNumber: options.directionNumber || undefined,
      variationRound: options.variationRound || undefined,
      creativeSessionId: options.creativeSessionId || undefined,
    });
  }

  let response: Response;
  const id = options.submissionId;
  try {
    response = await fetch('/api/seedance/tasks', {
      method: 'POST',
      credentials: 'include',
      headers: id ? { ...headers, 'X-Video-Submission-Id': id } : headers,
      body,
    });
  } catch {
    if (!id) {
      recordVideoSubmissionIssue('unconfirmed', '连接中断，模型是否受理待核实');
      throw new Error('视频提交连接中断，无法确认模型是否已受理。请先核对任务记录，避免重复提交。');
    }
    response = await waitVideoReceipt(id);
  }
  if (id && (response.status === 202 || response.status === 504 || response.status === 502)) {
    response = await waitVideoReceipt(id);
  }

  const json = await response.json().catch(() => null);
  if (!response.ok) {
    const providerLabel = options.model === 'MiniMax-H3' ? 'MiniMax H3' : options.model === 'apimart-wan3.0-video' ? '万相3（第三方测试）' : options.model === 'wan3.0-video' ? 'Wan3.0 Video' : 'Seedance';
    let message = `${providerLabel} 创建任务失败（HTTP ${response.status}）`;
    if (json?.error) {
      message = String(json.error);
    } else if (json?.upstream) {
      message = typeof json.upstream === 'string' ? json.upstream : JSON.stringify(json.upstream);
    }
    if (typeof json?.diagnostic?.message === 'string' && response.status >= 500) {
      message = `${json.diagnostic.message}（请求编号：${json.diagnostic.requestId}）${json.error ? ` 原始错误：${String(json.error).slice(0, 240)}` : ''}`;
    } else if (response.status === 504) {
      message = `${json?.error ? `${message} ` : '视频提交返回 504，服务端未返回可核实的原因。'}模型可能已受理；请先核对任务记录，避免重复提交。`;
    }
    const uncertain = Boolean(json?.uncertain || response.status === 504 || !json);
    if (uncertain) {
      recordVideoSubmissionIssue('unconfirmed', '模型是否受理待核实，请勿重复提交');
    } else {
      recordVideoSubmissionIssue('failed', message.slice(0, 240));
    }
    throw Object.assign(new Error(message), { submissionRejected: !uncertain });
  }

  const taskId = String(json?.taskId || json?.id || '');
  if (!taskId) {
    recordVideoSubmissionIssue('unconfirmed', '未收到任务编号，请先核对是否已受理');
    const providerLabel = options.model === 'MiniMax-H3' ? 'MiniMax H3' : options.model === 'apimart-wan3.0-video' ? '万相3（第三方测试）' : options.model === 'wan3.0-video' ? 'Wan3.0 Video' : 'Seedance';
    throw new Error(`${providerLabel} 创建任务失败：服务端未返回任务编号。`);
  }

  const result: SeedanceTaskResult = {
    ok: true,
    taskId,
    status: typeof json?.status === 'string' ? json.status : undefined,
    videoUrl: typeof json?.videoUrl === 'string' ? json.videoUrl : undefined,
    createdAt: typeof json?.createdAt === 'number' ? json.createdAt : undefined,
    updatedAt: typeof json?.updatedAt === 'number' ? json.updatedAt : undefined,
    errorMessage: typeof json?.errorMessage === 'string' ? json.errorMessage : undefined,
    executionExpiresAfter: typeof json?.executionExpiresAfter === 'number' ? json.executionExpiresAfter : undefined,
    directionNumber: options.directionNumber,
    variationRound: options.variationRound,
    response: json?.response || json,
  };
  noteVideoStatusQuery(taskId);
  observeVideoActivity(result, true);
  return result;
}

export type PaintingProductType = 'hanging' | 'sticker' | 'ornament';
export const getPaintingProductType = (profile?: PaintingProfile | null): PaintingProductType => profile?.productType === 'ornament' ? 'ornament' : profile?.productType === 'sticker' ? 'sticker' : 'hanging';
export const getPaintingProductLabel = (profile?: PaintingProfile | null) => getPaintingProductType(profile) === 'ornament' ? '摆件（固定一体）' : getPaintingProductType(profile) === 'sticker' ? 'PVC背胶贴画' : '挂画／卷轴';

export interface PaintingProfile {
  productType?: PaintingProductType;
  widthCm?: number;
  heightCm?: number;
  name?: string;
  style?: string;
  subject?: string;
  colors?: string[];
  borderColor?: string;
  composition?: string;
  material?: string;
  frameColor?: string;
  frameMaterial?: string;
  backboardColor?: string;
  backboardMaterial?: string;
  backboardTexture?: string;
  supportDescription?: string;
  frameStructure?: string;
  texture?: string;
  ratio?: string;
  atmosphere?: string;
  [key: string]: unknown;
}

export interface PaintingIdeaSummary {
  productType?: PaintingProductType;
  id: string;
  title: string;
  summary: string;
  directionNumber?: number;
  durationMin?: number;
  durationMax?: number;
}

export interface PaintingMaterialPlan {
  count: number;
  durationMin: number;
  durationMax: number;
  stylePreset: string;
  newYearBaseStyle?: string;
  character: string;
  audio: string;
  ratio: string;
  scene: string;
  extraRequirements: string;
}

// —— 统一网络错误识别与中文转换（轮询重试与页面展示共用） ——

export const PAINTING_RETRIABLE_HTTP_STATUSES: ReadonlySet<number> = new Set([408, 429, 502, 503, 504]);

export class PaintingHttpError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'PaintingHttpError';
    this.status = status;
  }
}

export function getPaintingHttpStatus(error: unknown): number | null {
  if (error instanceof PaintingHttpError) return error.status;
  if (error && typeof error === 'object' && 'status' in error) {
    const status = Number((error as { status?: unknown }).status);
    return Number.isFinite(status) ? status : null;
  }
  return null;
}

export function isPaintingNetworkFailure(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error || '');
  return /failed to fetch|networkerror|fetch failed|load failed|econnreset|econnrefused|network|abort|timeout|timed out|网络|连接|中断|超时/i.test(message);
}

export function isPaintingRetriableHttpStatus(status: number): boolean {
  return PAINTING_RETRIABLE_HTTP_STATUSES.has(status);
}

// 创建付费批次时，这些错误都代表“后端可能已经创建成功，但响应没有可靠到达前端”。
// 调用方必须保留原 creationRequestId 并先查询，不能换新编号直接重提。
export function isPaintingCreationOutcomeUnknown(error: unknown): boolean {
  const status = getPaintingHttpStatus(error);
  return isPaintingNetworkFailure(error) || (status != null && isPaintingRetriableHttpStatus(status));
}

export function paintingRetryBackoffMs(consecutiveFailures: number): number {
  // 递增退避：1s, 2s, 4s, 8s（封顶 8s）。
  return Math.min(8000, 1000 * Math.pow(2, Math.max(0, consecutiveFailures - 1)));
}

// 把底层网络错误转成用户能理解的中文提示；开发日志可保留原始错误，用户界面绝不展示 Failed to fetch。
export function describePaintingNetworkError(error: unknown, fallback: string): string {
  const message = error instanceof Error ? error.message : String(error || '');
  const status = getPaintingHttpStatus(error);
  if (isPaintingNetworkFailure(error)) {
    return '网络连接暂时中断，已完成的准备进度已保留。你可以点击继续，系统不会重复创建已完成的任务。';
  }
  if (status === 504 || /504|gateway timeout/i.test(message)) {
    return '代理超时（504），已完成的准备进度已保留，请稍后重试。';
  }
  if (status === 401 || /401|登录|鉴权|unauthorized/i.test(message)) {
    return '登录状态已失效，请重新登录后再试。';
  }
  return message || fallback;
}

const PAINTING_TASK_POLL_RETRY_LIMIT = 5;

// 生成幂等请求编号：格式满足后端校验（8-128 位字母/数字/._-）。
export function generatePaintingRequestId(prefix: string): string {
  const random = Array.from({ length: 10 }, () => '0123456789abcdef'[Math.floor(Math.random() * 16)]).join('');
  const ts = Date.now().toString(36);
  const id = `${prefix}-${ts}-${random}`;
  return id.length > 128 ? id.slice(0, 128) : id;
}

export async function waitForPaintingTask<T>(taskId: string, fallbackError: string, timeoutMs = 10 * 60 * 1000): Promise<T> {
  const startedAt = Date.now();
  let consecutiveFailures = 0;
  while (Date.now() - startedAt < timeoutMs) {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    let response: Response;
    try {
      response = await fetch(`/api/painting/tasks/${encodeURIComponent(taskId)}`, {
        credentials: 'include',
      });
    } catch (error) {
      // 浏览器断网 / 代理中断：单次轮询失败不能立即终止整个任务，退避重试。
      consecutiveFailures += 1;
      if (consecutiveFailures > PAINTING_TASK_POLL_RETRY_LIMIT) {
        throw new Error(`${fallbackError}：网络连接暂时中断，已自动重试 ${PAINTING_TASK_POLL_RETRY_LIMIT} 次仍未成功，请检查网络后重试。`);
      }
      await new Promise((resolve) => setTimeout(resolve, paintingRetryBackoffMs(consecutiveFailures)));
      continue;
    }
    const json = await response.json().catch(() => null);
    if (response.ok) {
      // 成功一次后重置连续失败次数。
      consecutiveFailures = 0;
      if (json?.status === 'failed') {
        throw new Error(String(json?.error || fallbackError));
      }
      if (json?.status === 'done') {
        return (json?.result || {}) as T;
      }
      continue;
    }
    if (isPaintingRetriableHttpStatus(response.status)) {
      consecutiveFailures += 1;
      if (consecutiveFailures > PAINTING_TASK_POLL_RETRY_LIMIT) {
        throw new Error(`${fallbackError}：服务暂时不可用（HTTP ${response.status}），已自动重试 ${PAINTING_TASK_POLL_RETRY_LIMIT} 次仍未成功，请稍后重试。`);
      }
      await new Promise((resolve) => setTimeout(resolve, paintingRetryBackoffMs(consecutiveFailures)));
      continue;
    }
    // 400/401/403 等业务/鉴权错误不盲目重试。
    throw new Error(String(json?.error || `${fallbackError}（HTTP ${response.status}）`));
  }
  const timeoutMinutes = Math.max(1, Math.round(timeoutMs / 60000));
  throw new Error(`${fallbackError}：后台处理超过 ${timeoutMinutes} 分钟，已停止等待，请重新点击生成。`);
}

export async function analyzePainting(file: File, productType: PaintingProductType = 'hanging', widthCm?: number, heightCm?: number, ornamentViews?: { back?: File; side?: File }): Promise<PaintingProfile> {
  const formData = new FormData();
  formData.append('file', file, file.name);
  formData.append('productType', productType);
  if (productType === 'sticker' || productType === 'ornament') {
    formData.append('widthCm', String(widthCm ?? (productType === 'ornament' ? 20 : 180)));
    formData.append('heightCm', String(heightCm ?? (productType === 'ornament' ? 20 : 60)));
  }

  if (productType === 'ornament') {
    if (!ornamentViews?.back) throw new Error('请上传本款摆件背面图片');
    formData.append('ornamentBackFile', ornamentViews.back);
    if (ornamentViews.side) formData.append('ornamentSideFile', ornamentViews.side);
  }

  const response = await fetch(productType === 'ornament' ? '/api/ornament/analyze' : productType === 'sticker' ? '/api/sticker/analyze' : '/api/painting/analyze', {
    method: 'POST',
    credentials: 'include',
    body: formData,
  });

  const json = await response.json().catch(() => null);
  if (!response.ok) {
    let message = `挂画分析失败（HTTP ${response.status}）`;
    if (json?.error) {
      message = String(json.error);
    }
    throw new Error(message);
  }

  const taskId = String(json?.taskId || '');
  if (!taskId) throw new Error('挂画分析任务创建失败：服务端未返回任务编号。');
  const result = await waitForPaintingTask<{ profile?: PaintingProfile }>(taskId, '挂画分析失败');
  return result.profile && typeof result.profile === 'object'
    ? result.profile
    : {};
}

export interface PaintingIdeasResult {
  ideas: PaintingIdeaSummary[];
  batch: number;
  totalBatches: number;
}

export async function generatePaintingIdeas(
  profile: PaintingProfile,
  plan: PaintingMaterialPlan,
  batch = 0,
  options?: { variationRound?: number; avoidIdeas?: string[]; clientRequestId?: string }
): Promise<PaintingIdeasResult> {
  const productType = getPaintingProductType(profile);
  const response = await fetch(productType === 'ornament' ? '/api/ornament/ideas' : productType === 'sticker' ? '/api/sticker/ideas' : '/api/painting/ideas', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      profile,
      productType,
      plan,
      batch,
      variationRound: options?.variationRound || 0,
      avoidIdeas: options?.avoidIdeas || [],
      ...(options?.clientRequestId ? { clientRequestId: options.clientRequestId } : {}),
    }),
  });

  const json = await response.json().catch(() => null);
  if (!response.ok) {
    // 幂等编号对应的后台任务已失效（服务重启/过期）：明确返回，绝不假装任务仍在执行。
    if (response.status === 410 && json?.invalidated) {
      throw new Error('任务已失效，需要重新生成当前批次。');
    }
    let message = `创意方案生成失败（HTTP ${response.status}）`;
    if (json?.error) {
      message = String(json.error);
    }
    throw new Error(message);
  }

  const taskId = String(json?.taskId || '');
  if (!taskId) throw new Error('创意方案任务创建失败：服务端未返回任务编号。');

  // 幂等命中且原任务已完成：后端直接带回结果，无需再轮询。
  if (json?.deduplicated === true && json?.result) {
    const result = json.result as PaintingIdeasResult;
    return {
      ideas: Array.isArray(result?.ideas) ? result.ideas : [],
      batch: Number.isFinite(Number(result?.batch)) ? Number(result.batch) : batch,
      totalBatches: Number.isFinite(Number(result?.totalBatches)) ? Number(result.totalBatches) : 1,
    };
  }

  const result = await waitForPaintingTask<PaintingIdeasResult>(taskId, '创意方案生成失败');
  return {
    ideas: Array.isArray(result?.ideas) ? result.ideas : [],
    batch: Number.isFinite(Number(result?.batch)) ? Number(result.batch) : batch,
    totalBatches: Number.isFinite(Number(result?.totalBatches)) ? Number(result.totalBatches) : 1,
  };
}

export async function generatePaintingIdeaPrompt(
  profile: PaintingProfile,
  idea: PaintingIdeaSummary,
  context?: {
    durationMin?: number;
    durationMax?: number;
    ratio?: string;
    stylePreset?: string;
    newYearBaseStyle?: string;
    character?: string;
    audio?: string;
    scene?: string;
    extraRequirements?: string;
    elementVariationIndex?: number;
    previousPrompt?: string;
    productType?: PaintingProductType;
  }
): Promise<{ prompt: string; duration: number }> {
  const productType = context?.productType || getPaintingProductType(profile);
  const response = await fetch(productType === 'ornament' ? '/api/ornament/idea-prompt' : productType === 'sticker' ? '/api/sticker/idea-prompt' : '/api/painting/idea-prompt', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ profile, idea, productType, ...(context || {}) }),
  });

  const json = await response.json().catch(() => null);
  if (!response.ok) {
    let message = `完整提示词生成失败（HTTP ${response.status}）`;
    if (json?.error) {
      message = String(json.error);
    }
    throw new Error(message);
  }

  // 完整提示词可能因质量检查触发二次生成，耗时会超过反向代理的同步请求窗口。
  // 服务端改为后台任务后在这里统一轮询，避免“自动生成视频”按钮一直转圈。
  if (response.status === 202 || json?.taskId) {
    const taskId = String(json?.taskId || '');
    if (!taskId) throw new Error('完整提示词任务创建失败：服务端未返回任务编号。');
    const result = await waitForPaintingTask<{ prompt?: string; duration?: number }>(taskId, '完整提示词生成失败', 3 * 60 * 1000);
    const prompt = String(result?.prompt || '').trim();
    if (!prompt) throw new Error('完整提示词生成失败：后台任务返回内容为空。');
    const parsedDuration = Number(result?.duration);
    const fallbackDuration =
      context?.durationMin && context?.durationMax
        ? Math.round((context.durationMin + context.durationMax) / 2)
        : 8;
    return {
      prompt,
      duration: Number.isFinite(parsedDuration) && parsedDuration > 0 ? parsedDuration : fallbackDuration,
    };
  }

  const prompt = String(json?.prompt || '').trim();
  const parsedDuration = Number(json?.duration);
  const fallbackDuration =
    context?.durationMin && context?.durationMax
      ? Math.round((context.durationMin + context.durationMax) / 2)
      : 8;
  return {
    prompt,
    duration: Number.isFinite(parsedDuration) && parsedDuration > 0 ? parsedDuration : fallbackDuration,
  };
}

const pendingSeedanceQueries = new Map<string, Promise<SeedanceTaskResult>>();

export function querySeedanceTask(taskId: string): Promise<SeedanceTaskResult> {
  const pending = pendingSeedanceQueries.get(taskId);
  if (pending) return pending;
  const query = fetchSeedanceTaskStatus(taskId).finally(() => pendingSeedanceQueries.delete(taskId));
  pendingSeedanceQueries.set(taskId, query);
  return query;
}

async function fetchSeedanceTaskStatus(taskId: string): Promise<SeedanceTaskResult> {
  noteVideoStatusQuery(taskId);
  const response = await fetch(`/api/seedance/tasks/${encodeURIComponent(taskId)}`, {
    method: 'GET',
    credentials: 'include',
  });

  const json = await response.json().catch(() => null);
  if (!response.ok) {
    const providerLabel = taskId.startsWith('minimax-h3_') ? 'MiniMax H3' : taskId.startsWith('apimart-wan3_') ? '万相3（第三方测试）' : taskId.startsWith('wan3_') ? 'Wan3.0 Video' : 'Seedance';
    let message = `${providerLabel} 查询任务失败（HTTP ${response.status}）`;
    if (json?.error) {
      message = String(json.error);
    } else if (json?.upstream) {
      message = typeof json.upstream === 'string' ? json.upstream : JSON.stringify(json.upstream);
    }
    throw new Error(message);
  }

  const result: SeedanceTaskResult = {
    ok: true,
    taskId: String(json?.taskId || taskId),
    status: typeof json?.status === 'string' ? json.status : undefined,
    videoUrl: typeof json?.videoUrl === 'string' ? json.videoUrl : undefined,
    createdAt: typeof json?.createdAt === 'number' ? json.createdAt : undefined,
    updatedAt: typeof json?.updatedAt === 'number' ? json.updatedAt : undefined,
    executionExpiresAfter: typeof json?.executionExpiresAfter === 'number' ? json.executionExpiresAfter : undefined,
    errorMessage: typeof json?.errorMessage === 'string' ? json.errorMessage : undefined,
    response: json?.response || json,
  };
  observeVideoActivity(result);
  return result;
}

export type PaintingBatchTaskStatus =
  | 'queued'
  | 'generating_prompt'
  | 'prompt_ready'
  | 'submitting_seedance'
  | 'seedance_submitted'
  | 'rendering'
  | 'video_succeeded'
  | 'saving_to_library'
  | 'completed'
  | 'retry_waiting'
  | 'failed'
  | 'paused'
  | 'stopped'
  | 'needs_review';

export interface PaintingBatchTask {
  id: number;
  batchRunId: string;
  directionNumber: number;
  batchIndex: number;
  variationRound: number;
  ideaId: string;
  ideaTitle: string;
  ideaSummary: string;
  duration: number;
  seedanceTaskId: string;
  videoUrl: string;
  libraryItemId: number | null;
  libraryItem: Record<string, unknown> | null;
  status: PaintingBatchTaskStatus;
  retryCount: number;
  saveRetryCount: number;
  errorMessage: string;
  diversityLedger: Record<string, unknown>;
  createdAt: number;
  updatedAt: number;
}

export interface PaintingBatchRun {
  id: number;
  batchRunId: string;
  paintingName: string;
  profile: PaintingProfile;
  plan: PaintingMaterialPlan;
  imageHash: string;
  uploadHistoryId: number | null;
  stylePreset: string;
  model: string;
  resolution: string;
  ratio: string;
  generateAudio: boolean;
  watermark: boolean;
  variationRound: number;
  totalDirections: number;
  targetFolderId: number | null;
  targetFolderName: string;
  status: PaintingBatchTaskStatus | 'running' | 'completed' | 'failed' | 'paused' | 'stopped' | 'needs_review';
  controlStatus: 'running' | 'paused' | 'stopping' | 'stopped';
  options: Record<string, unknown>;
  createdAt: number;
  updatedAt: number;
}

export interface PaintingBatchRunCounts {
  total: number;
  completed: number;
  failed: number;
  needsReview: number;
  stopped: number;
  rendering: number;
  generatingPrompt: number;
}

export interface PaintingBatchRunDetail {
  ok: boolean;
  run: PaintingBatchRun;
  tasks: PaintingBatchTask[];
  counts: PaintingBatchRunCounts;
}

export interface PaintingFolderBinding {
  id: number;
  paintingName: string;
  uploadHistoryId: number | null;
  imageHash: string;
  folderId: number;
  folderName: string;
  createdAt: number;
  updatedAt: number;
}

export interface PaintingBatchRunEstimate {
  model: string;
  resolution: string;
  ratePerSecond: number | null;
  currency: string;
  pricingNote: string;
}

// 全自动批量开放日常模型与第三方测试渠道；其他模型仍保留在手动视频生成入口。
export const SEEDANCE_2_6_FLASH_MODEL = 'doubao-seedance-2-6-flash-261215';
export const SEEDANCE_2_6_FLASH_PROMO_END_DATE = '2027-01-31';

export function getSeedance26FlashPromoStatus(nowMs = Date.now()) {
  const bjDate = new Date(nowMs + 8 * 3600 * 1000).toISOString().slice(0, 10);
  const active = bjDate <= SEEDANCE_2_6_FLASH_PROMO_END_DATE;
  const endMs = Date.parse(`${SEEDANCE_2_6_FLASH_PROMO_END_DATE}T23:59:59+08:00`);
  const daysRemaining = active ? Math.max(0, Math.ceil((endMs - nowMs) / (24 * 3600 * 1000))) : 0;
  return {
    active,
    expired: !active,
    endDate: SEEDANCE_2_6_FLASH_PROMO_END_DATE,
    daysRemaining,
    expiringSoon: active && daysRemaining <= 7,
  };
}

export const SEEDANCE_BATCH_MODEL = 'doubao-seedance-2-0-mini-260615';
export const SEEDANCE_BATCH_RESOLUTION = '480p';
export const SEEDANCE_BATCH_MODEL_OPTIONS = [
  { value: 'wan3.0-video', label: '千问 Wan3.0 Video（官方）' },
  { value: 'apimart-wan3.0-video', label: '万相3（第三方测试）' },
  { value: 'doubao-seedance-2-0-mini-260615', label: 'Seedance 2.0 Mini' },
] as const;
export function getPaintingBatchResolutionOptions(_model: string): readonly string[] {
  return ['480p', '720p'];
}
export function getPaintingBatchDefaultResolution(_model: string): '480p' | '720p' {
  return '480p';
}
export const SEEDANCE_PRICING_NOTE = '费用按所选模型、分辨率与时长估算，实际以平台账单为准。';

// 按秒估算单价（元/秒），与后端 getSeedanceRatePerSecond 保持一致。
export function getSeedanceRatePerSecond(model: string, resolution = '720p', nowMs = Date.now()): number | null {
  const res = String(resolution || '720p').toLowerCase();
  if (model === 'MiniMax-H3') return res === '768p' ? 0.5 : null;
  if (model === SEEDANCE_2_6_FLASH_MODEL) {
    const { active } = getSeedance26FlashPromoStatus(nowMs);
    if (res === '480p') return active ? 0.29 : 0.363;
    if (res === '720p') return active ? 0.62 : 0.78;
    return null;
  }
  if (model === 'doubao-seedance-2-0-mini-260615') return res === '480p' ? 0.1 : res === '720p' ? 0.2 : null;
  if (model === 'doubao-seedance-2-0-fast-260128') return res === '480p' ? 0.278 : res === '720p' ? 0.598 : null;
  if (model === 'doubao-seedance-2-0-260128') return res === '480p' ? 0.46 : res === '720p' ? 1.0 : null;
  if (model === 'doubao-seedance-2-5-260628') return res === '720p' ? 1.5 : null;
  if (model === 'apimart-wan3.0-video') return res === '480p' ? 0.21 : res === '720p' ? 0.42 : res === '1080p' ? 0.84 : null;
  if (model === 'wan3.0-video') return res === '480p' ? 0.3 : res === '720p' ? 0.6 : res === '1080p' ? 1.2 : null;
  return null;
}

export interface CreatePaintingBatchRunOptions {
  file: File;
  ornamentSideFile?: File | null;
  ornamentBackFile?: File | null;
  upperWoodFile?: File | null;
  lowerWoodFile?: File | null;
  profile: PaintingProfile;
  plan: PaintingMaterialPlan;
  ideas: PaintingIdeaSummary[];
  totalDirections: number;
  startOrder: string;
  requestedCount: number;
  model: string;
  resolution: string;
  ratio: string;
  variationRound: number;
  creativeSessionId?: string;
  generateAudio: boolean;
  watermark: boolean;
  stylePreset: string;
  uploadHistoryId?: number | null;
  targetFolderId?: number | null;
  targetFolderName?: string;
  onlyUnused?: boolean;
  autoEnhance480p?: boolean;
  creationRequestId: string;
}

async function readJsonError(response: Response, fallback: string): Promise<PaintingHttpError> {
  let message = fallback;
  try {
    const json = await response.json();
    if (json?.error) {
      message = String(json.error);
    } else if (json?.upstream) {
      message = typeof json.upstream === 'string' ? json.upstream : JSON.stringify(json.upstream);
    }
  } catch {}
  return new PaintingHttpError(message, response.status);
}

export async function getPaintingBatchRunEstimate(options: {
  model?: string;
  resolution?: string;
}): Promise<PaintingBatchRunEstimate> {
  const params = new URLSearchParams();
  if (options.model) params.set('model', options.model);
  if (options.resolution) params.set('resolution', options.resolution);
  const response = await fetch(`/api/painting/batch-runs/estimate?${params.toString()}`, {
    credentials: 'include',
  });
  const json = await response.json().catch(() => null);
  if (!response.ok) {
    throw await readJsonError(response, `批量任务估算失败（HTTP ${response.status}）`);
  }
  return (json?.estimate || {}) as PaintingBatchRunEstimate;
}

// 批量生成历史按设备隔离：每台设备（浏览器）生成一次稳定编号，存在 localStorage，
// 随创建/列表请求带给服务端，服务端只返回本设备的批次。编号只含字母数字与 _-，与服务端校验一致。
const KELONG_DEVICE_ID_STORAGE_KEY = 'kelong-device-id';

export function getKelongDeviceId(): string {
  try {
    const existing = window.localStorage.getItem(KELONG_DEVICE_ID_STORAGE_KEY);
    if (existing && /^[A-Za-z0-9_-]{1,64}$/.test(existing)) return existing;
    const generated = (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function')
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 24)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
    window.localStorage.setItem(KELONG_DEVICE_ID_STORAGE_KEY, generated);
    return generated;
  } catch {
    return '';
  }
}

export async function createPaintingBatchRun(options: CreatePaintingBatchRunOptions): Promise<{
  batchRunId: string;
  status: string;
  controlStatus: string;
  totalDirections: number;
  taskCount: number;
  deduplicated: boolean;
  targetFolderId: number | null;
  targetFolderName: string;
}> {
  const formData = new FormData();
  formData.append('file', options.file, options.file.name);
  if (getPaintingProductType(options.profile) === 'hanging') {
    if (options.upperWoodFile) formData.append('upperWoodFile', options.upperWoodFile, options.upperWoodFile.name);
    if (options.lowerWoodFile) formData.append('lowerWoodFile', options.lowerWoodFile, options.lowerWoodFile.name);
  }
  if (getPaintingProductType(options.profile) === 'ornament') {
    if (!options.ornamentBackFile) throw new Error('请上传本款摆件背面图片');
    formData.append('ornamentBackFile', options.ornamentBackFile);
    if (options.ornamentSideFile) formData.append('ornamentSideFile', options.ornamentSideFile);
  }
  formData.append('profile', JSON.stringify(options.profile));
  formData.append('plan', JSON.stringify(options.plan));
  formData.append('ideas', JSON.stringify(options.ideas));
  formData.append('totalDirections', String(options.totalDirections));
  formData.append('startOrder', options.startOrder);
  formData.append('requestedCount', String(options.requestedCount));
  formData.append('model', options.model);
  formData.append('resolution', options.resolution);
  formData.append('ratio', options.ratio);
  formData.append('variationRound', String(options.variationRound));
  if (options.creativeSessionId) formData.append('creativeSessionId', options.creativeSessionId);
  formData.append('generateAudio', String(options.generateAudio));
  formData.append('watermark', String(options.watermark));
  formData.append('stylePreset', options.stylePreset);
  formData.append('creationRequestId', options.creationRequestId);
  if (options.uploadHistoryId) {
    formData.append('uploadHistoryId', String(options.uploadHistoryId));
  }
  if (options.targetFolderId) {
    formData.append('targetFolderId', String(options.targetFolderId));
  }
  if (options.targetFolderName) {
    formData.append('targetFolderName', options.targetFolderName);
  }
  formData.append('onlyUnused', String(options.onlyUnused === true));
  formData.append('autoEnhance480p', String(options.autoEnhance480p === true));

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 45_000);
  let response: Response;
  try {
    response = await fetch('/api/painting/batch-runs', {
      method: 'POST',
      credentials: 'include',
      headers: { 'X-Device-Id': getKelongDeviceId() },
      body: formData,
      signal: controller.signal,
    });
  } finally {
    window.clearTimeout(timeout);
  }

  const json = await response.json().catch(() => null);
  if (!response.ok) {
    throw await readJsonError(response, `创建批量任务失败（HTTP ${response.status}）`);
  }

  const batchRunId = String(json?.batchRunId || '');
  if (!batchRunId) {
    throw new Error('创建批量任务失败：服务端未返回任务编号。');
  }

  return {
    batchRunId,
    status: String(json?.status || ''),
    controlStatus: String(json?.controlStatus || ''),
    totalDirections: Number(json?.totalDirections) || 0,
    taskCount: Number(json?.taskCount) || 0,
    deduplicated: json?.deduplicated === true,
    targetFolderId: json?.targetFolderId ?? null,
    targetFolderName: String(json?.targetFolderName || ''),
  };
}

export async function getPaintingBatchRun(batchRunId: string): Promise<PaintingBatchRunDetail> {
  const response = await fetch(`/api/painting/batch-runs/${encodeURIComponent(batchRunId)}`, {
    credentials: 'include',
  });
  const json = await response.json().catch(() => null);
  if (!response.ok) {
    throw await readJsonError(response, `读取批量任务失败（HTTP ${response.status}）`);
  }
  return {
    ok: true,
    run: (json?.run || {}) as PaintingBatchRun,
    tasks: (Array.isArray(json?.tasks) ? json.tasks : []) as PaintingBatchTask[],
    counts: (json?.counts || {}) as PaintingBatchRunCounts,
  };
}

export async function getPaintingBatchRunByRequest(requestId: string): Promise<{ found: boolean; detail?: PaintingBatchRunDetail }> {
  const response = await fetch(`/api/painting/batch-runs/by-request/${encodeURIComponent(requestId)}`, {
    credentials: 'include',
  });
  const json = await response.json().catch(() => null);
  if (!response.ok) {
    throw await readJsonError(response, `按请求编号查询批次失败（HTTP ${response.status}）`);
  }
  if (!json?.found) {
    return { found: false };
  }
  return {
    found: true,
    detail: {
      ok: true,
      run: (json?.run || {}) as PaintingBatchRun,
      tasks: (Array.isArray(json?.tasks) ? json.tasks : []) as PaintingBatchTask[],
      counts: (json?.counts || {}) as PaintingBatchRunCounts,
    },
  };
}

export async function listPaintingBatchRuns(): Promise<PaintingBatchRun[]> {
  const response = await fetch('/api/painting/batch-runs', {
    credentials: 'include',
    headers: { 'X-Device-Id': getKelongDeviceId() },
  });
  const json = await response.json().catch(() => null);
  if (!response.ok) {
    throw await readJsonError(response, `读取批量任务列表失败（HTTP ${response.status}）`);
  }
  return (Array.isArray(json?.runs) ? json.runs : []) as PaintingBatchRun[];
}

export async function deletePaintingBatchRun(batchRunId: string): Promise<void> {
  const response = await fetch(`/api/painting/batch-runs/${encodeURIComponent(batchRunId)}`, {
    method: 'DELETE',
    credentials: 'include',
  });
  if (!response.ok) {
    throw await readJsonError(response, `删除批量生成历史失败（HTTP ${response.status}）`);
  }
}

async function postPaintingBatchRunAction(batchRunId: string, action: 'pause' | 'resume' | 'stop'): Promise<void> {
  const response = await fetch(`/api/painting/batch-runs/${encodeURIComponent(batchRunId)}/${action}`, {
    method: 'POST',
    credentials: 'include',
  });
  if (!response.ok) {
    throw await readJsonError(response, `批量任务操作失败（HTTP ${response.status}）`);
  }
}

export function pausePaintingBatchRun(batchRunId: string): Promise<void> {
  return postPaintingBatchRunAction(batchRunId, 'pause');
}

export function resumePaintingBatchRun(batchRunId: string): Promise<void> {
  return postPaintingBatchRunAction(batchRunId, 'resume');
}

export function stopPaintingBatchRun(batchRunId: string): Promise<void> {
  return postPaintingBatchRunAction(batchRunId, 'stop');
}

export async function retryPaintingBatchTask(taskId: number): Promise<{ taskId: number; status: string }> {
  const response = await fetch(`/api/painting/batch-tasks/${taskId}/retry`, {
    method: 'POST',
    credentials: 'include',
  });
  const json = await response.json().catch(() => null);
  if (!response.ok) {
    throw await readJsonError(response, `查询原任务失败（HTTP ${response.status}）`);
  }
  return {
    taskId: Number(json?.taskId) || taskId,
    status: String(json?.status || ''),
  };
}

export async function resubmitPaintingBatchTask(taskId: number, options?: { confirm?: boolean }): Promise<{ taskId: number; status: string }> {
  const response = await fetch(`/api/painting/batch-tasks/${taskId}/resubmit`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ confirm: options?.confirm === true }),
  });
  const json = await response.json().catch(() => null);
  if (!response.ok) {
    throw await readJsonError(response, `重新提交任务失败（HTTP ${response.status}）`);
  }
  return {
    taskId: Number(json?.taskId) || taskId,
    status: String(json?.status || ''),
  };
}

export async function getPaintingUsedDirections(imageHash: string, variationRound: number, productType: PaintingProductType = 'hanging', creativeSessionId = ''): Promise<number[]> {
  const params = new URLSearchParams();
  params.set('imageHash', imageHash);
  params.set('variationRound', String(variationRound));
  params.set('productType', productType);
  if (creativeSessionId) params.set('creativeSessionId', creativeSessionId);
  const response = await fetch(`/api/painting/used-directions?${params.toString()}`, {
    credentials: 'include',
  });
  const json = await response.json().catch(() => null);
  if (!response.ok) {
    throw await readJsonError(response, `读取已使用方向失败（HTTP ${response.status}）`);
  }
  return (Array.isArray(json?.usedDirections) ? json.usedDirections : []).map(Number);
}

export async function sha256File(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

export async function getPaintingFolderBinding(imageHash: string, paintingName?: string, productType: PaintingProductType = 'hanging'): Promise<PaintingFolderBinding | null> {
  const params = new URLSearchParams();
  if (paintingName?.trim()) params.set('paintingName', paintingName.trim());
  params.set('productType', productType);
  const query = params.toString();
  const response = await fetch(`/api/painting/folder-binding/${encodeURIComponent(imageHash)}${query ? `?${query}` : ''}`, {
    credentials: 'include',
  });
  if (response.status === 404) {
    return null;
  }
  const json = await response.json().catch(() => null);
  if (!response.ok) {
    throw await readJsonError(response, `读取挂画文件夹绑定失败（HTTP ${response.status}）`);
  }
  return (json?.binding || null) as PaintingFolderBinding | null;
}

export async function setPaintingFolderBinding(options: {
  productType?: PaintingProductType;
  paintingName?: string;
  uploadHistoryId?: number | null;
  imageHash: string;
  folderId?: number | null;
  folderName?: string;
}): Promise<{ folderId: number; folderName: string }> {
  const response = await fetch('/api/painting/folder-binding', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(options),
  });
  const json = await response.json().catch(() => null);
  if (!response.ok) {
    throw await readJsonError(response, `保存挂画文件夹绑定失败（HTTP ${response.status}）`);
  }
  return {
    folderId: Number(json?.folderId) || 0,
    folderName: String(json?.folderName || ''),
  };
}

/**
 * 【人物说话：是/否】标记的权威措辞。提示词模板必须插值这里的字符串，
 * 不要另抄字面量——正则与提示词一旦不一致，解析会静默返回 null（等同「旧记录」），
 * 功能会无声失效且没有任何报错。
 */
export const HUMAN_SPEECH_MARKER_TOKENS = {
  yes: '【人物说话：是】',
  no: '【人物说话：否】',
} as const;

// 宽松解析：容忍半角冒号、空白。HUMAN_SPEECH_MARKER_TOKENS 是提示词要求 AI 输出的规范写法，
// 改 tokens 就必须同步改下面的正则，反之亦然（否则解析静默返回 null、功能无声失效）。
const HUMAN_SPEECH_MARKER_PATTERN = /【\s*人物说话\s*[：:]\s*(是|否)\s*】/;

// 只匹配独占一行的标记（允许行首行尾空白），用于整行删除
const HUMAN_SPEECH_MARKER_LINE_PATTERN = /^[^\S\n]*【\s*人物说话\s*[：:]\s*(?:是|否)\s*】[^\S\n]*\n?/gm;

/**
 * 读取反推结果里的【人物说话：是/否】标记（宽松解析，容忍半角冒号与空白）。
 * 返回 null 表示没找到标记（改造前的历史记录，或 AI 未按格式输出），
 * 此时调用方不应改动声音开关，避免误关掉用户需要的声音。
 *
 * 与 HUMAN_SPEECH_MARKER_TOKENS 双向耦合：tokens 是提示词要求 AI 输出的规范写法，
 * 本函数及 stripHumanSpeechMarker 据此解析。改任何一处的措辞必须同步另一处，
 * 否则解析会静默返回 null、功能无声失效。提示词规则常量 HUMAN_SPEECH_MARKER_RULE
 * （CreativeCreationPage.tsx）必须插值这些 tokens，不得另抄字面量。
 */
export function extractHumanSpeechMarker(text: string): boolean | null {
  const match = HUMAN_SPEECH_MARKER_PATTERN.exec(String(text || ''));
  if (!match) return null;
  return match[1] === '是';
}

/**
 * 删除标记，用于把反推结果填进右侧提示词框之前做清理。
 * 先删独占一行的标记（连同换行），再清掉同行内联残留，最后收敛空行。
 *
 * 与 HUMAN_SPEECH_MARKER_TOKENS 双向耦合（同 extractHumanSpeechMarker），
 * 正则措辞需与 tokens 一致。三个正则保持独立字面量、不要合并成共享 RegExp 对象：
 * /g 正则用于 exec 时 lastIndex 有状态（会漏匹配），而 replace 每次重置 lastIndex。
 */
export function stripHumanSpeechMarker(text: string): string {
  return String(text || '')
    .replace(HUMAN_SPEECH_MARKER_LINE_PATTERN, '')
    .replace(/【\s*人物说话\s*[：:]\s*(?:是|否)\s*】/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * 【台词：…】标记的权威措辞。与 HUMAN_SPEECH_MARKER_TOKENS 同理：提示词模板必须插值
 * 这里的前后缀，不得另抄字面量——一旦措辞和正则对不上，解析会静默返回空数组，
 * 右侧提示词框里一句台词都不会标绿，且没有任何报错。
 */
export const DIALOGUE_MARKER_TOKENS = {
  prefix: '【台词：',
  suffix: '】',
} as const;

/**
 * 抽取反推结果里的台词标记，按出现顺序返回台词原文。找不到任何标记时返回空数组
 * （改造前的历史记录，或 AI 未按格式输出），调用方据此不标任何东西。
 *
 * 容忍半角冒号与标记内的空白；标记内容为空的行直接丢弃。
 */
export function extractDialogueLines(text: string): string[] {
  const source = String(text || '');
  if (!source) return [];
  // /g 正则在函数内新建：模块级共享的 /g 正则带 lastIndex 状态，
  // 多次 matchAll 之间会互相干扰、漏掉匹配。
  const pattern = /【\s*台词\s*[：:]\s*([^】]*?)\s*】/g;
  const lines: string[] = [];
  for (const match of source.matchAll(pattern)) {
    const line = match[1].trim();
    if (line) lines.push(line);
  }
  return lines;
}

/**
 * 删除台词标记行，用于把反推结果填进右侧提示词框之前做清理。
 * 与 DIALOGUE_MARKER_TOKENS 双向耦合（同 extractHumanSpeechMarker）。
 */
export function stripDialogueMarkers(text: string): string {
  return String(text || '')
    .replace(/^[^\S\n]*【\s*台词\s*[：:][^】]*】[^\S\n]*\n?/gm, '')
    .replace(/【\s*台词\s*[：:][^】]*】/g, '');
}

/**
 * 一次性清掉反推结果开头的全部机器可读标记（人声判定 + 台词）。
 * 同步路径只调这一个函数，避免将来新增标记时漏清一种、把标记发给了视频模型。
 */
export function stripReverseMarkers(text: string): string {
  return stripDialogueMarkers(stripHumanSpeechMarker(text))
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export type AutoAudioReverseMode = 'direct' | 'replace' | 'image' | 'painting';

// 只有前三个反推模式自动设置声音；第四个「装饰画创意素材」以及将来新增的模式一律不碰，
// 让它们落到 null（保持用户手动设置），而不是掉进 hasSpeech 分支。
const AUTO_AUDIO_IN_SCOPE_MODES: ReadonlySet<AutoAudioReverseMode> = new Set(['direct', 'replace', 'image']);

/**
 * 决定同步提示词时要不要自动设置「生成声音」开关。
 * 返回 null 表示不改动开关，用户此前的手动设置原样保留。
 */
export function resolveAutoAudioSetting(options: {
  hasSpeech: boolean | null;
  explicitPreference?: boolean | null;
  mode: AutoAudioReverseMode;
  model: string;
}): boolean | null {
  const { hasSpeech, explicitPreference, mode, model } = options;
  if (!AUTO_AUDIO_IN_SCOPE_MODES.has(mode)) return null;
  // MiniMax H3 声音开关保持关闭，不参与自动声音切换。
  if (model === 'MiniMax-H3') return null;
  // 用户在额外调整中的明确要求，高于对原素材是否有人声的判断。
  if (typeof explicitPreference === 'boolean') return explicitPreference;
  // 历史记录或 AI 未按格式输出时保持现状，不猜。
  if (typeof hasSpeech !== 'boolean') return null;
  return hasSpeech;
}
