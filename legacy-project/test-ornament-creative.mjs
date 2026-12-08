import { ornamentSizeRule, readOrnamentSizeFromPrompt, withOrnamentSizePrompt } from './ornament-size.mjs';
import { validateReplacementPrompt } from './product-replacement.mjs';
// All upstream requests are mocked; never creates paid video tasks.
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { Readable } from 'node:stream';
import { EventEmitter } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ORNAMENT_FRAMEWORKS, ORNAMENT_MARKER, ORNAMENT_RED_CLOTH_DIRECTION, ORNAMENT_PLACEMENT_DIRECTIONS, ORNAMENT_PLACEMENT_PUSH_DIRECTIONS, ORNAMENT_HANDOFF_DIRECTIONS, ORNAMENT_CARRY_REVEAL_DIRECTIONS, ORNAMENT_HANDOFF_REVEAL_DIRECTIONS, ORNAMENT_RED_CLOTH_DIRECTIONS, ORNAMENT_ADJUST_DIRECTIONS, ORNAMENT_TOUCH_DETAIL_DIRECTIONS, buildOrnamentVideoRequest, buildOrnamentIdeasRequest, normalizeOrnamentProfile, ornamentScaleRules, inspectOrnamentPromptIssues, inspectOrnamentMotionIssues, ensureOrnamentPrompt, ornamentProfileFromPrompt, ornamentReferenceGuide, ornamentVideoReferenceGuide, ornamentWanVideoMotionLock } from './ornament-creative.mjs';
import { productUsageHash } from './sticker-creative.mjs';
process.env.RUNTIME_STATE_DIR = mkdtempSync(join(tmpdir(), 'kelong-ornament-test-'));
process.env.KELONG_SKIP_LISTEN = '1';
for (const key of ['ARK_API_KEY', 'MINIMAX_API_KEY', 'SEEDANCE_API_KEY', 'DASHSCOPE_API_KEY']) process.env[key] = 'test-only';
let reply = '{}'; const replies = []; const payloads = [];
globalThis.fetch = async (url, init = {}) => {
  const payload = JSON.parse(String(init.body || '{}')); payloads.push({ url: String(url), payload });
  if (String(url).endsWith('/responses')) return Response.json({ output: [{ type: 'message', content: [{ type: 'output_text', text: replies.length ? replies.shift() : reply }] }] });
  if (String(url).endsWith('/chat/completions')) return Response.json({ choices: [{ message: { content: reply } }] });
  return Response.json({ id: 'stub-video', task_id: 'stub-video', output: { task_id: 'stub-video', task_status: 'PENDING' }, base_resp: { status_code: 0 } });
};
const server = await import('./server.mjs');
const profile = normalizeOrnamentProfile({ name: '马到成功固定一体摆台', subject: '马与题字', colors: ['红色', '金色'] });
assert.equal(profile.widthCm, 20); assert.equal(profile.heightCm, 20);
assert.deepEqual(readOrnamentSizeFromPrompt(ornamentSizeRule({ widthCm: 25, heightCm: 30 })), { widthCm: 25, heightCm: 30 });
assert.equal((withOrnamentSizePrompt(ornamentSizeRule() + '正文', { widthCm: 25, heightCm: 30 }).match(/【摆台真实尺寸】/g) || []).length, 1);
const customProfile = normalizeOrnamentProfile({ ...profile, widthCm: 25, heightCm: 30 });
for (const framework of ORNAMENT_FRAMEWORKS) assert.match(ensureOrnamentPrompt('正文', customProfile, framework.directionNumber), /外框宽25厘米、高30厘米/);
const defaultScale = ornamentScaleRules(profile);
assert.match(defaultScale, /摆台宽约为肩宽的50%/);
assert.match(defaultScale, /摆台高约为全身高的12.1%/);
assert.match(defaultScale, /半个成人肩宽/);
assert.match(defaultScale, /不前伸到镜头前/);
assert.match(defaultScale, /放到桌柜上后不能突然变大或缩小/);
const customScale = ornamentScaleRules(customProfile);
assert.match(customScale, /外框宽25厘米、高30厘米/);
assert.match(customScale, /肩宽的62.5%/);
assert.match(customScale, /全身高的18.2%/);
assert.doesNotMatch(customScale, /本款20×20厘米|宽约半个成人肩宽/);
for (const framework of ORNAMENT_FRAMEWORKS) {
 const request = buildOrnamentVideoRequest(profile, framework, {}, {});
 assert.match(request, /外框宽20厘米、高20厘米/, '全部框架的提示词请求都携带真实尺寸');
 const finalPrompt = ensureOrnamentPrompt('展示摆台。', profile, framework.directionNumber);
 assert.match(finalPrompt, /外框宽20厘米、高20厘米/);
 assert.equal((finalPrompt.match(/【摆台与(?:人物|场景)真实比例】/g) || []).length, 1);
 if (ORNAMENT_PLACEMENT_DIRECTIONS.has(framework.directionNumber) || ORNAMENT_PLACEMENT_PUSH_DIRECTIONS.has(framework.directionNumber) || ORNAMENT_CARRY_REVEAL_DIRECTIONS.has(framework.directionNumber)) assert.ok(finalPrompt.includes(defaultScale), `落台方向${framework.directionNumber}保留手部真实比例`);
 if (ORNAMENT_HANDOFF_DIRECTIONS.has(framework.directionNumber) || ORNAMENT_HANDOFF_REVEAL_DIRECTIONS.has(framework.directionNumber)) {
   assert.match(finalPrompt, /交接及撤手全过程保持同一件产品的实体大小/);
   assert.doesNotMatch(finalPrompt, /放到桌柜上后不能突然变大或缩小/);
 }
 if (framework.directionNumber <= 28) assert.doesNotMatch(framework.shotRule, /12%-20%|25%-40%|10%-20%/);
}
const plan = { durationMin: 5, durationMax: 8, stylePreset: 'modern-minimal', ratio: '9:16', productType: 'ornament' };
const imageData = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
const imagePath = join(process.env.RUNTIME_STATE_DIR, 'test.png'); writeFileSync(imagePath, Buffer.from(imageData, 'base64'));
const imageBytes = Buffer.from(imageData, 'base64');
const front = new File([imageBytes], 'front.png', { type: 'image/png' });
const back = new File([imageBytes, 'new-back'], 'back.png', { type: 'image/png' });
const sideView = new File([imageBytes, 'new-side'], 'side.png', { type: 'image/png' });
const backPath = join(process.env.RUNTIME_STATE_DIR, 'back.png');
writeFileSync(backPath, Buffer.concat([imageBytes, Buffer.from('new-back')]));
const batchOptions = { ornamentReferences: { back: { imagePath: backPath } } };
async function formRequest(form, pathname = '/api/seedance/tasks') {
 const webRequest = new Request(`http://localhost${pathname}`, { method: 'POST', body: form });
 const request = Readable.from([Buffer.from(await webRequest.arrayBuffer())]);
 request.headers = { 'content-type': webRequest.headers.get('content-type'), host: 'localhost' };
 request.url = pathname;
 return request;
}
async function ornamentReq(body, views = { front, back }) {
 const form = new FormData();
 for (const [key, value] of Object.entries(body)) form.append(key, String(value));
 for (const [view, file] of Object.entries(views)) form.append(`ornament${view[0].toUpperCase()}${view.slice(1)}File`, file);
 return formRequest(form);
}
const dataUrl = async file => `data:${file.type};base64,${Buffer.from(await file.arrayBuffer()).toString('base64')}`;
const frontUrl = await dataUrl(front);
const backUrl = await dataUrl(back);
const sideUrl = await dataUrl(sideView);
function sentVideoImages() {
 const payload = payloads.at(-1).payload;
 return payload.input?.media
   ? payload.input.media.filter(item => item.type === 'reference_image').map(item => item.url)
   : payload.content.filter(item => item.type === 'image_url').map(item => item.image_url.url);
}
const req = body => {
 const listeners = {}; const request = { url: '/api/seedance/tasks', headers: { host: 'localhost' }, on(event, cb) { listeners[event] = cb; return request; }, destroy() {} };
 queueMicrotask(() => { listeners.data?.(JSON.stringify(body)); listeners.end?.(); }); return request;
};
const res = () => Object.assign(new EventEmitter(), { status: 0, body: '', writeHead(status, headers) { this.status = status; this.headers = headers; }, end(body) { this.body = String(body); this.emit('finish'); } });
assert.equal(ORNAMENT_FRAMEWORKS.length, 44);
assert.match(ornamentReferenceGuide(false), /图2是同一款的背面/);
assert.match(ornamentReferenceGuide(true), /图3是同一款的侧面/);
assert.match(ornamentVideoReferenceGuide(false, 2), /手持阶段下边框由人物在腰侧托扶，落稳后/);
assert.match(ornamentVideoReferenceGuide(false, 41), /全程在腰侧由人物托扶交接，下边框不接触台面/);
assert.match(ornamentVideoReferenceGuide(false, 0), /陈列或落稳后/);
for (const direction of ORNAMENT_FRAMEWORKS.map(f => f.directionNumber)) {
 const physical = ensureOrnamentPrompt('摆台已在台面，镜头固定。', profile, direction);
 assert.match(physical, /【唯一产品实体】全片只有一件完整摆台/);
 assert.match(physical, /正面图案、背板和固定后撑属于这同一件产品/);
 assert.match(physical, /【正背同体连续性】图1的正面印刷层与图2的背板属于同一块圆角薄面板/);
 assert.doesNotMatch(physical, /第二块|第二件|黑色背板|背靠背/, `方向${direction}不得把错误画面写进最终提示词`);
 const request = buildOrnamentVideoRequest(profile, ORNAMENT_FRAMEWORKS[direction - 1], plan, {});
 assert.doesNotMatch(request, /第二块|第二件|黑色背板|背靠背/, `方向${direction}的生成指令不能诱导重复摆件`);
 assert.doesNotMatch(physical, /本次视频只发送正面照片|镜头始终位于摆台正面半空间/, `方向${direction}不再禁止自然侧拍`);
}
for (const direction of [2, 3, 21, 36, 39, 41]) {
 const wrapped = ensureOrnamentPrompt(`拍摄本款摆台。\n【本方向视频参考图】本次视频只发送正面照片。镜头始终位于摆台正面半空间。\n总时长：8秒`, profile, direction);
 assert.doesNotMatch(wrapped, /本次视频只发送正面照片|镜头始终位于摆台正面半空间/);
 assert.match(wrapped, /【正背同体连续性】/);
 if ([2, 41].includes(direction)) assert.doesNotMatch(wrapped, /一处落台位置|从首帧到结束原位站稳/);
}
const placementPrompt = ensureOrnamentPrompt('人物托扶摆台并轻放到边柜，立稳后撤手。', profile, 2);
const handoffPrompt = ensureOrnamentPrompt('成年女儿把摆台交给父亲，父亲接稳。', profile, 41);
assert.match(placementPrompt, /手持时下边框由人物在腰侧托扶，落稳后正面下边框直接贴合台面站立/);
assert.match(handoffPrompt, /交接时下边框由人物双手托扶，整个方向不落台/);
assert.doesNotMatch(handoffPrompt, /正面下边框直接贴合台面站立|支撑件仅位于产品背面并向后撑地/);
const oldFinalPrompt = `${handoffPrompt}\n${ornamentReferenceGuide(false)}`;
assert.doesNotMatch(ensureOrnamentPrompt(oldFinalPrompt, profile, 41), /【本款摆件参考图】/);
assert.match(inspectOrnamentMotionIssues(ensureOrnamentPrompt('父亲接稳后，把摆台放到桌上。', profile, 41), 41).join(''), /不安排落台/);
assert.match(inspectOrnamentMotionIssues(ensureOrnamentPrompt('正面摆台后方还有第二件背板摆件。', profile, 3), 3).join(''), /多个实体/);
assert.deepEqual(inspectOrnamentMotionIssues(ensureOrnamentPrompt('摄影机沿桌沿侧移，摆台保持原位。', profile, 13), 13), []);
assert.match(inspectOrnamentMotionIssues(ensureOrnamentPrompt('摄影机沿桌沿侧移，摆台保持原位。', profile, 3), 3).join(''), /本方向机位固定/);
assert.deepEqual(inspectOrnamentMotionIssues(ensureOrnamentPrompt('镜头保持固定，背景祖母缓慢移动茶杯，摆台保持原位。', profile, 4), 4), []);
assert.match(inspectOrnamentMotionIssues(ensureOrnamentPrompt('人物托扶摆台轻放到边柜，落稳撤手后摆台缓缓转向。', profile, 2), 2).join(''), /撤手后不能再移动或转向/);
assert.match(inspectOrnamentMotionIssues(ensureOrnamentPrompt('摆台自己在桌面上缓缓旋转。', profile, 13), 13).join(''), /无人操作时自行运动/);
assert.match(inspectOrnamentMotionIssues(ensureOrnamentPrompt('镜头继续移动，摆台原地溶解变回正面。', profile, 22), 22).join(''), /原地溶解/);
assert.deepEqual(inspectOrnamentMotionIssues(ensureOrnamentPrompt('摄影机沿摆台正面一侧约20度小弧线移动。', profile, 27), 27), []);
assert.deepEqual(inspectOrnamentMotionIssues(ensureOrnamentPrompt('摄影机在摆台前侧斜向缓慢移动。', profile, 28), 28), []);
assert.match(inspectOrnamentMotionIssues(ensureOrnamentPrompt('摄影机拍到人物把摆台拿起移动。', profile, 28), 28).join(''), /移动或重新放置摆台/);
assert.deepEqual(inspectOrnamentMotionIssues(ensureOrnamentPrompt('前景摆台稳立于茶桌前侧，后景人物把茶杯放到桌上后撤手。', profile, 4), 4), []);
assert.deepEqual(inspectOrnamentMotionIssues(ensureOrnamentPrompt('后景人物拿起茶壶缓缓斟茶，前景摆台清晰稳定。', profile, 4), 4), []);
assert.deepEqual(inspectOrnamentMotionIssues(ensureOrnamentPrompt('自然光线缓缓移动掠过摆台正面纹路。', profile, 13), 13), []);
assert.deepEqual(inspectOrnamentMotionIssues(ensureOrnamentPrompt('视角由左侧台面平稳转向摆台完整正面。', profile, 22), 22), []);
assert.deepEqual(inspectOrnamentMotionIssues(ensureOrnamentPrompt('后景人物缓缓转向窗边整理茶席，前景摆台清晰稳定。', profile, 4), 4), []);
assert.match(inspectOrnamentMotionIssues(ensureOrnamentPrompt('后景人物把摆台放到茶桌中央。', profile, 4), 4).join(''), /移动或重新放置摆台/);
assert.match(inspectOrnamentMotionIssues(ensureOrnamentPrompt('人物顺手转动摆台展示侧面。', profile, 4), 4).join(''), /移动或重新放置摆台/);
assert.doesNotMatch(placementPrompt, /搬放或转向|搬运、转向/);
const fixedCameraSet = new Set([1, 2, 3, 4, 5, 11, 16, 18, 20, 25, 32, 41, 42, 43, 44]);
const sideOrBackSet = new Set([36, 39]);
const movingProductSet = new Set([...ORNAMENT_PLACEMENT_DIRECTIONS, ...ORNAMENT_PLACEMENT_PUSH_DIRECTIONS, ...ORNAMENT_HANDOFF_DIRECTIONS, ...ORNAMENT_CARRY_REVEAL_DIRECTIONS, ...ORNAMENT_HANDOFF_REVEAL_DIRECTIONS]);
for (const f of ORNAMENT_FRAMEWORKS) {
 const wrapped = ensureOrnamentPrompt('0-6秒：按本方向平稳展示。\n总时长：6秒', profile, f.directionNumber);
 const wanLocked = ornamentWanVideoMotionLock(wrapped, f.directionNumber);
 const reqText = buildOrnamentVideoRequest(profile, { ...f, summary: f.action }, { durationMin: 6, durationMax: 8 }, { label: '现代简约', direction: '浅色木面与柔和自然光', wardrobe: ['米白'] });
 assert.match(wrapped, /【正背同体连续性】/, `方向${f.directionNumber}必须保留正背同体连续性`);
 assert.match(wrapped, /严禁在环境保持连续时让摆台原地溶解/, `方向${f.directionNumber}必须禁止摆台原地溶解`);
 assert.doesNotMatch(wrapped, /摄影机推拉摇移、切换机位/, `方向${f.directionNumber}不得残留通用推拉摇移文案`);
 assert.match(wanLocked, /【本方向摄像机与摆台运动分工】/, `方向${f.directionNumber}必须包含运动分工`);
 assert.doesNotMatch(wanLocked, /将总时长划分为4个完全等长的时间段/, `方向${f.directionNumber}不得叠加Wan3四等分强制运镜`);
 if (fixedCameraSet.has(f.directionNumber)) {
  for (const sample of [wrapped, wanLocked, reqText]) {
   assert.doesNotMatch(sample, /镜头按本方向移动|执行本框架指定的摄影机运动|按连续路径平稳起停|摄影机只沿本方向路径运动|摄影机运动不改变产品实体尺寸|看到不同视角仅来自摄影机移动/, `固定机位方向${f.directionNumber}不得出现矛盾的运镜文案`);
  }
 } else if (sideOrBackSet.has(f.directionNumber)) {
  assert.match(wanLocked, /允许按本方向拍摄侧沿或侧后视角/, `侧后方向${f.directionNumber}保留侧沿/侧后许可`);
 } else {
  assert.doesNotMatch(wanLocked, /允许侧拍及框架指定的侧后视角|允许按本方向拍摄侧沿或侧后视角/, `正面运镜方向${f.directionNumber}不得提示侧后视角`);
  assert.match(wanLocked, /全程保持在摆台正前方视域内，绝不绕行至摆台侧后方或背面/, `正面运镜方向${f.directionNumber}必须锁定正前方视域`);
 }
 if (!movingProductSet.has(f.directionNumber) && !sideOrBackSet.has(f.directionNumber)) {
  assert.doesNotMatch(wrapped, /露出图2中实际可见的背板、固定座和支撑形状/, `纯正面方向${f.directionNumber}不得主动诱发露出图2背面细节`);
 }
 if (!movingProductSet.has(f.directionNumber) && !ORNAMENT_ADJUST_DIRECTIONS.has(f.directionNumber)) {
  assert.match(wrapped, /绝不自行移动或转动|保持原位不动|位置与朝向全程不变|接触位置、倾角和朝向从首帧到结束保持不变/, `静态方向${f.directionNumber}必须锁定无外力不动`);
 }
}
for (const [limit, expected] of [[10, [3, 4, 3]], [20, [6, 7, 7]], [30, [8, 11, 11]], [42, [14, 14, 14]]]) {
 const actual = ['none', 'single', 'multi'].map(type => ORNAMENT_FRAMEWORKS.slice(0, limit).filter(f => f.castType === type).length);
 assert.deepEqual(actual, expected, `前${limit}个方向的无人/单人/多人分布`);
}
assert.ok(ORNAMENT_FRAMEWORKS.slice(34, 40).every(f => f.castType === 'none'), '产品细节镜头保持无人');
assert.ok(ORNAMENT_FRAMEWORKS.slice(42).every(f => !f.castType), '第43、44号保持原状');
for (const direction of [4, 7, 12, 14, 15, 21, 24, 28, 42]) {
 const action = ORNAMENT_FRAMEWORKS[direction - 1].action;
 assert.match(action, /祖父|祖母/);
 assert.match(action, /父亲|母亲|女儿|女孩/);
}
assert.match(buildOrnamentVideoRequest(profile, { ...ORNAMENT_FRAMEWORKS[2], summary: '旧方案有人聊天' }, plan, {}), /【本方向人数】无可见人物/);
for (const [direction, rule] of [[3, /每一镜均为0名真实人物/], [4, /全片人物总数严格为3位/], [5, /全片人物总数严格为2位/], [20, /不得出现第二人/]]) {
 const wrapped = ensureOrnamentPrompt('0-6秒：固定展示。\n总时长：7秒', profile, direction);
 assert.match(wrapped, rule);
 assert.match(wrapped, /【跨镜头人数锁定】[^\n]+\n总时长：7秒$/);
 assert.equal(ensureOrnamentPrompt(wrapped, profile, direction), wrapped, `方向${direction}重复包装不得叠加人数规则`);
}
for (const f of ORNAMENT_FRAMEWORKS) {
 const style = { style: { label: '东方轻奢雅居', direction: '深胡桃木柜体与暖灰台面。人物可穿改良中式服装。柔和侧窗光。', wardrobe: ['深咖'] }, character: '一位女主人' };
 const prefix = ensureOrnamentPrompt('摆台按方向展示。\n总时长：8秒', profile, f.directionNumber, style).split('【摆件创意正文】')[0];
 const videoRequest = buildOrnamentVideoRequest(profile, f, plan, {});
 assert.match(prefix, /【场景物理连续性】承托摆台的桌柜与台面、书架、墙面及其余固定陈设/);
 if (fixedCameraSet.has(f.directionNumber)) assert.match(prefix, /本方向机位固定，不靠推拉摇移制造动态/);
 else if (sideOrBackSet.has(f.directionNumber)) assert.match(prefix, /运镜时仅由摄影机沿框架指定路径移动/);
 else assert.match(prefix, /运镜时仅由摄影机在摆台正前方视域内沿框架指定路径平稳移动/);
 assert.match(videoRequest, /【场景物理连续性】/);
 if (ORNAMENT_PLACEMENT_DIRECTIONS.has(f.directionNumber)) assert.match(prefix, new RegExp(`仅第${String(f.directionNumber).padStart(2, '0')}号由指定单人托扶摆台并一次落台`));
 else if (ORNAMENT_PLACEMENT_PUSH_DIRECTIONS.has(f.directionNumber)) assert.match(prefix, new RegExp(`仅第${String(f.directionNumber).padStart(2, '0')}号由指定单人托扶摆台一次落台并撤手，随后摄影机正面缓推`));
 else if (ORNAMENT_HANDOFF_DIRECTIONS.has(f.directionNumber)) assert.match(prefix, new RegExp(`仅第${String(f.directionNumber).padStart(2, '0')}号由指定两人完成一次走近腰侧手持交接`));
 else if (ORNAMENT_CARRY_REVEAL_DIRECTIONS.has(f.directionNumber)) assert.match(prefix, /仅第25号由指定单人托持盖红布摆台一次落台立稳，再手揭红布/);
 else if (ORNAMENT_HANDOFF_REVEAL_DIRECTIONS.has(f.directionNumber)) assert.match(prefix, /仅第32号由来客托持盖红布摆台走近停步，再由主人手揭红布/);
 else if (ORNAMENT_ADJUST_DIRECTIONS.has(f.directionNumber)) assert.match(prefix, /仅第11号由指定单人轻扶外框贴台小幅摆正后撤手/);
 else if (ORNAMENT_TOUCH_DETAIL_DIRECTIONS.has(f.directionNumber)) assert.match(prefix, /仅第34号允许一只手指尖轻划表面展示质感，摆台原位不动/);
 else assert.match(prefix, /摆台与承托台面的接触位置、倾角和朝向从首帧到结束保持不变/);
 if (f.directionNumber === 29) assert.match(prefix, /仅第29号由揭幕者移动红布/);
 if (f.castType === 'none' || f.directionNumber === 44) {
  assert.match(prefix, /【本方向摆台动作】首帧摆台已稳立|【本方向摆台动作】摆台首帧已稳立/);
  assert.match(prefix, /全程无人操作物件/);
  assert.doesNotMatch(prefix, /人物搬运时|人物可穿|服装建议主色|第41号礼赠|落台后确认整件站稳再撤手|有人搬放时|双手只是轻扶|一位女主人/);
  assert.match(prefix, /场景的家具、墙面、织物、配色和光线/);
 } else if (!movingProductSet.has(f.directionNumber) && !ORNAMENT_ADJUST_DIRECTIONS.has(f.directionNumber)) {
  assert.doesNotMatch(prefix, /人物搬运时|第41号礼赠|双手只是轻扶/);
 }
}
assert.match(ensureOrnamentPrompt('正文', profile, 2), /仅一位人物从腰侧托扶同一件完整摆台/);
assert.match(ensureOrnamentPrompt('正文', profile, 29), /一位揭幕者只抓住并移走覆盖正面的红布/);
assert.match(ensureOrnamentPrompt('正文', profile, 41), /仅赠送者先迈步走近接收者两三步/);
assert.match(ensureOrnamentPrompt('正文', profile, 43), /讲解者仅在产品左右两侧空处摊掌示意/);
assert.deepEqual(inspectOrnamentMotionIssues(ensureOrnamentPrompt('0-8秒摆台稳稳摆放在柜上，摄影机侧移。', profile, 13), 13), []);
assert.match(inspectOrnamentMotionIssues(ensureOrnamentPrompt('0-2秒：一位女人把摆台拿起放到桌上。', profile, 3), 3).join(''), /摆台应从首帧原位站稳/);
assert.match(inspectOrnamentMotionIssues(ensureOrnamentPrompt('0-2秒：一位女人在书房看书。', profile, 3), 3).join(''), /全程无人/);
assert.deepEqual(inspectOrnamentMotionIssues(ensureOrnamentPrompt('0-2秒：一位女人把摆台拿起放到桌上。', profile, 2), 2), []);
assert.match(inspectOrnamentMotionIssues(ensureOrnamentPrompt('0-3秒展示摆台正面，3-4秒切到摆台背面展示支架。', profile, 3), 3).join(''), /本方向不安排背面或后撑镜头/);
assert.deepEqual(inspectOrnamentMotionIssues(ensureOrnamentPrompt('0-3秒从侧后方展示真实背面和支架。', profile, 36), 36), []);
for (const direction of [2, 3, 4, 41, 44]) {
 assert.match(inspectOrnamentMotionIssues(ensureOrnamentPrompt('0-2秒：桌子自行向左滑动，摆台留在画面中央。', profile, direction), direction).join(''), /固定的桌柜或背景自行运动/);
}
assert.match(inspectOrnamentMotionIssues(ensureOrnamentPrompt('0-2秒：书架向右缓慢移动，摆台不动。', profile, 3), 3).join(''), /固定的桌柜或背景自行运动/);
assert.deepEqual(inspectOrnamentMotionIssues(ensureOrnamentPrompt('0-2秒：摄影机沿桌面缓缓移动，书架与摆台保持原位。', profile, 13), 13), []);
assert.match(inspectOrnamentMotionIssues(ensureOrnamentPrompt('0-2秒：摄影机跟随桌子边缘移动，桌子自己向右滑动。', profile, 3), 3).join(''), /固定的桌柜或背景自行运动/);
for (const direction of [15, 44]) assert.deepEqual(inspectOrnamentMotionIssues(ORNAMENT_FRAMEWORKS[direction - 1].action, direction), [], `方向${direction}的运镜或对焦不是摆台移动`);

