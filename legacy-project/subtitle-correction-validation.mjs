// Mirror 轻剪 0.3.24 safety checks: keep valid edits and drop invalid individual edits
// instead of failing the whole batch with HTTP 502.
const HAN_SPAN_RE = /^[\p{Script=Han}]{1,8}$/u;
const CHINESE_NUMERAL_RE = /[零〇一二三四五六七八九十百千万亿两]/u;
const MAX_SUBTITLE_EDITS = 24;

export function sanitizeSubtitleCorrections(lines, edits, locked = new Set()) {
  if (!Array.isArray(edits)) throw Error('纠错返回格式异常');
  const lockedSet = locked instanceof Set ? locked : new Set(locked);
  const buffers = lines.map(line => Array.from(line));
  const touched = new Set();
  const accepted = [];
  const droppedReasons = [];

  for (const edit of edits) {
    if (accepted.length >= MAX_SUBTITLE_EDITS) {
      droppedReasons.push('max_edits');
      continue;
    }
    const { line, from, to } = edit || {};
    if (!Number.isInteger(line) || line < 0 || line >= lines.length) {
      droppedReasons.push('invalid_line');
      continue;
    }
    if (lockedSet.has(line)) {
      droppedReasons.push('locked_line');
      continue;
    }
    if (typeof from !== 'string' || typeof to !== 'string' || !HAN_SPAN_RE.test(from) || !HAN_SPAN_RE.test(to)) {
      droppedReasons.push('invalid_han');
      continue;
    }
    if (from === to) {
      droppedReasons.push('same_text');
      continue;
    }
    const fromChars = Array.from(from);
    const toChars = Array.from(to);
    if (fromChars.length !== toChars.length) {
      droppedReasons.push('length_mismatch');
      continue;
    }
    const offset = lines[line].indexOf(from);
    if (offset < 0 || offset !== lines[line].lastIndexOf(from)) {
      droppedReasons.push('not_unique');
      continue;
    }
    const start = Array.from(lines[line].slice(0, offset)).length;
    const nextKeys = [];
    const nextUpdates = [];
    let changed = 0;
    let rejectReason = '';
    for (const [i, char] of toChars.entries()) {
      const key = `${line}:${start + i}`;
      if (touched.has(key)) {
        rejectReason = 'overlap';
        break;
      }
      nextKeys.push(key);
      const before = buffers[line][start + i];
      if (before !== char) {
        if (CHINESE_NUMERAL_RE.test(before + char)) {
          rejectReason = 'numeral_change';
          break;
        }
        if (++changed > 4) {
          rejectReason = 'too_many_chars';
          break;
        }
        nextUpdates.push([start + i, char]);
      }
    }
    if (rejectReason) {
      droppedReasons.push(rejectReason);
      continue;
    }
    for (const key of nextKeys) touched.add(key);
    for (const [idx, char] of nextUpdates) buffers[line][idx] = char;
    accepted.push({ line, from, to });
  }

  return {
    edits: accepted,
    droppedCount: droppedReasons.length,
    droppedReasons: Array.from(new Set(droppedReasons)),
  };
}
