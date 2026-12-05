import { applyCopyEdits } from './copy-transfer.mjs';

export function inspectCopyEditResponse(json, sentences, attempt = 1) {
  const choice = json?.choices?.[0];
  const raw = typeof choice?.message?.content === 'string' ? choice.message.content.trim() : '';
  const diagnostic = {
    code: 'model_output_format', attempt,
    finishReason: String(choice?.finish_reason || '').slice(0, 40),
    outputChars: raw.length,
    requestId: String(json?.request_id || json?.id || '').slice(0, 120),
  };
  if (choice?.finish_reason === 'length') return { edits: null, diagnostic: { ...diagnostic, code: 'model_output_truncated' } };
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
