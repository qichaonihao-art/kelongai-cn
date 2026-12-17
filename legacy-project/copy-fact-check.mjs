const FIELD_LABELS = {
  name: '产品名称/形态',
  usage: '使用方式',
  material: '材质',
  structure: '结构',
  scenes: '适用场景',
};

const FORM_RULES = [
  {
    id: 'sticker',
    label: '贴画/粘贴类',
    detect: /贴画|墙贴|背胶|粘贴|自粘|贴纸|即撕即贴|撕开就贴|直接贴|往墙上贴|贴在墙/,
    targetAllow: /贴画|墙贴|背胶|粘贴|自粘|贴纸|可贴|贴在|贴到|贴墙/,
    exclusions: /贴心|贴近|贴合|贴身|体贴|补贴|津贴|妥贴|服贴|贴切|贴士|贴补|贴息/g,
    conflictPatterns: [
      /贴画/g,
      /墙贴/g,
      /背胶/g,
      /自粘/g,
      /粘贴/g,
      /撕开(?:背胶|底纸|膜|就能|就|直接)?/g,
      /往墙上贴/g,
      /贴在墙上?/g,
      /贴到墙上?/g,
      /贴墙上?/g,
      /贴上去/g,
      /贴在(?:客厅|玄关|卧室|书房|办公室|电视背景墙|沙发背景墙|床头|门口|门后|家里|房间)/g,
      /贴到(?:客厅|玄关|卧室|书房|办公室|家里|房间)/g,
      /贴(?:一幅|一张|一个|上它|起来|着|了)/g,
      /一贴(?:就行|就好|就|上)/g,
    ],
  },
  {
    id: 'hanging',
    label: '挂画/悬挂类',
    detect: /挂画|卷轴|框画|悬挂|挂在墙|挂墙|挂钩|无痕钉|钉墙/,
    targetAllow: /挂画|卷轴|框画|悬挂|可挂|挂在|挂到|挂墙|挂钩|无痕钉/,
    exclusions: /牵挂|挂念|挂心|挂怀|挂记|挂帅|挂齿|挂科|挂号|挂机|挂掉|挂失|挂名|挂职|挂彩/g,
    conflictPatterns: [
      /挂画/g,
      /卷轴/g,
      /悬挂/g,
      /挂钩/g,
      /无痕钉/g,
      /往墙上挂/g,
      /挂在墙上?/g,
      /挂到墙上?/g,
      /挂墙上?/g,
      /挂上去/g,
      /挂在(?:客厅|玄关|卧室|书房|办公室|电视背景墙|沙发背景墙|床头|门口|家里|房间)/g,
      /挂到(?:客厅|玄关|卧室|书房|办公室|家里|房间)/g,
      /挂(?:一幅|一张|一个|上它|起来|着)/g,
      /一挂(?:就行|就好|就|上)/g,
    ],
  },
  {
    id: 'stand',
    label: '摆件/摆台类',
    detect: /摆件|摆台|台面|桌面|摆放|立式|底座|支架|摆在|摆到/,
    targetAllow: /摆件|摆台|台面|桌面|摆放|立式|底座|支架|可摆|摆在|摆到/,
    exclusions: /摆正|摆脱|摆平|摆渡|摇摆|停摆|摆谱|摆架子|摆烂|摆布|显摆/g,
    conflictPatterns: [
      /摆件/g,
      /摆台/g,
      /自带支架/g,
      /木质底座/g,
      /底座/g,
      /支架/g,
      /摆在(?:客厅|玄关|卧室|书房|办公室|桌面|台面|茶几|电视柜|床头柜|办公桌|书桌|柜子|家里|房间)/g,
      /摆到(?:客厅|玄关|卧室|书房|办公室|桌面|台面|家里|房间)/g,
      /摆上去/g,
      /摆(?:一个|一尊|一套|一幅|上它|起来)/g,
      /台面上/g,
      /桌面上/g,
    ],
  },
];

export function detectProductForm(product) {
  const combined = [
    product?.name,
    product?.usage,
    product?.structure,
    product?.material,
    product?.scenes,
  ].map((v) => String(v || '').trim()).filter(Boolean).join(' ');
  if (!combined) return '';
  // Prefer explicit name/usage signal first to avoid scenes mentioning other spaces.
  const primary = `${String(product?.name || '')} ${String(product?.usage || '')} ${String(product?.structure || '')}`;
  for (const rule of FORM_RULES) {
    if (rule.detect.test(primary)) return rule.id;
  }
  for (const rule of FORM_RULES) {
    if (rule.detect.test(combined)) return rule.id;
  }
  return '';
}