assert.equal(ORNAMENT_FRAMEWORKS.filter(f => f.group === '场景纵深扫拍').length, 10);
assert.equal(ORNAMENT_FRAMEWORKS.filter(f => f.group === '场景小弧环视').length, 8);
assert.match(ORNAMENT_FRAMEWORKS[1].action, /贴稳|立稳/);
for (const f of ORNAMENT_FRAMEWORKS.slice(0, 28).filter(f => !movingProductSet.has(f.directionNumber))) assert.doesNotMatch(f.action, /托扶整件|搬放摆台|人物.*转正/);
for (const f of ORNAMENT_FRAMEWORKS) {
 assert.doesNotMatch(f.action, /底座/, `方向${f.directionNumber}不得出现诱导前置支架的“底座”`);
 assert.doesNotMatch(f.shotRule, /底座/, `方向${f.directionNumber}景别规则不得出现“底座”`);
 if (f.directionNumber !== 36 && f.directionNumber !== 29) assert.doesNotMatch(f.action, /支撑可见|固定支撑和桌面|支撑与落台/, `正面方向${f.directionNumber}不得要求支撑可见`);
 assert.deepEqual(inspectOrnamentMotionIssues(f.action, f.directionNumber), [], `方向${f.directionNumber}自带动作描述不得自相矛盾`);
 assert.deepEqual(inspectOrnamentPromptIssues(f.action, f.directionNumber), [], `方向${f.directionNumber}自带动作描述不得触发结构报错`);
}
assert.deepEqual(ORNAMENT_FRAMEWORKS.filter(f => /传递|呈递|递给|交接/.test(f.action) && !/焦点交接/.test(f.title)).map(f => f.directionNumber), [5, 16, 41]);
// 15个人物互动/移动方向（10移动 + 5强互动）专项回归校验
assert.equal(movingProductSet.size + ORNAMENT_ADJUST_DIRECTIONS.size + ORNAMENT_TOUCH_DETAIL_DIRECTIONS.size + 1, 15, '10移动+5强互动共计15个方向');
for (const n of [...ORNAMENT_PLACEMENT_DIRECTIONS, ...ORNAMENT_PLACEMENT_PUSH_DIRECTIONS, ...ORNAMENT_CARRY_REVEAL_DIRECTIONS]) {
 assert.match(inspectOrnamentMotionIssues(ensureOrnamentPrompt('人物把摆台放到柜上，落稳撤手后摆台缓缓转向。', profile, n), n).join(''), /撤手后不能再移动或转向/, `落台方向${n}须拦截撤手后自转`);
}
for (const n of [...ORNAMENT_HANDOFF_DIRECTIONS, ...ORNAMENT_HANDOFF_REVEAL_DIRECTIONS]) {
 assert.match(inspectOrnamentMotionIssues(ensureOrnamentPrompt('接收者接稳后，把摆台放到桌上。', profile, n), n).join(''), /不安排落台/, `交接方向${n}须拦截落台`);
}
for (const n of ORNAMENT_RED_CLOTH_DIRECTIONS) {
 assert.ok(inspectOrnamentPromptIssues('开场完整展示摆台，镜头推近。', n).length, `红布方向${n}须要求红布遮盖与手揭`);
 assert.ok(inspectOrnamentPromptIssues('开场红布遮盖摆台，红布消失后展示摆台。', n).length, `红布方向${n}须拦截红布凭空消失`);
}
assert.match(inspectOrnamentMotionIssues(ensureOrnamentPrompt('人物把摆台拿起翻转展示。', profile, 11), 11).join(''), /不得离台拿起或翻转/);
assert.match(inspectOrnamentMotionIssues(ensureOrnamentPrompt('人物微调摆正，撤手后摆台缓缓转向。', profile, 11), 11).join(''), /撤手后不能再移动或转向/);
assert.deepEqual(inspectOrnamentMotionIssues(ensureOrnamentPrompt('极近景中指尖从摆台正面左侧缓慢移动到右侧展示做工，摆台原位不动。', profile, 34), 34), []);
assert.deepEqual(inspectOrnamentMotionIssues(ensureOrnamentPrompt('一只纤细的手移到摆台正面主图上方轻划展示细节，随后收向侧外。', profile, 34), 34), []);
assert.match(inspectOrnamentMotionIssues(ensureOrnamentPrompt('人物把摆台拿起放到桌上。', profile, 34), 34).join(''), /移动或重新放置摆台/);
assert.match(inspectOrnamentMotionIssues(ensureOrnamentPrompt('人物把摆台移到桌子右侧。', profile, 34), 34).join(''), /移动或重新放置摆台/);
assert.match(inspectOrnamentMotionIssues(ensureOrnamentPrompt('手转动摆台展示细节。', profile, 34), 34).join(''), /移动或重新放置摆台/);
for (let b = 0; b < 5; b++) {
 const batchIdeasReq = buildOrnamentIdeasRequest(profile, plan, b, 0, {});
 assert.doesNotMatch(batchIdeasReq, /只有本条指定的第2号允许碰摆台/, `第${b + 1}批创意方案请求不得残留旧的第2号独占景别规则`);
}
assert.match(ORNAMENT_FRAMEWORKS[40].action, /走近/);
assert.match(ORNAMENT_FRAMEWORKS[40].action, /禁止两人原本贴身原地互递/);
assert.match(buildOrnamentVideoRequest(profile, ORNAMENT_FRAMEWORKS[40], plan, {}), /严禁将图2背面支撑件画到正面或下边框前方/);
assert.doesNotMatch(buildOrnamentVideoRequest(profile, ORNAMENT_FRAMEWORKS[35], plan, {}), /本方向为正面或前侧视角/);
const square25 = normalizeOrnamentProfile({ widthCm: 25, heightCm: 25 });
for (const f of ORNAMENT_FRAMEWORKS.slice(5, 10)) {
 const prompt = ensureOrnamentPrompt('连续推近展示。', square25, f.directionNumber);
 assert.match(prompt, /外框宽25厘米、高25厘米/);
 assert.ok(prompt.includes(f.action));
 assert.equal(ensureOrnamentPrompt(prompt, square25, f.directionNumber), prompt);
}
assert.equal(new Set(ORNAMENT_FRAMEWORKS.map(f => f.title)).size, 44);
assert.doesNotMatch(ORNAMENT_FRAMEWORKS.map(f => f.title + f.action).join('\n'), /胸前偏下|胸前双手|坐姿托扶展示/);
for (const n of [13, 14, 15]) assert.match(ORNAMENT_FRAMEWORKS[n - 1].action, /书桌|茶台|餐边柜/);
const reveal = ORNAMENT_FRAMEWORKS[ORNAMENT_RED_CLOTH_DIRECTION - 1];
assert.equal(reveal.directionNumber, 29);
assert.equal(reveal.title, '红布揭幕展示');
assert.match(reveal.action, /一位成年人站在台面一侧/);
assert.match(reveal.action, /摆台与固定支架全程原位不动/);
assert.match(reveal.action, /红布与揭幕动作保持不变/);
assert.equal(reveal.shotRule, '', '红布框架不追加新的占比或景别约束');
assert.deepEqual(Object.fromEntries([...new Set(ORNAMENT_FRAMEWORKS.map(f => f.group))].map(group => [group, ORNAMENT_FRAMEWORKS.filter(f => f.group === group).length])), {
 '人物与生活场景': 5, '生活场景缓推展示': 5, '场景纵深扫拍': 10, '场景小弧环视': 8, '产品与空间景别变化': 6, '局部特写': 6,
 '人物礼赠交接': 1, '家人互动陈列': 1, '人物讲解展示': 1, '静物景深交接': 1,
});
for (const f of ORNAMENT_FRAMEWORKS.filter(f => f.directionNumber !== 29)) {
 const request = buildOrnamentVideoRequest(profile, { ...f, summary: '旧框架：镜头推近摆台特写' }, plan, {});
 assert.ok(request.includes(f.action), '固定动作必须进入实际请求');
 if (f.directionNumber <= 5) assert.match(f.shotRule, /固定机位，不推近/);
 if (f.directionNumber >= 6 && f.directionNumber <= 10) {
  assert.match(f.shotRule, /完整结束，再让摄影机|后方生活空间/);
  assert.match(f.shotRule, /完整产品|完整摆台/);
  assert.match(f.shotRule, /全程一镜到底/);
  assert.doesNotMatch(f.shotRule, /全程不推近|人物持续同框/);
 }
 if (f.directionNumber >= 11 && f.directionNumber <= 34) assert.match(f.shotRule, /人物|产品/);
 assert.match(request, /【单镜头动作与收尾】/);
 assert.match(ensureOrnamentPrompt('模型正文', profile, f.directionNumber), /【景别与构图要求】/, '提交模型前也确定性保留构图要求');
}

