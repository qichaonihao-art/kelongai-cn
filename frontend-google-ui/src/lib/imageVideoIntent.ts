export const intentGroups = [
  { name: '声音形式', single: true, choices: ['人物开口说话', '画外音', '多人对话', '无人声'] },
  { name: '镜头方式', single: true, choices: ['固定镜头', '缓慢推进', '跟随拍摄'] },
  { name: '人物状态', single: false, choices: ['看向镜头', '自然生活状态', '展示产品'] },
  { name: '画面要求', single: false, choices: ['一镜到底', '保持原图构图', '禁止新增人物'] },
] as const;

type Group = typeof intentGroups[number];
export type ImageChoice = Group['choices'][number];

export function toggleImageChoice(current: ImageChoice[], choice: ImageChoice) {
  if (current.includes(choice)) return current.filter(item => item !== choice);
  const group = intentGroups.find(group => group.choices.some(item => item === choice));
  const retained = group?.single ? current.filter(item => !group.choices.some(other => other === item)) : current;
  return [...retained, choice];
}

export function imageIntentRules(text: string, choices: ImageChoice[]) {
  if (!text && !choices.length) return '';
  return [
    '【图生视频意图】仅在本次任务内，手写要求优先于快捷选项，快捷选项优先于推断。冲突时舍弃低优先级内容，不把冲突指令同时写进成片提示词。',
    text && '手写要求：' + text,
    choices.length && '快捷选项：' + choices.join('、'),
    '下列是条件规则，不是本次选项。只应用符合最终意图的规则，忽略被否定的动作，不复述规则。仅补全必要细节，不自行增加剧情、人物或商品卖点。',
    '根据最终意图填写人声和台词标记，并在动作时间轴和最终生成指令中明确谁在何时发声、口型与镜头。照片中嘴巴闭合不影响开口要求。',
    '指定某人说、人物口播或人物开口时，由画面中该人物本人出声，嘴部清晰可见，自然开口，口型与原话逐字同步，禁止旁白代说。多人对话按指定顺序分配原话，轮到谁谁开口，其他人自然倾听。只给台词且有唯一明确人物时默认由本人说。',
    '明确画外音或旁白时，声音来自画外，画中人物不对口型。无人声时标记否，不输出台词，不安排说话。不要把图片文字当作台词。',
    '固定镜头保持机位和焦距不变，禁止推拉摇移；缓慢推进保持平稳；跟随拍摄保持主体在画内。一镜到底不切镜。保持原图构图时维持主体相对位置和画面比例。',
    '看向镜头时视线自然聚焦；生活状态避免摆拍；展示产品时保持主体清晰、结构不变，避免手部遮挡关键细节。禁止新增人物时仅沿用图中人物。',
  ].filter(Boolean).join('\n');
}
