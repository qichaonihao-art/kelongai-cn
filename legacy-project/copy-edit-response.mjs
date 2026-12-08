import { applyCopyEdits } from './copy-transfer.mjs';

function extractCopyEditRaw(json) {
  if (!json || typeof json !== 'object') return { raw: '', finishReason: '' };
  const choice = json?.choices?.[0];
  if (choice) {
    const content = typeof choice?.message?.content === 'string' ? choice.message.content.trim() : '';
    return { raw: content, finishReason: String(choice?.finish_reason || '') };
  }
  const truncatedReason = json?.status === 'incomplete' ? String(json?.incomplete_details?.reason || 'incomplete') : '';
  const finishReason = truncatedReason === 'max_output_tokens' ? 'length' : (truncatedReason || String(json?.status || ''));
  if (typeof json.output_text === 'string' && json.output_text.trim()) {
    return { raw: json.output_text.trim(), finishReason };
  }
  const output = Array.isArray(json.output) ? json.output : [];
  const parts = [];
  for (const item of output) {
    if (!item || typeof item !== 'object' || String(item.type || '').toLowerCase().includes('reasoning')) continue;
    if (Array.isArray(item.content)) {
      for (const block of item.content) {
        if (!block || typeof block !== 'object' || String(block.type || '').toLowerCase().includes('reasoning')) continue;
        if (typeof block.text === 'string' && block.text.trim()) parts.push(block.text.trim());
      }
    }
  }
  return { raw: parts.join('\n').trim(), finishReason };
}

export function inspectCopyEditResponse(json, sentences, attempt = 1) {
  const { raw, finishReason } = extractCopyEditRaw(json);
  const diagnostic = {
    code: 'model_output_format', attempt,
    finishReason: finishReason.slice(0, 40),
    outputChars: raw.length,
    requestId: String(json?.request_id || json?.id || '').slice(0, 120),
  };
  if (finishReason === 'length') return { edits: null, diagnostic: { ...diagnostic, code: 'model_output_truncated' } };
  if (!raw) return { edits: null, diagnostic: { ...diagnostic, code: 'model_output_empty' } };
  const stripped = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  const candidates = [stripped];
  // Accept surrounding explanatory text, but never guess missing JSON or patches.
  for (const [open, close] of [['{', '}'], ['[', ']']]) {
    const start = stripped.indexOf(open), end = stripped.lastIndexOf(close);
    if (start >= 0 && end > start && (start > 0 || end < stripped.length - 1)) candidates.push(stripped.slice(start, end + 1));
  }
  for (const candidate of candidates) {
    let parsed;
    try { parsed = JSON.parse(candidate); } catch { continue; }
    const edits = Array.isArray(parsed) ? parsed : parsed?.edits;
    if (!Array.isArray(edits)) continue;
    try {
      applyCopyEdits(sentences, edits);
      return { edits, diagnostic: { ...diagnostic, code: 'model_output_valid' } };
    } catch (error) {
      return { edits: null, diagnostic: { ...diagnostic, code: 'model_edit_invalid', validationReason: String(error.message).slice(0, 180) } };
    }
  }
  return { edits: null, diagnostic };
}