for (const scene of ['玄关柜', '书桌', '茶台']) {
 const request = buildOrnamentVideoRequest(profile, reveal, { ...plan, scene }, {});
 assert.ok(request.includes(scene));
 assert.match(request, /第0秒摆件已在台面稳定站立/);
 assert.match(request, /向上及侧方揭布/);
 assert.match(request, /主体与固定支架位置和倾角不变/);
 assert.match(request, /一位揭幕者位于台面侧方/);
 assert.doesNotMatch(request, /无人镜头不添加手/);
}
assert.ok(inspectOrnamentPromptIssues('开场完整展示摆台，镜头推近。', 29).length);
assert.ok(inspectOrnamentPromptIssues('开场红布遮盖摆台，红布消失后展示摆台。', 29).length);
assert.equal(inspectOrnamentPromptIssues(reveal.action, 29).length, 0);
assert.equal(inspectOrnamentPromptIssues('0–1秒：红布盖住摆台；1–3秒：手抓上角揭开红布；3–6秒：完整展示摆台。', 29).length, 0);
assert.deepEqual(ORNAMENT_FRAMEWORKS.map(f => f.directionNumber), Array.from({ length: 44 }, (_, i) => i + 1));
assert.throws(() => normalizeOrnamentProfile({ supportStructure: 'separate' }), /分离式/);
assert.equal(productUsageHash('same', 'ornament'), 'ornament:same');
assert.equal(productUsageHash('same', 'hanging'), 'same');
const corrected = normalizeOrnamentProfile({ name: '换款式', frameMaterial: '实木', backboardMaterial: '金属', frameStructure: '固定宽支撑', subject: '另一款正面图案' });
assert.equal(corrected.frameMaterial, '实木'); assert.equal(corrected.backboardMaterial, '金属');
assert.equal(corrected.subject, '另一款正面图案'); assert.equal(corrected.frameStructure, '固定宽支撑');
assert.equal(inspectOrnamentPromptIssues('实木边框配金属背板。').length, 0);
assert.ok(inspectOrnamentPromptIssues('正面是立体佛像。').length);
assert.ok(inspectOrnamentPromptIssues('正面覆盖玻璃。').length);
assert.ok(inspectOrnamentPromptIssues('折叠后撑杆，移入圆形框体。').length);
assert.equal(inspectOrnamentPromptIssues('金色铝合金边框与木质背板，后部连接一根细金属支撑杆。').length, 0);
assert.notEqual(productUsageHash('same', 'sticker'), productUsageHash('same', 'ornament'));
assert.ok(inspectOrnamentPromptIssues('从支架取下主体，单独展示盘面。').length);
assert.ok(inspectOrnamentPromptIssues('将摆件贴墙，揭膜。').length);
assert.ok(inspectOrnamentPromptIssues('金马活过来奔跑。').length);
assert.equal(inspectOrnamentPromptIssues('禁止拆下主体；不得揭膜。').length, 0);
assert.ok(inspectOrnamentPromptIssues('禁止拆架，但把盘面取下单独展示。').length);
assert.ok(inspectOrnamentPromptIssues('将圆盘放回独立托架。').length);
reply = JSON.stringify({ name: '固定一体摆台', supportStructure: 'fixed', frameMaterial: '实木', backboardColor: '白色', frameStructure: '固定连接的宽支撑' });
const analysis = await server.analyzePaintingCore({ image: `data:image/png;base64,${imageData}`, productType: 'ornament', ornamentBackFile: back }, 'test', 'analysis');
assert.equal(analysis.profile.frameMaterial, '实木'); assert.equal(analysis.profile.backboardColor, '白色'); assert.equal(analysis.profile.backboardMaterial, undefined);
assert.equal(analysis.profile.widthCm, 20); assert.equal(analysis.profile.heightCm, 20);
assert.equal(analysis.profile.productType, 'ornament'); assert.equal(analysis.profile.supportStructure, 'fixed');
const analysisContent = payloads.at(-1).payload.input[0].content;
assert.deepEqual(analysisContent.filter(item => item.type === 'input_image').map(item => item.image_url), [frontUrl, backUrl]);
assert.match(analysisContent.at(-1).text, /主体与托架分离/);
const beforeMissingAnalysis = payloads.length;
await assert.rejects(server.analyzePaintingCore({ file: front, productType: 'ornament' }, 'test', 'missing-back'), /背面/);
assert.equal(payloads.length, beforeMissingAnalysis);
reply = JSON.stringify({ supportStructure: 'fixed', widthCm: 999, heightCm: 999 });
const customAnalysis = await server.analyzePaintingCore({ image: `data:image/png;base64,${imageData}`, productType: 'ornament', ornamentBackFile: back, ornamentSideFile: sideView, widthCm: 25, heightCm: 30 }, 'test', 'custom-size');
assert.equal(customAnalysis.profile.widthCm, 25); assert.equal(customAnalysis.profile.heightCm, 30);
assert.deepEqual(payloads.at(-1).payload.input[0].content.filter(item => item.type === 'input_image').map(item => item.image_url), [frontUrl, backUrl, sideUrl]);
reply = JSON.stringify({ supportStructure: 'separate' });
await assert.rejects(server.analyzePaintingCore({ image: `data:image/png;base64,${imageData}`, productType: 'ornament', ornamentBackFile: back }, 'test', 'separate'), /分离式/);
const sourceVideo = new File(['mock-video'], 'source.mp4', { type: 'video/mp4' });
for (const [provider, handler] of [['doubao', server.handleDoubaoMultimodal], ['qwen', server.handleQwenCreativeMultimodal]]) {
 for (const hasBack of [false, true]) {
  const form = new FormData();
  form.append('question', '【产品元素替换：ornament】按新款照片替换原视频摆台。');
  form.append('files', sourceVideo);
  form.append('ornamentFrontFile', front);
  if (hasBack) form.append('ornamentBackFile', back);
  form.append('ornamentSideFile', sideView);
  const response = res();
  const before = payloads.length;
  await handler(await formRequest(form, `/api/${provider}/multimodal`), response);
  if (!hasBack) {
   assert.equal(response.status, 400, response.body);
   assert.equal(payloads.length, before);
   continue;
  }
  assert.equal(response.status, 200, response.body);
  const sent = payloads.at(-1).payload;
  const media = provider === 'doubao' ? sent.input[0].content : sent.messages[0].content;
  const mediaUrls = provider === 'doubao'
   ? media.filter(item => item.type === 'input_image' || item.type === 'input_video').map(item => item.image_url || item.video_url)
   : media.filter(item => item.type === 'image_url' || item.type === 'video_url').map(item => item.image_url?.url || item.video_url?.url);
  assert.deepEqual(mediaUrls, [await dataUrl(sourceVideo), frontUrl, backUrl, sideUrl]);
 }
}
for (let batch = 0; batch < 5; batch++) {
 reply = JSON.stringify(ORNAMENT_FRAMEWORKS.slice(batch * 10, batch * 10 + 10).map(f => ({ title: f.title, summary: f.action })));
 const ideasRequest = buildOrnamentIdeasRequest(profile, plan, batch, 0, {});
 assert.doesNotMatch(ideasRequest, /框架方向：|固定动作框架：/);
 assert.doesNotMatch(ideasRequest, /铝合金|木背板|木质背板|金色边框|公共背面/);
 const result = await server.generatePaintingIdeasCore({ productType: 'ornament', profile, plan, batch }, 'test', 'ideas');
 assert.equal(result.totalBatches, 5); assert.equal(result.ideas.length, batch === 4 ? 4 : 10);
 assert.deepEqual(result.ideas.map(i => i.directionNumber), Array.from({ length: batch === 4 ? 4 : 10 }, (_, i) => batch * 10 + i + 1));
 assert.ok(result.ideas.every(i => i.productType === 'ornament'));
}
assert.equal(inspectOrnamentPromptIssues('视频画布比例9:16，摄影机固定在三脚架，摆台稳定站立。').length, 0);
assert.equal(inspectOrnamentPromptIssues('正面没有真实浮雕，无立体佛像。').length, 0);
assert.ok(inspectOrnamentPromptIssues('摆台正面使用画布。').length);
assert.ok(inspectOrnamentPromptIssues('摆台使用三脚架。').length);
const actualDirection12 = '初始状态：摆台按固定结构稳定立于暖棕实木书桌一侧台面，金色四角斜接铝合金边框、木质背板、固定细金属后撑杆结构完整，正面为平面吉祥图案，无任何立体浮雕、独立佛像或可动金币元素，支撑结构接触台面呈轻微后倾的稳定状态；书桌另一侧铺素白宣纸、搁狼毫毛笔，搭配竹绿小文房水盂，整体为雅致书房场景。动作：身着月白棉麻盘扣上衣的人物在书桌另一侧完成书写后，将毛笔轻搁于笔山，抬眼望向摆台静静欣赏；过程中人物不触碰摆台，纸张、毛笔始终不越过摆台前方区域，禁止摆台混入实木/塑料/印刷假边框、金属/';
assert.deepEqual(inspectOrnamentPromptIssues(actualDirection12, 12), []);
for (const scene of ['书桌另一侧铺素白宣纸', '人物在宣纸上写字', '宣纸放在摆台旁边', '旁侧放一张画布', '身穿绢布上衣']) assert.deepEqual(inspectOrnamentPromptIssues(scene, 12), [], scene);
for (const material of ['正面采用宣纸', '摆台由画布制成', '绢布制成的摆台', '产品正面覆盖一层PVC柔性薄膜']) assert.ok(inspectOrnamentPromptIssues(material).length, material);
const beforePreparation = payloads.length;
for (const variationRound of [0, 1, 2]) {
 const all = [];
 for (let batch = 0; batch < 5; batch++) {
  reply = JSON.stringify(ORNAMENT_FRAMEWORKS.slice(batch * 10, batch * 10 + 10).map(f => ({ title: f.title, summary: f.action + ' 环境为雾蓝墙面、布艺椅和几何灯，人物穿现代针织上衣。' })));
  const result = await server.generatePaintingIdeasCore({ productType: 'ornament', profile, plan: { ...plan, scene: '书桌另一侧铺素白宣纸', character: '穿绢布衣服的人物' }, batch, variationRound }, 'test', 'two-stage-preparation');
  assert.ok(result.ideas.every(idea => idea.summary.includes('雾蓝墙面') && idea.stylePreset === plan.stylePreset));
  assert.match(JSON.stringify(payloads.at(-1).payload), /红布揭幕仅用于第25、29、32号/);
  assert.doesNotMatch(JSON.stringify(payloads.at(-1).payload), /本条红布揭幕仍使用/);
  assert.equal(result.ideas.length, batch === 4 ? 4 : 10);
  all.push(...result.ideas);
  for (const idea of result.ideas) assert.equal(inspectOrnamentPromptIssues(idea.summary, idea.directionNumber).length, 0);
 }
 assert.deepEqual(all.map(idea => idea.directionNumber), Array.from({ length: 44 }, (_, index) => index + 1));
}
assert.equal(payloads.length, beforePreparation + 15, '五批方案每轮调用豆包展开，三轮共15次，缓存及断点续做仍由原有前端负责');
const safeVideoRequest = buildOrnamentVideoRequest(profile, { directionNumber: 22, summary: '摆台使用树脂，取下主体。' }, { ...plan, scene: '书桌另一侧铺素白宣纸' }, {});
assert.match(safeVideoRequest, /已按风格展开的创意方案/);
assert.match(safeVideoRequest, /旧摘要包含与人数或产品动作冲突的内容/);
assert.match(safeVideoRequest, /产品结构、真实厘米尺寸和参考图优先/);
assert.match(safeVideoRequest, /书桌另一侧铺素白宣纸/);
assert.ok(safeVideoRequest.includes(ORNAMENT_FRAMEWORKS[21].action));
const forbidden = /【挂画生成尺寸补偿锁定】|【挂画真实尺寸强制锁定】|【卷轴打开方式固定要求】|【千问 Wan3.0 专用·(?:静态挂画|安装|展开)/;
for (const f of ORNAMENT_FRAMEWORKS) {
 reply = `创意内容：${f.action}\n总时长：6秒`;
 const result = await server.generatePaintingIdeaPromptCore('prompt', 'test', profile, { ...f, productType: 'ornament' }, plan);
 assert.ok(result.prompt.startsWith(ORNAMENT_MARKER)); assert.equal(result.duration, 6);
 assert.doesNotMatch(result.prompt, /铝合金|木背板|木质背板|金色边框|公共背面/);
 assert.match(result.prompt, /主体与本款支撑保持固定连接/); assert.doesNotMatch(result.prompt, forbidden);
 assert.equal(ornamentProfileFromPrompt(result.prompt).productType, 'ornament');
 assert.equal(ensureOrnamentPrompt(result.prompt, profile, f.directionNumber), result.prompt);
 assert.equal(inspectOrnamentPromptIssues(result.prompt).length, 0);
 const specs = server.getPaintingBatchReferenceSpecs({ directionNumber: f.directionNumber }, { profile, imagePath, options: { ...batchOptions, woodReferences: { upper: { imagePath } } } });
 assert.deepEqual(specs.map(spec => spec.baseName), ['ornament-main', 'ornament-back']);
 const specsWithSide = server.getPaintingBatchReferenceSpecs({ directionNumber: f.directionNumber }, { profile, imagePath, options: { ...batchOptions, ornamentReferences: { ...batchOptions.ornamentReferences, side: { imagePath } } } });
 assert.deepEqual(specsWithSide.map(spec => spec.baseName), ['ornament-main', 'ornament-back', 'ornament-side']);
}
reply = '创意内容：开场摆台完整可见，镜头推近。\n总时长：6秒';
assert.equal((await server.generatePaintingIdeaPromptCore('bad-reveal', 'test', profile, { ...reveal, productType: 'ornament' }, plan)).duration, 6);
reply = '创意内容：取下主体再安装支架。\n总时长：6秒';
assert.equal((await server.generatePaintingIdeaPromptCore('bad', 'test', profile, { directionNumber: 1, productType: 'ornament' }, plan)).duration, 6);
for (const text of ['正文：无真实立体雕塑结构。', '正文：取下支架。总时长：99秒', '正文：展示摆台。总时长：0秒']) {
 reply = text; const count = payloads.length;
 const generated = await server.generatePaintingIdeaPromptCore('unfiltered', 'test', profile, { directionNumber: 1, productType: 'ornament' }, { ...plan, durationMin: 5, durationMax: 8 });
 assert.ok(generated.duration >= 5 && generated.duration <= 8);
 assert.equal(payloads.length, count + 1, '不再因正文质量或时长触发模型重写');
}
await assert.rejects(server.generatePaintingIdeasCore({ productType: 'hanging', profile, plan }, 'test', 'wrong'), /不能进入|产品类型参数冲突/);
await assert.rejects(server.generatePaintingIdeaPromptCore('bad-type', 'test', profile, { directionNumber: 1, productType: 'sticker' }, plan), /其他产品|产品类型参数冲突/);
for (const [handler, body] of [[server.handlePaintingAnalyze, { productType: 'ornament', image: 'x' }], [server.handlePaintingIdeas, { productType: 'ornament', profile }], [server.handlePaintingIdeaPrompt, { productType: 'ornament', profile, idea: { directionNumber: 1 } }]]) {
 const response = res(); await handler(req(body), response, 'hanging'); assert.equal(response.status, 400);
}
const prompt = ensureOrnamentPrompt('创意内容：人物从入户门走近，腰侧双手托扶摆台轻放到玄关柜，立稳后撤手，镜头固定展示。\n总时长：6秒', customProfile, 1);
for (const model of ['doubao-seedance-2-0-mini-260615', 'wan3.0-video', 'MiniMax-H3']) {
 const response = res(); await server.handleSeedanceCreateTask(await ornamentReq({ model, prompt, productType: 'ornament', directionNumber: 1, duration: 6, imageHash: 'manual-ornament-test', resolution: model === 'MiniMax-H3' ? '768p' : '480p', ratio: '9:16', generateAudio: true }), response);
 assert.equal(response.status, 200, response.body);
 assert.match(JSON.stringify(payloads.at(-1).payload), /外框宽25厘米、高30厘米/);
 assert.match(JSON.stringify(payloads.at(-1).payload), /仅一位人物从腰侧托扶同一件完整摆台/);
 if (model === 'wan3.0-video') assert.equal(payloads.at(-1).payload.parameters.audio, true);
 if (model.startsWith('doubao')) assert.equal(payloads.at(-1).payload.generate_audio, true); assert.doesNotMatch(JSON.stringify(payloads.at(-1)), forbidden);
 assert.deepEqual(sentVideoImages(), [frontUrl, backUrl]);
 await server.submitSeedanceTaskForBatchTask({ directionNumber: 30, prompt: ensureOrnamentPrompt('正面摆台原位不动，摄影机缓推。\n总时长：6秒', customProfile, 30), duration: 6 }, { model, profile: customProfile, imagePath, options: batchOptions, resolution: model === 'MiniMax-H3' ? '768p' : '480p', ratio: '9:16', generateAudio: true });
 assert.doesNotMatch(JSON.stringify(payloads.at(-1)), forbidden);
 const sent = payloads.at(-1).payload;
 assert.match(JSON.stringify(sent), /【跨镜头人数锁定】/, `批量方向30须把跨镜头人数约束提交给${model}`);
 assert.match(JSON.stringify(sent), /外框宽25厘米、高30厘米/);
 assert.match(JSON.stringify(sent), /每一镜均为0名真实人物/);
 if (model === 'wan3.0-video') assert.equal(sent.parameters.audio, true);
 if (model.startsWith('doubao')) assert.equal(sent.generate_audio, true);
 assert.deepEqual(sentVideoImages(), [frontUrl, backUrl]);
}
for (const direction of [3, 4]) {
 const response = res();
 await server.handleSeedanceCreateTask(await ornamentReq({ model: 'wan3.0-video', prompt: ensureOrnamentPrompt('摆台原位站稳，后景依照框架。', profile, direction), productType: 'ornament', directionNumber: direction, duration: 6, resolution: '480p', ratio: '9:16' }, { front, back, side: sideView }), response);
 assert.equal(response.status, 200, response.body);
 assert.deepEqual(sentVideoImages(), [frontUrl, backUrl, sideUrl], `方向${direction}始终提供正背实拍与选传侧面图`);
 assert.doesNotMatch(JSON.stringify(payloads.at(-1).payload), /镜头始终位于摆台正面半空间|本次视频只发送正面照片/);
}
for (const direction of [2, 36, 39, 41]) {
 const response = res();
 await server.handleSeedanceCreateTask(await ornamentReq({ model: 'wan3.0-video', prompt: ensureOrnamentPrompt('依照本方向展示同一件摆台。', profile, direction), productType: 'ornament', directionNumber: direction, duration: 6, resolution: '480p', ratio: '9:16' }, { front, back, side: sideView }), response);
 assert.equal(response.status, 200, response.body);
 assert.deepEqual(sentVideoImages(), [frontUrl, backUrl, sideUrl], `方向${direction}保留正背与侧面实拍`);
}
for (const f of ORNAMENT_FRAMEWORKS) {
 const response = res();
 await server.handleSeedanceCreateTask(await ornamentReq({ model: 'wan3.0-video', prompt: ensureOrnamentPrompt('摆台与台面保持连续。', profile, f.directionNumber), productType: 'ornament', directionNumber: f.directionNumber, duration: 6, resolution: '480p', ratio: '9:16' }, { front, back, side: sideView }), response);
 assert.equal(response.status, 200, `手动方向${f.directionNumber}: ${response.body}`);
 assert.deepEqual(sentVideoImages(), [frontUrl, backUrl, sideUrl], `手动方向${f.directionNumber}提供正背及选传侧面图`);
 if (ORNAMENT_PLACEMENT_DIRECTIONS.has(f.directionNumber) || ORNAMENT_PLACEMENT_PUSH_DIRECTIONS.has(f.directionNumber) || ORNAMENT_CARRY_REVEAL_DIRECTIONS.has(f.directionNumber)) assert.match(JSON.stringify(payloads.at(-1).payload), /手持阶段下边框由人物在腰侧托扶，落稳后/);
 if (ORNAMENT_HANDOFF_DIRECTIONS.has(f.directionNumber) || ORNAMENT_HANDOFF_REVEAL_DIRECTIONS.has(f.directionNumber)) assert.match(JSON.stringify(payloads.at(-1).payload), /全程在腰侧由人物托扶交接，下边框不接触台面/);
}
for (const f of ORNAMENT_FRAMEWORKS) {
 const body = `${f.action}\n总时长：6秒`;
 await server.submitSeedanceTaskForBatchTask({ directionNumber: f.directionNumber, prompt: ensureOrnamentPrompt(body, profile, f.directionNumber), duration: 6 }, { model: 'wan3.0-video', profile, imagePath, options: batchOptions, resolution: '480p', ratio: '9:16' });
 assert.deepEqual(sentVideoImages(), [frontUrl, backUrl], `批量方向${f.directionNumber}提供正背实拍`);
 const submitted = JSON.stringify(payloads.at(-1).payload);
 assert.match(submitted, /图2是同一款的背面/);
 if (ORNAMENT_PLACEMENT_DIRECTIONS.has(f.directionNumber) || ORNAMENT_PLACEMENT_PUSH_DIRECTIONS.has(f.directionNumber) || ORNAMENT_CARRY_REVEAL_DIRECTIONS.has(f.directionNumber)) assert.match(submitted, /手持阶段下边框由人物在腰侧托扶，落稳后/);
 if (ORNAMENT_HANDOFF_DIRECTIONS.has(f.directionNumber) || ORNAMENT_HANDOFF_REVEAL_DIRECTIONS.has(f.directionNumber)) assert.match(submitted, /全程在腰侧由人物托扶交接，下边框不接触台面/);
 assert.doesNotMatch(submitted, /镜头始终位于摆台正面半空间|本次视频只发送正面照片/);
 assert.doesNotMatch(submitted, /第二块|第二件|黑色背板|背靠背/, `方向${f.directionNumber}提交内容不应描述错误画面`);
}
const rejectedCount = payloads.length;
const rejected = res();
await server.handleSeedanceCreateTask(await ornamentReq({ model: 'wan3.0-video', prompt: ensureOrnamentPrompt('0-2秒一位女人把摆台拿起放到桌上。\n总时长：6秒', customProfile, 3), productType: 'ornament', directionNumber: 3, duration: 6, resolution: '480p', ratio: '9:16' }), rejected);
assert.equal(rejected.status, 400, '手动无人方向错误动作须在付费提交前拦截');
assert.match(rejected.body, /摆台应从首帧原位站稳/);
assert.equal(payloads.length, rejectedCount);
replies.push('一位女人把摆台拿起放到桌上。', '一位女人把摆台拿起放到桌上。');
await assert.rejects(server.submitSeedanceTaskForBatchTask({ directionNumber: 3, prompt: ensureOrnamentPrompt('0-2秒一位女人把摆台拿起放到桌上。', customProfile, 3), duration: 6 }, { model: 'wan3.0-video', profile: customProfile, imagePath, options: batchOptions, resolution: '480p', ratio: '9:16' }), /摆台应从首帧原位站稳/);
assert.equal(payloads.length, rejectedCount + 2, '批量仅尝试两次文本纠正');
assert.ok(payloads.slice(rejectedCount).every(p => p.url.endsWith('/responses')), '纠正失败不发视频请求');
for (const audio of [false, true]) {
 const response = res();
 await server.handleSeedanceCreateTask(req({ model: 'wan3.0-video', prompt: '普通反推：人物展示。背景音乐为古风音乐。', resolution: '480p', duration: 6, generateAudio: audio }), response);
 assert.equal(response.status, 200, response.body); assert.equal(payloads.at(-1).payload.parameters.audio, audio);
 await server.submitSeedanceTaskForBatchTask({ directionNumber: 1, prompt: '摆台无真实立体雕塑结构，背景有陶瓷摆件。', duration: 6 }, { model: 'wan3.0-video', profile, imagePath, options: batchOptions, resolution: '480p', ratio: '9:16', generateAudio: audio });
 assert.equal(payloads.at(-1).payload.parameters.audio, audio);
}
assert.deepEqual(server.dbGetPaintingUsedDirections('manual-ornament-test', 0, 'ornament'), [1]);
assert.deepEqual(server.dbGetPaintingUsedDirections('manual-ornament-test', 0, 'hanging'), []);
assert.equal(server.paintingPromptSimilarity(ensureOrnamentPrompt('竹林雨声', profile, 1), ensureOrnamentPrompt('都市霓虹', profile, 2)), 0);
const before = payloads.length; const response = res();
await server.handleSeedanceCreateTask(await ornamentReq({ model: 'wan3.0-video', productType: 'ornament', prompt: '把主体从支架取下。', directionNumber: 1 }), response);
assert.equal(response.status, 200, response.body); assert.ok(payloads.length > before);
for (const [hasBack, hasSide] of [[false, false], [true, false], [true, true]]) {
 const form = new FormData();
 form.append('file', front);
 for (const [key, value] of Object.entries({ profile, plan, model: 'wan3.0-video', resolution: '480p', ratio: '9:16', requestedCount: 1, onlyUnused: false, ideas: [{ ...ORNAMENT_FRAMEWORKS[35], productType: 'ornament' }], creationRequestId: `ornament-views-${hasBack}-${hasSide}` })) form.append(key, typeof value === 'object' ? JSON.stringify(value) : String(value));
 form.append('upperWoodFile', new File(['ignored wrong-product attachment'], 'wood.txt', { type: 'text/plain' }));
 if (hasBack) form.append('ornamentBackFile', back);
 if (hasSide) form.append('ornamentSideFile', sideView);
 const response = res();
 await server.handleCreatePaintingBatchRun(await formRequest(form, '/api/painting/batch-runs'), response);
 if (!hasBack) {
  assert.equal(response.status, 400, response.body);
  assert.match(response.body, /背面/);
  continue;
 }
 assert.ok([200, 201, 202].includes(response.status), response.body);
 const id = JSON.parse(response.body).batchRunId;
 server.dbUpdatePaintingBatchRun(id, { status: 'paused', controlStatus: 'paused' });
 const run = server.dbGetPaintingBatchRun(id);
 assert.equal(run.options.woodReferences.upper, null);
 assert.equal(Boolean(run.options.ornamentReferences.side), hasSide);
 assert.deepEqual(readFileSync(run.options.ornamentReferences.back.imagePath), Buffer.from(await back.arrayBuffer()));
 const restoredBack = res();
 const backHash = run.options.ornamentReferences.back.imageHash;
 const historyUrl = new URL(`http://localhost/api/painting/history-images/${backHash}/file?batchRunId=${id}&ornamentView=back`);
 await server.handleGetPaintingHistoryImageFile({ method: 'HEAD' }, restoredBack, backHash, historyUrl);
 assert.equal(restoredBack.status, 200, restoredBack.body);
 assert.equal(restoredBack.headers['Content-Type'], back.type);
 assert.equal(restoredBack.headers['Content-Length'], String(back.size));
 await server.submitSeedanceTaskForBatchTask({ directionNumber: 36, prompt, duration: 6 }, run);
 assert.deepEqual(sentVideoImages(), hasSide ? [frontUrl, backUrl, sideUrl] : [frontUrl, backUrl]);
}
{
 const form = new FormData();
 form.append('file', front);
 form.append('ornamentBackFile', back);
 for (const [key, value] of Object.entries({ profile, plan: { ...plan, stylePreset: 'oriental-luxury' }, model: 'wan3.0-video', resolution: '480p', ratio: '9:16', requestedCount: 4, startOrder: 'group5', onlyUnused: false, ideas: ORNAMENT_FRAMEWORKS.slice(40).map(f => ({ ...f, productType: 'ornament' })), creationRequestId: 'ornament-new-frameworks' })) form.append(key, typeof value === 'object' ? JSON.stringify(value) : String(value));
 const response = res();
 await server.handleCreatePaintingBatchRun(await formRequest(form, '/api/painting/batch-runs'), response);
 assert.ok([200, 201, 202].includes(response.status), response.body);
 const batchRunId = JSON.parse(response.body).batchRunId;
 server.dbUpdatePaintingBatchRun(batchRunId, { status: 'paused', controlStatus: 'paused' });
 assert.equal(server.dbGetPaintingBatchRun(batchRunId).totalDirections, 4);
}
{
 const form = new FormData();
 form.append('file', front);
 form.append('ornamentBackFile', back);
 for (const [key, value] of Object.entries({ profile, plan: { ...plan, stylePreset: 'oriental-luxury' }, model: 'wan3.0-video', resolution: '480p', ratio: '9:16', requestedCount: '', startOrder: 'group1', onlyUnused: false, ideas: ORNAMENT_FRAMEWORKS.map(f => ({ ...f, productType: 'ornament' })), creationRequestId: 'ornament-default-44' })) form.append(key, typeof value === 'object' ? JSON.stringify(value) : String(value));
 const response = res();
 await server.handleCreatePaintingBatchRun(await formRequest(form, '/api/painting/batch-runs'), response);
 assert.ok([200, 201, 202].includes(response.status), response.body);
 const batchRunId = JSON.parse(response.body).batchRunId;
 server.dbUpdatePaintingBatchRun(batchRunId, { status: 'paused', controlStatus: 'paused' });
 assert.equal(server.dbGetPaintingBatchRun(batchRunId).totalDirections, 44);
}
for (const model of ['doubao-seedance-2-0-260128', 'wan3.0-video']) {
 for (const submittedPrompt of [ensureOrnamentPrompt('背面展示。', profile, 36), '【产品元素替换：ornament】保留原片转向动作，展示新款白色背板。']) {
  const response = res();
  await server.handleSeedanceCreateTask(await ornamentReq({ model, prompt: submittedPrompt, resolution: '480p', duration: 6 }, { side: sideView, back, front }), response);
  assert.equal(response.status, 200, response.body);
  assert.deepEqual(sentVideoImages(), [frontUrl, backUrl, sideUrl]);
 }
}
const beforeMissingVideo = payloads.length;
for (const submittedPrompt of [prompt, '【产品元素替换：ornament】本款摆台在桌上。']) {
 const response = res();
 await server.handleSeedanceCreateTask(await ornamentReq({ model: 'wan3.0-video', prompt: submittedPrompt, resolution: '480p' }, { front }), response);
 assert.equal(response.status, 400, response.body);
 assert.match(response.body, /背面/);
}
await assert.rejects(server.submitSeedanceTaskForBatchTask({ directionNumber: 36, prompt, duration: 6 }, { model: 'wan3.0-video', profile, imagePath }), /背面/);
const legacyProfile = { ...profile, structureVersion: 'aluminum-wood-rear-rod-v1' };
await assert.rejects(server.submitSeedanceTaskForBatchTask({ directionNumber: 36, prompt, duration: 6 }, { model: 'wan3.0-video', profile: legacyProfile, imagePath, options: batchOptions }), /重新分析/);
assert.equal(payloads.length, beforeMissingVideo);
const productTypes = ['hanging', 'sticker', 'ornament'];
const markers = { hanging: '【挂画真实尺寸强制锁定】', sticker: '【PVC背胶贴画物理锁定】', ornament: '【固定一体摆件物理锁定】' };
for (const chosen of productTypes) {
 for (const other of productTypes.filter(type => type !== chosen)) {
  const before = payloads.length;
  await assert.rejects(server.generatePaintingIdeasCore({ productType: chosen, profile: { productType: other }, plan: {} }, 'test', 'isolation'), /产品类型参数冲突/);
  await assert.rejects(server.generatePaintingIdeaPromptCore('isolation', 'test', { productType: chosen }, { productType: other }, { productType: chosen }), /产品类型参数冲突/);
  const response = res();
  await server.handleSeedanceCreateTask(req({ model: 'wan3.0-video', productType: chosen, prompt: `${markers[other]}创意内容：静态展示。`, duration: 6, resolution: '480p' }), response);
  assert.equal(response.status, 400, response.body);
  assert.equal(payloads.length, before, 'cross-product conflict must not reach upstream');
  for (const handler of [server.handlePaintingIdeas, server.handlePaintingIdeaPrompt]) {
   const response = res();
   await handler(req({ productType: chosen, profile: { productType: other }, plan: {}, idea: { productType: chosen } }), response, chosen);
   assert.equal(response.status, 400, response.body);
  }
  assert.equal(payloads.length, before, 'API conflict must be rejected before creating a generation task');
 }
 const folder = { id: 100 + productTypes.indexOf(chosen), folderName: `隔离-${chosen}` };
 server.dbUpsertPaintingFolderBinding({ paintingName: '同名产品', imageHash: 'same-product-image', folderId: folder.id, folderName: folder.folderName, productType: chosen });
}
for (const chosen of productTypes) {
 const binding = server.dbGetPaintingFolderBinding('same-product-image', '同名产品', chosen);
 assert.equal(binding.folderName, `隔离-${chosen}`);
 assert.equal(binding.paintingName, '同名产品');
 assert.equal(binding.imageHash, 'same-product-image');
 assert.equal(server.dbGetPaintingFolderBinding('new-image', '同名产品', chosen).folderName, `隔离-${chosen}`);
 assert.equal(server.dbGetPaintingFolderBinding('new-image', '未绑定名称', chosen), null);
 server.dbMarkPaintingDirectionUsed('same-product-image', 0, productTypes.indexOf(chosen) + 1, chosen);
}
for (const chosen of productTypes) assert.deepEqual(server.dbGetPaintingUsedDirections('same-product-image', 0, chosen), [productTypes.indexOf(chosen) + 1]);
const mixedResponse = res(); const beforeMixed = payloads.length;
await server.handleSeedanceCreateTask(req({ model: 'wan3.0-video', prompt: `${markers.ornament}\n${markers.sticker}`, resolution: '480p' }), mixedResponse);
assert.equal(mixedResponse.status, 400); assert.equal(payloads.length, beforeMixed);
for (const type of ['hanging', 'sticker', 'ornament']) {
 for (const model of ['doubao-seedance-2-0-260128', 'MiniMax-H3', 'wan3.0-video']) {
  const response = res();
  await server.handleSeedanceCreateTask(await (type === 'ornament' ? ornamentReq : body => ornamentReq(body, {}))({ model, resolution: model === 'MiniMax-H3' ? '768p' : '480p', duration: 6, prompt: `【产品元素替换：${type}】\n【替换动作兼容性：兼容】\n原视频机位固定，替换同类产品正面图案，原动作不改变。` }), response);
  assert.equal(response.status, 200, response.body);
  const sent = JSON.stringify(payloads.at(-1).payload);
  assert.doesNotMatch(sent, forbidden);
  if (type === 'ornament') { assert.match(sent, /图2是同一款的背面/); assert.deepEqual(sentVideoImages(), [frontUrl, backUrl]); assert.doesNotMatch(sent, /双手整体落台/); }
  if (type === 'sticker') { assert.match(sent, /PVC/); assert.doesNotMatch(sent, /尺寸：宽180/); }
 }
}
// 用户实际失败句：旧木框属于被替换的原片目标，不属于新铝合金摆台。
const sourceToAluminum = '将原视频中的木质边框笑纳百财大肚佛摆台替换为金色矩形铝合金边框、四角斜接、木质背板、背部下边中央连接单根细金属后撑杆的固定一体摆台';
assert.deepEqual(validateReplacementPrompt(sourceToAluminum, 'ornament'), []);
const actualReplacement = res();
await server.handleSeedanceCreateTask(await ornamentReq({ model: 'wan3.0-video', resolution: '480p', duration: 7, prompt: `【产品元素替换：ornament】\n复刻目标与允许变化：${sourceToAluminum}；人物整体搬放，红布完全盖住摆台，手抓红布上角向上揭开，展示正面平面图案。` }), actualReplacement);
assert.equal(actualReplacement.status, 200, actualReplacement.body);
for (const descriptivePrompt of [
 sourceToAluminum.replace('金色矩形铝合金边框', '木质边框'),
 '将原视频中的木质边框摆台替换为铝合金边框摆台，替换后的摆台采用塑料边框。',
 '将原视频中的铝合金边框摆台替换为木质边框摆台。',
 `${sourceToAluminum}，取下主体再安装支架。`,
 '原视频里的木质边框摆台保持不变。',
]) assert.deepEqual(validateReplacementPrompt(descriptivePrompt, 'ornament'), [], '正文关键词不再阻止元素替换提交');
assert.deepEqual(validateReplacementPrompt('将原视频中的木质边框摆台替换为贴画，贴画配有实木边框。', 'sticker'), []);
assert.deepEqual(validateReplacementPrompt('将原视频中的带挂绳挂画替换为铝合金边框固定一体摆台。', 'ornament'), []);

