import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeSubtitleCorrections } from './subtitle-correction-validation.mjs';

test('sanitizeSubtitleCorrections keeps valid edits and drops invalid ones without polluting state', () => {
  const lines = ['锦里聚财好寓意', '成都锦里欢迎你', '一帆风顺年年好', '招财招财进宝'];
  const result = sanitizeSubtitleCorrections(lines, [
    { line: 0, from: '锦里聚财', to: '锦鲤聚财' }, // valid
    { line: 1, from: '锦里', to: '锦鲤' },         // locked -> drop
    { line: 2, from: '一帆', to: '二帆' },         // numeral -> drop
    { line: 3, from: '招财', to: '招才' },         // not unique -> drop
    { line: 0, from: '聚财', to: '聚才' },         // overlaps first edit -> drop
    { line: 0, from: '好寓意', to: '好寓意' },     // same text -> drop
    { line: 0, from: '好寓意', to: '好余意' },     // valid, non-overlapping after dropped edits
  ], new Set([1]));

  assert.deepEqual(result.edits, [
    { line: 0, from: '锦里聚财', to: '锦鲤聚财' },
    { line: 0, from: '好寓意', to: '好余意' },
  ]);
  assert.equal(result.droppedCount, 5);
  assert.deepEqual(
    result.droppedReasons.sort(),
    ['locked_line', 'not_unique', 'numeral_change', 'overlap', 'same_text'],
  );
});

test('sanitizeSubtitleCorrections throws on non-array edits', () => {
  assert.throws(() => sanitizeSubtitleCorrections(['锦里聚财'], null), /纠错返回格式异常/);
});
