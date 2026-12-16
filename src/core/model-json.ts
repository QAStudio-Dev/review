/**
 * Parse model JSON that may include markdown fences or trailing prose.
 * Models sometimes emit a valid object then extra text; strict JSON.parse fails.
 */
export function parseModelJson(text: string): unknown {
  const raw = String(text ?? "").trim();
  if (!raw) throw new SyntaxError("Empty model JSON.");

  const candidates = [raw];
  const fence = raw.match(/^```(?:json)?\s*\r?\n?([\s\S]*?)\r?\n?```\s*$/i);
  if (fence?.[1]) candidates.unshift(fence[1].trim());

  let lastError: unknown;
  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate);
    } catch (error) {
      lastError = error;
      const extracted = extractLeadingJson(candidate);
      if (extracted != null) {
        try {
          return JSON.parse(extracted);
        } catch (inner) {
          lastError = inner;
        }
      }
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new SyntaxError("Invalid model JSON.");
}

/** First top-level `{…}` or `[…]` value, respecting JSON strings. */
export function extractLeadingJson(text: string): string | null {
  const start = text.search(/[{[]/);
  if (start < 0) return null;
  let depth = 0;
  let inString = !1;
  let escape = !1;
  for (let i = start; i < text.length; i++) {
    const ch = text[i]!;
    if (inString) {
      if (escape) escape = !1;
      else if (ch === "\\") escape = true;
      else if (ch === '"') inString = !1;
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === "{" || ch === "[") depth++;
    else if (ch === "}" || ch === "]") {
      depth--;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return null;
}