// 模型漏写标记或改变括号、加粗格式时，前后端采用同一口径。
for (const type of ['hanging', 'sticker', 'ornament']) {
 for (const status of ['', '**替换动作兼容性: 兼容**\n']) {
  const response = res();
  await server.handleSeedanceCreateTask(await (type === 'ornament' ? ornamentReq : body => ornamentReq(body, {}))({ model: 'wan3.0-video', resolution: '480p', duration: 6, prompt: `【产品元素替换：${type}】\n${status}原视频固定机位，人物整体搬放同类产品，只替换正面图案，原动作不改变。` }), response);
  assert.equal(response.status, 200, response.body);
 }
}
// 复刻场景中其他物件会命中宽泛词表，提交不可因此被挡；结构锁与参考图仍保留。
for (const [type, body] of [
 ['ornament', '固定一体摆台在桌上，背景博古架上摆放陶瓷摆件和树脂摆件，旁边有带独立底座的台灯。'],
 ['ornament', '摆台正面绘制立体佛像的平面图案，手揭开红布，边框呈金色。'],
 ['ornament', '摆台正面图案为红底笑纳百福钱袋子大肚弥勒平面图案，所有立体光影均为平面印刷效果，无真实立体雕塑结构，摆台主体与后撑杆固定为一体，不可拆装、不可折叠，非挂画墙贴款式，正面覆层为中性平面，不指定玻璃、树脂或亚克力材质；7-8秒人物将摆台平稳放在身前桌面上，摆台以自带的后撑杆支撑保持轻微后倾状态。'],
 ['ornament', '原片木质边框摆台换款，金属背板和树脂覆层只属于背景展示架。'],
 ['sticker', '背景墙上有实木边框贴画样片，前景展示替换后的PVC平面产品。'],
]) {
 const response = res();
 await server.handleSeedanceCreateTask(await (type === 'ornament' ? ornamentReq : body => ornamentReq(body, {}))({ model: 'wan3.0-video', resolution: '480p', duration: 7, prompt: `【产品元素替换：${type}】\n${body}` }), response);
 assert.equal(response.status, 200, response.body);
 const sent = JSON.stringify(payloads.at(-1).payload);
 if (type === 'ornament') { assert.match(sent, /图2是同一款的背面/); assert.deepEqual(sentVideoImages(), [frontUrl, backUrl]); }
 if (type === 'sticker') assert.match(sent, /PVC柔性平面印刷膜/);
}

