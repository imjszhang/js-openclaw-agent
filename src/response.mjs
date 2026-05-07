/**
 * Extract AI response text from agent RPC payload.
 * @param {object} payload
 * @returns {string}
 */
export function extractResponseFromPayload(payload) {
  if (!payload || typeof payload !== 'object') return '';
  const result = payload.result;
  if (!result || typeof result !== 'object') return '';
  const payloads = result.payloads;
  if (!Array.isArray(payloads) || !payloads.length) return '';
  const first = payloads[0];
  if (!first || typeof first !== 'object') return '';
  return (first.text || first.content || '').trim();
}

/**
 * Parse JSON from AI response text.
 * @param {string} text
 * @returns {object}
 */
export function parseJsonFromText(text) {
  text = (text || '').trim();
  try { return JSON.parse(text); } catch {}

  const jsonBlocks = [...text.matchAll(/```(?:json)?\s*\n([\s\S]*?)\n\s*```/g)];
  for (let i = jsonBlocks.length - 1; i >= 0; i--) {
    try {
      const parsed = JSON.parse(jsonBlocks[i][1].trim());
      if (parsed && typeof parsed === 'object') return parsed;
    } catch {}
  }

  const lastBrace = text.lastIndexOf('}');
  if (lastBrace !== -1) {
    let depth = 0;
    for (let i = lastBrace; i >= 0; i--) {
      if (text[i] === '}') depth++;
      else if (text[i] === '{') {
        depth--;
        if (depth === 0) {
          try { return JSON.parse(text.slice(i, lastBrace + 1)); } catch { break; }
        }
      }
    }
  }

  throw new Error(`无法从响应中提取 JSON。前 500 字符: ${text.slice(0, 500)}`);
}
