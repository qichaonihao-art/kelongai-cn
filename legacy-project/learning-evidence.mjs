import { createHash, randomUUID } from 'node:crypto';

export const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export const textHash = text => digest(String(text).normalize('NFC').trim().replace(/\s+/gu, ' ').replace(/(?<=\p{Script=Han}) (?=\p{Script=Han})/gu, ''));

export function bindCandidate(item, taskId, parentCandidateId, receipt = item.learningUsage) {
  return { ...item, candidateId: randomUUID(), taskId,
    parentCandidateId: /^[\da-f-]{36}$/i.test(parentCandidateId) ? parentCandidateId : undefined,
    referenceUseId: receipt?.status === 'sent' ? receipt.id : undefined, learningUsage: receipt };
}

const compact = s => s.replace(/[\s\p{P}]/gu, '');
const normalizePlacement = text => text.replace(/(?:放置于|摆放在|放在)(客厅|卧室|玄关|书房|桌上)|往(客厅|卧室|玄关|书房|桌上)一摆/g,
  (_, before, after) => '摆在' + (before || after));
function facts(s, profile) {
  const normalized = normalizePlacement(s);
  const tokens = normalized.match(/不带|没有|自带|带有|有|无|不|没|非|否|免|禁止|支持|背胶|支架|木质|实木|金属|玻璃|亚克力|无纺布|塑料|木板|纸质|铝合金|布艺|陶瓷|树脂|PVC|防水|防油|挂|贴|摆|[+-]?\d+(?:\.\d+)?(?:厘米|毫米|米|寸|cm|mm|m|个|件|张|套)?|[零一二三四五六七八九十百]+(?:厘米|毫米|米|寸|个|件|张|套)/gi) || [];
  const words = [profile?.source, profile?.target].flatMap(p => ['name','material','structure','theme','category','scenes','usage']
    .flatMap(k => [p?.[k]].flat().filter(v => typeof v === 'string'))
    .flatMap(v => v.split(/[，,、；;/\n]+/).map(word => normalizePlacement(word.trim()))))
    .filter(v => typeof v === 'string' && v.trim() && normalized.includes(v));
  return JSON.stringify([tokens, words]);
}

export function classifySentence({original, revised: draft, start, end}, final, profile, failedLength) {
  if (final === draft) return 'unchanged';
  if (original === final) return 'reverted';
  const a = compact(draft), b = compact(final);
  if (failedLength && final.length < failedLength) return 'duration_trim';
  if (facts(draft, profile) !== facts(final, profile)) return 'product_fact_fix';
  if (a === b) return 'punctuation';
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (Math.abs(a.length-b.length) <= 1 && a.slice(i + Number(a.length >= b.length)) === b.slice(i + Number(b.length >= a.length))) return 'minor';
  if (!(end > start) || failedLength || (b.length < a.length && a.length / (end - start) > 4.2)) return 'unknown';
  return 'style_candidate';
}

// Keep approval separate from edits. Never rely on the old humanConfirmed flag alone.
export function exportEvidence(plan, body, final) {
  const draft = plan.sentences.map(s => s.revised);
  const valid = Boolean(plan.draftHash) && plan.draftHash === body.draftHash;
  const finalSnapshot = JSON.stringify(final);
  const hashMatches = body.confirmedHash === digest(final)
    || (!body.confirmedHash && typeof body.confirmedSnapshot === 'string' && body.confirmedSnapshot === finalSnapshot);
  const approved = valid && body.humanConfirmed === true &&
    hashMatches && ['quick_confirm','inspected_confirm'].includes(body.confirmMode);
  const confirmation = approved ? body.confirmMode : valid && !body.humanConfirmed ? 'auto' : 'unknown';
  const labels = plan.sentences.map((s,i) => classifySentence(s, final[i], plan.profile, plan.failedLengths.get(i)));
  // Reversion takes label priority, so measure the duration overlap separately.
  const aiChangedCount = plan.sentences.filter(s => s.original !== s.revised).length;
  const revertedWithDurationCount = labels.filter((label, i) =>
    label === 'reverted' && final[i].length < (plan.failedLengths.get(i) ?? 0)).length;
  const targetName = plan.profile.target?.name;
  const edited = labels.some(l => l !== 'unchanged');
  const allowed = labels.flatMap((l,i) => l === 'style_candidate' ? [i] : []);
  const clean = labels.every(l => ['unchanged','style_candidate','punctuation','minor'].includes(l));
  const eligible = valid && confirmation !== 'unknown' && (edited ? allowed.length > 0 : confirmation === 'inspected_confirm');
  return {
    source:'copy-transfer', product:plan.profile.target, planId:plan.planId, draftHash:plan.draftHash,
    referenceUseId:plan.learningUsage?.status === 'sent' ? plan.learningUsage.id : undefined,
    operationId:body.operationId || plan.planId, confirmation, confirmMode:edited ? 'edited' : confirmation,
    aiChangedCount, revertedWithDurationCount,
    productName:typeof targetName === 'string' ? targetName.trim().slice(0, 120) : '',
    labels, allowed, clean, failedIndices:[...plan.failedLengths.keys()], learnable:eligible,
    text:final.join('\n'), draft:draft.join('\n'), original:plan.sentences.map(s => s.original).join('\n'),
    pairs:allowed.map(i => ({ index:i, before:draft[i], after:final[i] })),
  };
}

export const HASH_DAYS = 30;
export const HASH_LIMIT = 10000;
export function initEvidence(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS generated_hashes(hash TEXT PRIMARY KEY, source TEXT NOT NULL, createdAt INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS generated_age ON generated_hashes(createdAt);
    CREATE TABLE IF NOT EXISTS learning_actions(id TEXT PRIMARY KEY, action TEXT NOT NULL, createdAt INTEGER NOT NULL, data TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS learning_action_age ON learning_actions(createdAt);
  `);
}
export function pruneEvidence(db, now = Date.now()) {
  db.prepare('DELETE FROM generated_hashes WHERE createdAt <= ?').run(now - HASH_DAYS*86400000);
  db.prepare('DELETE FROM generated_hashes WHERE rowid IN (SELECT rowid FROM generated_hashes ORDER BY createdAt DESC,rowid DESC LIMIT -1 OFFSET ?)').run(HASH_LIMIT);
  db.prepare('DELETE FROM learning_actions WHERE createdAt <= ?').run(now - 90*86400000);
}
export function registerHashes(db, hashes, source, now = Date.now()) {
  const put = db.prepare('INSERT OR REPLACE INTO generated_hashes VALUES(?,?,?)');
  for (const hash of hashes) put.run(hash,source,now);
  pruneEvidence(db,now);
}

const identifier = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(value) ? value : undefined;
export function recordAction(db, action, data, hash) {
  const info = {hash};
  for (const k of ['candidateId','taskId','parentCandidateId','referenceUseId','planId','draftHash','libraryId']) info[k] = identifier(data[k]);
  if (action === 'export') Object.assign(info, {
    confirmation:data.confirmation, confirmMode:data.confirmMode, labels:data.labels, failedIndices:data.failedIndices,
    aiChangedCount:data.aiChangedCount, revertedWithDurationCount:data.revertedWithDurationCount, productName:data.productName,
  });
  const id = digest([action, identifier(data.operationId) || randomUUID(), hash,
    info.candidateId, info.planId, info.confirmation]);
  db.prepare('INSERT OR IGNORE INTO learning_actions VALUES(?,?,?,?)').run(id,action,Date.now(),JSON.stringify(info));
}