for (const prompt of ['【产品元素替换：ornament】【替换动作兼容性：不兼容】卷轴展开', '【产品元素替换：ornament】【替换动作兼容性：未确认】目标不可见', '【产品元素替换：ornament】\n**替换动作兼容性: 不兼容** 卷轴展开', '【产品元素替换：ornament】\n原视频动作与目标产品不兼容，不能完成替换。', '【产品元素替换：hanging】【产品元素替换：ornament】【替换动作兼容性：兼容】', '【产品元素替换：ornament】【固定一体摆件物理锁定】框架方向：29']) {
 const before = payloads.length; const response = res();
 await server.handleSeedanceCreateTask(req({ model: 'wan3.0-video', resolution: '480p', prompt }), response);
 assert.equal(response.status, 400, response.body); assert.equal(payloads.length, before);
}
console.log('PASS: 44 fixed frameworks, analysis, separate-stand rejection, five batches, all prompts, type isolation, manual/batch submission across six models, three-product routing/usage/folder isolation, paid-request blocking.');

for (const size of [{ widthCm: 20, heightCm: 20 }, { widthCm: 25, heightCm: 30 }]) {
 const response = res();
 await server.handleSeedanceCreateTask(await ornamentReq({ model: 'wan3.0-video', resolution: '480p', duration: 6, prompt: `【产品元素替换：ornament】\n${ornamentSizeRule(size)}\n原视频人物整体搬放，动作不变。` }), response);
 assert.equal(response.status, 200, response.body);
 assert.match(JSON.stringify(payloads.at(-1).payload), new RegExp(`外框宽${size.widthCm}厘米、高${size.heightCm}厘米`));
 if (size.widthCm !== 20) assert.doesNotMatch(JSON.stringify(payloads.at(-1).payload), /外框宽20厘米/);
}
console.log('摆台默认及自定义尺寸：分析、44框架、手动、批量、替换实际提交通过。');

