/** Paths that indicate auth, session, CSRF, or API-key handling. */
export function isAuthRelated(path: string): boolean {
  const normalized = path.replace(/\\/g, "/").toLowerCase();
  const base = normalized.split("/").pop() ?? normalized;
  if (
    base === "hooks.server.ts" ||
    base === "hooks.server.js" ||
    base === "hooks.client.ts" ||
    base === "hooks.client.js"
  ) {
    return true;
  }
  return (
    /(^|\/)(auth|sessions?|authorization|api-auth|api-keys?|csrf|oidc|oauth|totp)(\/|\.|$)/.test(
      normalized,
    ) ||
    /(^|\/)(require-?auth|require-?csrf|require-?api-auth)/.test(normalized) ||
    normalized.includes("/lib/server/auth") ||
    normalized.includes("/lib/server/session") ||
    normalized.includes("/lib/server/authorization") ||
    normalized.includes("/lib/server/api-auth") ||
    normalized.includes("/lib/server/api-key") ||
    normalized.includes("/lib/server/oidc") ||
    normalized.includes("/lib/server/encryption")
  );
}

/**
 * High-confidence auth / session / API-key regressions coding agents often introduce.
 * Injected only when the patch touches matching paths. Correctness only.
 */
export const authGuidance = [
  "Auth: cookie-session mutations need CSRF checks; do not drop requireCsrf (or equivalent) on state-changing routes.",
  "Auth: resource queries must be scoped to the authenticated user or team; never trust client-supplied team or project ids alone.",
  "API auth: prefer Authorization Bearer for public API keys; keep legacy x-api-key working only if already documented.",
  "Secrets: never log tokens, session secrets, TOTP material, or API keys; keep encryption helpers server-only.",
  "Hooks: public vs authenticated route allowlists must stay in sync with actual API auth; do not block reporter ingest that uses API keys.",
].join(" ");
