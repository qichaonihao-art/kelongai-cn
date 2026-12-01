import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { resolveReplacementTempo } from './copy-transfer.mjs';
import { createCopyTransferTemplateStore } from './copy-transfer-templates.mjs';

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

test('createCopyTransferTemplateStore persists templates with 1 or 2 painting images and cleans up on delete', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'ct-tpl-'));
  try {
    const store = createCopyTransferTemplateStore({ runtimeStateDir: dir });
    const fakeJpeg = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]).toString('base64')}`;

    const saved = await store.save({
      profile: {
        source: { name: '曾国藩挂画', usage: '挂墙', material: '', structure: '', scenes: '' },
        target: { name: '曾国藩摆台', usage: '摆桌面', material: '', structure: '', scenes: '' },
        instructions: '',
      },
      paintingChanged: true,
      painting: { source: fakeJpeg, target: fakeJpeg },
      sourceImageName: 'orig.jpg',
      targetImageName: 'new.jpg',
    });

    assert.equal(saved.ok, true);
    assert.equal(saved.template.hasImages, true);
    assert.ok(saved.template.sourceImageUrl.includes('/image/source'));
    assert.ok(saved.template.targetImageUrl.includes('/image/target'));

    const listed = await store.list();
    assert.equal(listed.templates.length, 1);

    const srcImg = await store.getImage(saved.template.id, 'source');
    const tgtImg = await store.getImage(saved.template.id, 'target');
    assert.equal(srcImg.mimeType, 'image/jpeg');
    assert.equal(tgtImg.mimeType, 'image/jpeg');
    assert.equal(existsSync(srcImg.filePath), true);
    assert.equal(existsSync(tgtImg.filePath), true);

    const removed = await store.remove(saved.template.id);
    assert.equal(removed.templates.length, 0);
    assert.equal(existsSync(srcImg.filePath), false);
    assert.equal(existsSync(tgtImg.filePath), false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