// 风格必须经过实际生成入口进入请求及付费模型载荷，即使AI正文漏写风格。
const styleCases = [
 ['new-chinese', '新中式雅致', '改良中式'],
 ['oriental-luxury', '东方轻奢雅居', '深胡桃木柜体与细木格栅'],
 ['modern-minimal', '现代简约', '现代针织'],
 ['modern-luxury', '现代轻奢', '石材、金属、皮质'],
 ['cream-warm', '奶油温馨', '奶油色墙面'],
 ['natural-wood', '原木自然', '浅木家具'],
 ['nordic-fresh', '北欧清新', '浅木、白墙'],
 ['vintage-home', '复古雅居', '复古衬衫'],
 ['gallery-display', '高端展陈', '艺术展厅'],
 ['everyday-life', '烟火生活', '真实普通住宅'],
];
for (const [stylePreset, label, feature] of styleCases) {
 const sceneDetail = `${label}方案：客厅有弧形椅、边柜与落地灯，人物穿本轮款式外套；方向一的自然搬放动作。`;
 reply = JSON.stringify(ORNAMENT_FRAMEWORKS.slice(0, 10).map(f => ({ title: label + f.title, summary: sceneDetail + f.action })));
 const prepared = await server.generatePaintingIdeasCore({ productType: 'ornament', profile, plan: { ...plan, stylePreset }, batch: 0, variationRound: 1, avoidIdeas: ['旧版灰色沙发与白衣组合'] }, 'test', 'prepared-' + stylePreset);
 const firstRequest = JSON.stringify(payloads.at(-1).payload);
 assert.ok(firstRequest.includes(label));
 if (!/改良中式|现代针织|复古衬衫/.test(feature)) assert.ok(firstRequest.includes(feature));
 assert.ok(firstRequest.includes('旧版灰色沙发与白衣组合'));
 assert.match(firstRequest, /至少2—3件/); assert.match(firstRequest, /第2轮/);
 assert.ok(prepared.ideas[0].summary.includes(sceneDetail));
 reply = '创意内容：摆台在柜上原位站稳，镜头固定记录。\n总时长：6秒';
 await server.generatePaintingIdeaPromptCore('expanded-' + stylePreset, 'test', profile, prepared.ideas[0], { ...plan, stylePreset });
 const secondRequest = JSON.stringify(payloads.at(-1).payload);
 assert.ok(secondRequest.includes(sceneDetail), '完整提示词必须使用第一阶段已经展开的具体方案');
 assert.ok(secondRequest.includes(feature));

 const generated = await server.generatePaintingIdeaPromptCore('style-' + stylePreset, 'test', profile, { directionNumber: 13, productType: 'ornament', stylePreset: 'new-chinese' }, { ...plan, stylePreset, scene: '客厅边柜', character: '中年女性' });
 const request = JSON.stringify(payloads.at(-1).payload);
 const environmentFeature = !/改良中式|现代针织|复古衬衫/.test(feature);
 assert.ok(request.includes(label)); if (environmentFeature) assert.ok(request.includes(feature));
 assert.match(request, /框架方向：13/); assert.doesNotMatch(request, /服装建议主色|用户本次人物偏好/);
 assert.ok(generated.prompt.includes(label)); if (environmentFeature) assert.ok(generated.prompt.includes(feature));
 assert.match(generated.prompt, /客厅边柜/); assert.doesNotMatch(generated.prompt, /中年女性|本条服装建议主色/);
 assert.match(generated.prompt, /【本方向摆台动作】首帧摆台已稳立/);
 assert.equal(ensureOrnamentPrompt(generated.prompt, profile, 13), generated.prompt, '重新提交重建物理规则不能丢失风格');
 for (const direction of [1, 15, 22, 29, 35]) {
   const restyled = ensureOrnamentPrompt(generated.prompt, profile, direction);
   assert.ok(restyled.includes(label));
   assert.equal((restyled.match(/【摆台场景与服饰风格】/g) || []).length, 1);
 }
 const response = res();
 await server.handleSeedanceCreateTask(await ornamentReq({ model: 'wan3.0-video', prompt: generated.prompt, duration: 6, resolution: '480p' }), response);
 assert.equal(response.status, 200, response.body);
 if (environmentFeature) assert.ok(JSON.stringify(payloads.at(-1).payload).includes(feature));
 await server.submitSeedanceTaskForBatchTask({ directionNumber: 13, prompt: generated.prompt, duration: 6 }, { model: 'wan3.0-video', profile, imagePath, options: batchOptions, resolution: '480p', ratio: '9:16', generateAudio: false });
 if (environmentFeature) assert.ok(JSON.stringify(payloads.at(-1).payload).includes(feature));
}
console.log('PASS: 10 styles carry concrete scenery and wardrobe through prompt generation, manual and batch video payloads; natural side/table display replaces chest-held poses.');

