/**
 * Relative risk for batch prioritization when maxRequests / maxInputBytes
 * force Partial coverage. Higher scores enter batches first.
 */
export function pathRisk(path: string): number {
  const normalized = path.replace(/\\/g, "/").toLowerCase();
  const base = normalized.split("/").pop() ?? normalized;
  let score = 0;

  if (
    base === "schema.prisma" ||
    normalized.includes("/prisma/migrations/") ||
    /(^|\/)prisma\//.test(normalized)
  ) {
    score = Math.max(score, 100);
  }

  if (
    base === "hooks.server.ts" ||
    base === "hooks.server.js" ||
    /(^|\/)(auth|sessions?|authorization|api-auth|csrf|oidc|oauth|totp)(\/|\.|$)/.test(
      normalized,
    ) ||
    normalized.includes("/lib/server/auth") ||
    normalized.includes("/lib/server/session") ||
    normalized.includes("/lib/server/authorization") ||
    normalized.includes("/lib/server/api-auth") ||
    normalized.includes("/lib/server/oidc") ||
    normalized.includes("/lib/server/encryption")
  ) {
    score = Math.max(score, 90);
  }

  if (
    normalized.includes("/src/api/") ||
    normalized.includes("/routes/api/") ||
    /\/\+server\./.test(normalized)
  ) {
    score = Math.max(score, 80);
  }

  if (
    normalized.includes("api-client") ||
    normalized.includes("/reporter") ||
    /\/(plugin|api_client)\.py$/.test(normalized) ||
    normalized.includes("mcp-server") ||
    (base === "index.ts" &&
      (normalized.includes("/reporter") || normalized.includes("/mcp")))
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
    normalized.includes("/docs/") ||
    normalized.includes("/.github/")
  ) {
    score = Math.max(score, 10);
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
