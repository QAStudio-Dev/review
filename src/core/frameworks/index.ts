import { authGuidance, isAuthRelated } from "./auth.js";
import { pathsFromDiff } from "./paths.js";
import { isPrismaRelated, prismaGuidance } from "./prisma.js";
import { isSvelteRelated, svelteGuidance } from "./svelte.js";

export { pathsFromDiff } from "./paths.js";
export {
  authGuidance,
  isAuthRelated,
  isPrismaRelated,
  isSvelteRelated,
  prismaGuidance,
  svelteGuidance,
};

export interface FrameworkPack {
  name: string;
  match: (path: string) => boolean;
  notes: string;
}

/** Built-in path-triggered packs. Order is stable for prompt readability. */
export const frameworkPacks: FrameworkPack[] = [
  { name: "svelte", match: isSvelteRelated, notes: svelteGuidance },
  { name: "prisma", match: isPrismaRelated, notes: prismaGuidance },
  { name: "auth", match: isAuthRelated, notes: authGuidance },
];

/**
 * Join notes from every pack whose path detector matches the numbered batch.
 * Notes are correctness-only and do not consume maintainer `guidance` budget.
 */
export function frameworkNotesForDiff(diff: string): string {
  const paths = pathsFromDiff(diff);
  if (!paths.length) return "";
  const blocks: string[] = [];
  for (const pack of frameworkPacks) {
    if (paths.some((path) => pack.match(path))) blocks.push(pack.notes);
  }
  return blocks.join(" ");
}
