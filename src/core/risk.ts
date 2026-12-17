import { isAuthRelated } from "./frameworks/auth.js";

/**
 * Relative risk for batch prioritization when maxRequests / maxInputBytes
 * force Partial coverage. Higher scores enter batches first.
 *
 * Ordinary source defaults above docs/config so truncation does not prefer
 * README.md over application code.
 */
export function pathRisk(path: string): number {
  const normalized = path.replace(/\\/g, "/").toLowerCase();
  const base = normalized.split("/").pop() ?? normalized;
  let score = 20;

  if (
    base === "schema.prisma" ||
    /(^|\/)prisma\//.test(normalized)
  ) {
    score = Math.max(score, 100);
  }

  if (isAuthRelated(path)) {
    score = Math.max(score, 90);
  }

  if (
    /(^|\/)src\/api\//.test(normalized) ||
    /(^|\/)routes\/api\//.test(normalized) ||
    /(^|\/)app\/api\//.test(normalized) ||
    /(^|\/)pages\/api\//.test(normalized) ||
    /(^|\/)\+server\./.test(normalized)
  ) {
    score = Math.max(score, 80);
  }

  if (
    /(^|\/)api-client(\.|$)/.test(normalized) ||
    /(^|\/)reporter(\/|$)/.test(normalized) ||
    /(^|\/)(plugin|api_client)\.py$/.test(normalized) ||
    /(^|\/)mcp(-server)?(\/|$)/.test(normalized) ||
    (base === "index.ts" &&
      (/(^|\/)reporter(\/|$)/.test(normalized) ||
        /(^|\/)mcp(\/|$)/.test(normalized)))
  ) {
    score = Math.max(score, 70);
  }

  if (
    /\.(svelte|tsx|jsx)$/.test(base) ||
    /^\+page(\.|$)/.test(base) ||
    /^\+layout(\.|$)/.test(base)
  ) {
    score = Math.max(score, 40);
  }

  if (
    /\.(md|txt|json|ya?ml|lock)$/.test(base) ||
    /(^|\/)docs\//.test(normalized) ||
    /(^|\/)\.github\//.test(normalized)
  ) {
    // Below the default source score so docs do not crowd out code.
    score = Math.min(score, 5);
  }

  return score;
}

/** True when a skipped path is worth calling out as high-risk in Coverage. */
export function isHighRiskPath(path: string): boolean {
  return pathRisk(path) >= 70;
}

/** Stable sort: higher risk first; equal risk keeps relative order. */
export function orderByRisk<T extends { path: string }>(files: T[]): T[] {
  return files
    .map((file, index) => ({ file, index, risk: pathRisk(file.path) }))
    .sort((a, b) => b.risk - a.risk || a.index - b.index)
    .map((entry) => entry.file);
}
