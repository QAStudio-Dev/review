/** Paths that indicate Prisma schema or migration changes. */
export function isPrismaRelated(path: string): boolean {
  const normalized = path.replace(/\\/g, "/");
  const base = normalized.split("/").pop() ?? normalized;
  return (
    base === "schema.prisma" ||
    normalized.includes("/prisma/") ||
    /(^|\/)prisma\//.test(normalized)
  );
}

/**
 * High-confidence Prisma / migration regressions coding agents often introduce.
 * Injected only when the patch touches matching paths. Correctness only.
 */
export const prismaGuidance = [
  "Prisma: prefer additive, reversible migrations; never suggest prisma migrate reset or db push --force-reset on shared databases.",
  "Prisma schema: keep multi-tenant rows scoped via teamId or userId; do not trust client-supplied tenant ids alone.",
  "Prisma schema: add @@index for common filter/join fields when new query paths appear.",
  "Prisma relations: cascade deletes must not wipe tenant-owned data unexpectedly; prefer Restrict/SetNull when unsure.",
  "Prisma client: import types from the project's configured generated client; avoid a mismatched second @prisma/client copy.",
].join(" ");
