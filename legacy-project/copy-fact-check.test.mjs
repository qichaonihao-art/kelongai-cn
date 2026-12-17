import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  detectProductForm,
  detectResidualFactConflicts,
  extractProductDiffs,
  mergeCopyEdits,
} from './copy-fact-check.mjs';
import { applyCopyEdits } from './copy-transfer.mjs';

const stickerToStandProfile = {
  source: {
    name: '五路财神PVC背胶贴画',
    usage: '撕开背胶直接贴在墙上',
    material: 'PVC防潮防水材质',
    structure: '自带背胶',
    scenes: '客厅、玄关',
  },
  target: {
    name: '五路财神木质摆台',
    usage: '直接摆放在台面上面',
    material: '实木边框+高清晶瓷面',
    structure: '一体固定底座，稳固摆放台面',
    scenes: '客厅、玄关',
  },
};

test('extractProductDiffs highlights changed fields, unchanged fields, and form transition', () => {
  const result = extractProductDiffs(stickerToStandProfile);
  assert.equal(result.sourceForm, 'sticker');
  assert.equal(result.targetForm, 'stand');
  assert.equal(result.formChanged, true);
  assert.match(result.formTransition, /贴画.*摆件/);
  assert.ok(result.diffs.some((d) => d.field === 'usage' && /贴/.test(d.from) && /摆放/.test(d.to)));
  assert.ok(result.unchanged.some((u) => u.field === 'scenes' && u.value === '客厅、玄关'));
});

test('detectResidualFactConflicts catches missed sticker terms in sticker->stand transfer', () => {
  const sentences = [
    { original: '家里客厅放一个五路财神摆台就可以了', revised: '家里客厅放一个五路财神摆台就可以了' },
    { original: '撕开背胶往墙上贴就行，特别省事', revised: '撕开背胶往墙上贴就行，特别省事' },
    { original: '这份心意特别贴心，也贴近咱普通人的生活', revised: '这份心意特别贴心，也贴近咱普通人的生活' },
    { original: '你直接贴在客厅玄关都很好看', revised: '你直接贴在客厅玄关都很好看' },
  ];
  const conflicts = detectResidualFactConflicts(sentences, stickerToStandProfile);
  assert.deepEqual(conflicts.map((c) => c.index), [1, 3]);
  assert.ok(conflicts[0].matchedTerms.some((t) => /撕开|背胶|往墙上贴/.test(t)));
  assert.ok(conflicts[1].matchedTerms.some((t) => /贴在客厅/.test(t)));
});

test('detectResidualFactConflicts ignores metaphors and same-form transfers', () => {
  const hangToStand = {
    source: { name: '国风挂画', usage: '无痕钉挂在墙上', structure: '实木画框带挂钩' },
    target: { name: '国风摆件', usage: '摆放在玄关台面', structure: '一体底座' },
  };
  const sentences = [
    { revised: '出门在外最牵挂家里的长辈，心里一直挂念着' },
    { revised: '摆在客厅台面，大气又耐看' },
  ];
  assert.deepEqual(detectResidualFactConflicts(sentences, hangToStand), []);

  const sameForm = {
    source: { name: '老款贴画', usage: '背胶贴墙' },
    target: { name: '新款贴画', usage: '升级背胶贴墙' },
  };
  assert.deepEqual(
    detectResidualFactConflicts([{ revised: '撕开背胶直接贴在墙上就行' }], sameForm),
    [],
  );
});

test('detectResidualFactConflicts catches residual hanging and stand terms across transitions', () => {
  const hangToStand = {
    source: { name: '山水挂画', usage: '悬挂上墙' },
    target: { name: '山水摆台', usage: '台面摆放' },
  };
  const hConflicts = detectResidualFactConflicts([{ revised: '用无痕钉挂在墙上就行' }], hangToStand);
  assert.equal(hConflicts.length, 1);
  assert.ok(hConflicts[0].matchedTerms.includes('无痕钉'));

  const standToSticker = {
    source: { name: '弥勒摆台', usage: '桌面摆放', structure: '自带支架' },
    target: { name: '弥勒贴画', usage: '背胶贴墙', structure: '防水背胶' },
  };
  const sConflicts = detectResidualFactConflicts([{ revised: '这款自带支架，摆在客厅桌面很好看' }], standToSticker);
  assert.equal(sConflicts.length, 1);
  assert.ok(sConflicts[0].matchedTerms.includes('自带支架'));
});

test('mergeCopyEdits cleanly combines primary and followup patches for applyCopyEdits', () => {
  const sentences = [
    { text: '这款贴画往墙上贴很喜庆', speakerId: '0', start: 0, end: 3 },
    { text: '撕开背胶就能贴在客厅', speakerId: '0', start: 3, end: 6 },
  ];
  const primary = [
    { index: 0, patches: [{ from: '贴画', to: '摆台' }] },
  ];
  const followup = [
    { index: 0, patches: [{ from: '往墙上贴', to: '往客厅摆' }] },
    { index: 1, patches: [{ from: '撕开背胶就能贴在客厅', to: '放玄关桌面就能立稳' }] },
  ];
  const merged = mergeCopyEdits(primary, followup);
  const applied = applyCopyEdits(sentences, merged);
  assert.equal(applied[0].revised, '这款摆台往客厅摆很喜庆');
  assert.equal(applied[1].revised, '放玄关桌面就能立稳');
  assert.equal(applied[0].changes.length, 2);
  assert.equal(applied[1].changes.length, 1);
  assert.equal(detectProductForm(stickerToStandProfile.target), 'stand');
});
