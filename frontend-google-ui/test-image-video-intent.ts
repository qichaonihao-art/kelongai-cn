import assert from 'node:assert/strict';
import { imageIntentRules, intentGroups, toggleImageChoice } from './src/lib/imageVideoIntent';

for (const group of intentGroups) {
  const [first, second] = group.choices;
  assert.deepEqual(toggleImageChoice([first], first), []);
  assert.deepEqual(toggleImageChoice([first], second), group.single ? [second] : [first, second]);
}
assert.deepEqual(toggleImageChoice(['画外音', '一镜到底', '固定镜头'], '人物开口说话'),
  ['一镜到底', '固定镜头', '人物开口说话']);
assert.equal(imageIntentRules('', []), '');
const text = '阿姨说：“家里这个地方，千万不能空着。”';
const manual = imageIntentRules(text, []);
assert.ok(manual.includes(text));
assert.match(manual, /本人出声.*口型.*禁止旁白代说/);
assert.ok(!manual.includes('快捷选项：'));
assert.match(imageIntentRules('', ['画外音']), /快捷选项：画外音/);
const conflict = imageIntentRules(text, ['无人声', '固定镜头']);
assert.ok(conflict.includes('手写要求：' + text));
assert.match(conflict, /手写要求优先于快捷选项.*舍弃低优先级内容/);
assert.match(conflict, /快捷选项：无人声、固定镜头/);
console.log('图生视频选项、手写要求和优先级指令测试通过');