for (const [baseStyle, feature] of [['modern-minimal', '简洁布艺家具'], ['oriental-luxury', '深胡桃木柜体与细木格栅']]) {
 const festivePlan = { ...plan, stylePreset: 'new-year', newYearBaseStyle: baseStyle };
 reply = JSON.stringify(ORNAMENT_FRAMEWORKS.slice(0, 10).map(f => ({ title: f.title, summary: `边柜旁有${feature}，角落摆一枝红果；${f.action}` })));
 const prepared = await server.generatePaintingIdeasCore({ productType: 'ornament', profile, plan: festivePlan, batch: 0 }, 'test', `new-year-${baseStyle}`);
 assert.equal(prepared.ideas.length, 10);
 const ideasRequest = JSON.stringify(payloads.at(-1).payload);
 assert.ok(ideasRequest.includes(feature));
 assert.ok(ideasRequest.includes('春节'));
 reply = '创意内容：镜头缓慢经过边柜，摆件固定不动。\n总时长：6秒';
 const generated = await server.generatePaintingIdeaPromptCore(`new-year-${baseStyle}`, 'test', profile, prepared.ideas[0], festivePlan);
 const promptRequest = JSON.stringify(payloads.at(-1).payload);
 assert.ok(promptRequest.includes(feature));
 assert.ok(promptRequest.includes('春节'));
 assert.ok(generated.prompt.includes(feature));
 assert.ok(generated.prompt.includes('春节'));
}
reply = '创意内容：现代轻奢客厅展示摆件。\n总时长：6秒';
const regularStyle = await server.generatePaintingIdeaPromptCore('regular-luxury', 'test', profile, { directionNumber: 13, productType: 'ornament' }, { ...plan, stylePreset: 'modern-luxury', newYearBaseStyle: 'oriental-luxury' });
assert.ok(regularStyle.prompt.includes('石材、金属、皮质'));
assert.doesNotMatch(regularStyle.prompt, /春节|红果枝|新年主题/);
console.log('PASS: New Year decor combines with chosen renovation style; regular style remains non-festive.');