export function extractProductDiffs(profile) {
  const source = profile?.source && typeof profile.source === 'object' ? profile.source : {};
  const target = profile?.target && typeof profile.target === 'object' ? profile.target : {};
  const diffs = [];
  const unchanged = [];

  for (const [field, label] of Object.entries(FIELD_LABELS)) {
    const from = String(source[field] || '').trim();
    const to = String(target[field] || '').trim();
    if (!from && !to) continue;
    if (from === to) {
      unchanged.push({ field, label, value: to });
    } else if (to) {
      diffs.push({ field, label, from: from || '未填写', to });
    }
  }

  const sourceForm = detectProductForm(source);
  const targetForm = detectProductForm(target);
  const formChanged = Boolean(sourceForm && targetForm && sourceForm !== targetForm);
  const formLabel = (id) => FORM_RULES.find((r) => r.id === id)?.label || '';

  return {
    diffs,
    unchanged,
    sourceForm,
    targetForm,
    formChanged,
    ...(formChanged ? { formTransition: `${formLabel(sourceForm)} → ${formLabel(targetForm)}` } : {}),
  };
}

export function detectResidualFactConflicts(sentences, profile) {
  const list = Array.isArray(sentences) ? sentences : [];
  if (!list.length || !profile?.source || !profile?.target) return [];

  const sourceAll = Object.values(profile.source).map((v) => String(v || '')).join(' ');
  const targetAll = Object.values(profile.target).map((v) => String(v || '')).join(' ');

  const sourceForm = detectProductForm(profile.source);
  const targetForm = detectProductForm(profile.target);

  // Activate a form's conflict patterns only when source has that form AND target does not allow it.
  const activeRules = FORM_RULES.filter((rule) => {
    const sourceHas = sourceForm === rule.id || rule.detect.test(sourceAll);
    const targetAllows = targetForm === rule.id || rule.targetAllow.test(targetAll);
    return sourceHas && !targetAllows;
  });

  if (!activeRules.length) return [];

  const conflicts = [];
  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    const index = Number.isInteger(item?.index) ? item.index : i;
    const text = String(item?.revised ?? item?.text ?? '');
    if (!text) continue;

    const matched = new Set();
    const reasons = new Set();
    for (const rule of activeRules) {
      const scrubbed = text.replace(rule.exclusions, (m) => ' '.repeat(m.length));
      for (const pattern of rule.conflictPatterns) {
        pattern.lastIndex = 0;
        let hit;
        while ((hit = pattern.exec(scrubbed)) !== null) {
          if (hit[0]) {
            matched.add(hit[0]);
            reasons.add(rule.label);
          }
        }
      }
    }

    if (matched.size > 0) {
      conflicts.push({
        index,
        text,
        matchedTerms: [...matched],
        reason: `疑似残留${[...reasons].join('/')}描述`,
      });
    }
  }

  return conflicts;
}

export function mergeCopyEdits(baseEdits, followupEdits) {
  const byIndex = new Map();
  for (const entry of Array.isArray(baseEdits) ? baseEdits : []) {
    const index = Number(entry?.index);
    if (!Number.isInteger(index)) continue;
    byIndex.set(index, {
      index,
      patches: Array.isArray(entry.patches) ? entry.patches.map((p) => ({ ...p })) : [],
      ...(Array.isArray(entry.pauses) ? { pauses: entry.pauses.map((p) => ({ ...p })) } : {}),
    });
  }

  for (const entry of Array.isArray(followupEdits) ? followupEdits : []) {
    const index = Number(entry?.index);
    if (!Number.isInteger(index)) continue;
    const extraPatches = Array.isArray(entry.patches) ? entry.patches.filter((p) => p?.from && p?.to && p.from !== p.to) : [];
    if (!extraPatches.length) continue;
    const existing = byIndex.get(index);
    if (existing) {
      existing.patches.push(...extraPatches.map((p) => ({ from: String(p.from), to: String(p.to) })));
      if (Array.isArray(entry.pauses) && entry.pauses.length) {
        existing.pauses = entry.pauses.map((p) => ({ ...p }));
      }
    } else {
      byIndex.set(index, {
        index,
        patches: extraPatches.map((p) => ({ from: String(p.from), to: String(p.to) })),
        ...(Array.isArray(entry.pauses) && entry.pauses.length ? { pauses: entry.pauses.map((p) => ({ ...p })) } : {}),
      });
    }
  }

  return [...byIndex.values()].sort((a, b) => a.index - b.index);
}
