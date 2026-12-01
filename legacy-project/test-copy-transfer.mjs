import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveReplacementTempo } from './copy-transfer.mjs';

test('resolveReplacementTempo keeps natural speed when synthesized audio is shorter than slot', () => {
  // 12-char sentence in a 3.4s slow original slot, TTS takes 2.3s (ratio 0.676)
  const result = resolveReplacementTempo(2.3, 3.4, '一个人的家应该挂哪两句话？');
  assert.equal(result.tempo, 1.0);
  assert.equal(result.playedDuration, 2.3);
});

test('resolveReplacementTempo gently aligns close durations and allows up to 1.35x speedup', () => {
  const slightSlow = resolveReplacementTempo(3.1, 3.4, '测试句一');
  assert.ok(slightSlow.tempo > 0.88 && slightSlow.tempo < 1.0);

  const moderateSpeedup = resolveReplacementTempo(4.0, 3.2, '测试句二');
  assert.equal(moderateSpeedup.tempo, 1.25);
  assert.ok(Math.abs(moderateSpeedup.playedDuration - 3.2) < 0.01);
});

test('resolveReplacementTempo rejects excessively long or empty audio with clear seconds', () => {
  assert.throws(
    () => resolveReplacementTempo(5.0, 3.0, '原句很短'),
    /5\.0秒.*3\.0秒.*精简/
  );
  assert.throws(
    () => resolveReplacementTempo(0.1, 3.0, '原句'),
    /异常为空/
  );
});