console.log('PASS: real-world scale anchors replace oversized human-shot occupancy; default and custom dimensions survive manual/batch payloads.');
const expandedIdeas = JSON.stringify(ORNAMENT_FRAMEWORKS.slice(0, 10).map(f => ({ title: f.title, summary: '奶油墙面、圆润布艺椅、暖光灯；' + f.action })));
reply = expandedIdeas;
replies.push('这不是JSON', expandedIdeas);
const jsonRecovered = await server.generatePaintingIdeasCore({ productType: 'ornament', profile, plan, batch: 0 }, 'test', 'json-recovery');
assert.equal(jsonRecovered.ideas.length, 10);
replies.push('[{"title":"一条","summary":"柜旁自然展示"}]', expandedIdeas);
assert.equal((await server.generatePaintingIdeasCore({ productType: 'ornament', profile, plan, batch: 0 }, 'test', 'count-recovery')).ideas.length, 10);
reply = '[]';
await assert.rejects(server.generatePaintingIdeasCore({ productType: 'ornament', profile, plan, batch: 0 }, 'test', 'missing-ideas'), /完整生成10条/);
replies.push('0-6秒：一位女人把摆台拿起放到书桌上。\n总时长：6秒', '0-6秒：无人书房固定中景展示原位摆台。\n总时长：6秒');
const motionRecovered = await server.generatePaintingIdeaPromptCore('motion-auto-retry', 'test', profile, { directionNumber: 3, productType: 'ornament' }, plan);
assert.deepEqual(inspectOrnamentMotionIssues(motionRecovered.prompt, 3), []);
assert.match(motionRecovered.prompt, /无人书房固定中景展示原位摆台/);

// Framing changes are allowed without exempting real product or furniture movement.
const framing = '摄影机沿桌边缓移，画面由摆台整体转向边框特写。';
assert.deepEqual(inspectOrnamentMotionIssues(ensureOrnamentPrompt(framing, profile, 13), 13), []);
for (const wrong of [
  '摆台整体转向左侧。',
  '人物将摆台转动后移到桌子右侧。',
  '画面由摆台整体转向边框特写并将摆台转动。',
  '画面由摆台整体转向边框特写，摆台自行移动。',
  '画面由摆台整体转向边框特写，桌子自行移动。',
]) assert.ok(inspectOrnamentMotionIssues(ensureOrnamentPrompt(wrong, profile, 13), 13).length, wrong);
assert.ok(inspectOrnamentMotionIssues(ensureOrnamentPrompt(framing.replace('缓移', '横移'), profile, 3), 3).length, '固定机位仍不允许横移');
const invalidBody = '0-6秒：女人将摆台拿起放到书桌上。\n总时长：6秒';
const validBody = '0-6秒：无人书房固定中景展示原位摆台。\n总时长：6秒';
replies.push(invalidBody, invalidBody, validBody);
const beforeSecondCorrection = payloads.length;
const twiceRecovered = await server.generatePaintingIdeaPromptCore('two-corrections', 'test', profile, { directionNumber: 3, productType: 'ornament' }, plan);
assert.equal(payloads.length - beforeSecondCorrection, 3);
assert.deepEqual(inspectOrnamentMotionIssues(twiceRecovered.prompt, 3), []);
assert.match(JSON.stringify(payloads.at(-1).payload), /待纠正正文/);
replies.push(invalidBody, invalidBody, invalidBody);
const beforeExhausted = payloads.length;
await assert.rejects(server.generatePaintingIdeaPromptCore('exhausted-corrections', 'test', profile, { directionNumber: 3, productType: 'ornament' }, plan), e => e.code === 'ORNAMENT_PROMPT_INVALID');
assert.equal(payloads.length - beforeExhausted, 3, '纠正最多两次');
// Cached prompts are corrected before any video request, then persisted through the callback.
replies.push(invalidBody, validBody);
let correctedPrompt;
const beforeCached = payloads.length;
await server.submitSeedanceTaskForBatchTask({ directionNumber: 3, prompt: ensureOrnamentPrompt(invalidBody, profile, 3), duration: 6 }, {
  model: 'wan3.0-video', profile, plan, imagePath, options: { ornamentReferences: { back: { imagePath: backPath } } },
}, () => true, corrected => { correctedPrompt = corrected.prompt; });
assert.deepEqual(inspectOrnamentMotionIssues(correctedPrompt, 3), []);
const cachedCalls = payloads.slice(beforeCached);
assert.equal(cachedCalls.filter(p => p.url.endsWith('/responses')).length, 2);
assert.equal(cachedCalls.filter(p => p.url.includes('video-generation')).length, 1);
assert.deepEqual(sentVideoImages(), [frontUrl, backUrl]);
// A cached prompt that cannot be corrected terminates without the generic submission retry loop.
const failRun = server.dbInsertPaintingBatchRun({ batchRunId: 'ornament-validation-exhausted', model: 'wan3.0-video', profile, plan, imagePath, status: 'running', controlStatus: 'running', options: { ornamentReferences: { back: { imagePath: backPath } } } });
const failTask = server.dbInsertPaintingBatchTask({ batchRunId: failRun.batchRunId, directionNumber: 3, prompt: ensureOrnamentPrompt(invalidBody, profile, 3), duration: 6, status: 'prompt_ready' });
replies.push(invalidBody, invalidBody);
const beforeBatchFailure = payloads.length;
await server.processBatchTask(failTask.id);
const stoppedTask = server.dbGetPaintingBatchTask(failTask.id);
assert.equal(stoppedTask.status, 'failed');
assert.match(stoppedTask.errorMessage, /纠正2次/);
assert.equal(payloads.length - beforeBatchFailure, 2, '仅两次文本纠正，无视频提交或重复纠正');
assert.equal(stoppedTask.retryCount, 0);
console.log('PASS: framing false positive fixed; corrections revalidated and bounded; invalid cached batch prompts stop before paid submission.');

console.log('PASS: two-stage ornament ideation matches hanging workflow; five batches, ten styles, summary inheritance, JSON/count recovery.');
process.exit(0);
