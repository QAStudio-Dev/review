/** Paths that indicate a Svelte or SvelteKit change in the numbered patch. */
export function isSvelteRelated(path: string): boolean {
  const base = path.split(/[/\\]/).pop() ?? path;
  return (
    base.endsWith(".svelte") ||
    /^svelte\.config\./.test(base) ||
    base === "hooks.server.ts" ||
    base === "hooks.server.js" ||
    base === "hooks.client.ts" ||
    base === "hooks.client.js" ||
    /^\+page(\.|$)/.test(base) ||
    /^\+layout(\.|$)/.test(base) ||
    /^\+server\./.test(base) ||
    /^\+error\./.test(base) ||
    /^\+page\.server\./.test(base) ||
    /^\+layout\.server\./.test(base)
  );
}

/** Extract `File "…"` paths from a numbered batch diff produced by prepare(). */
export function pathsFromDiff(diff: string): string[] {
  const paths: string[] = [];
  for (const line of diff.split("\n")) {
    if (!line.startsWith("File ")) continue;
    try {
      const path = JSON.parse(line.slice(5)) as unknown;
      if (typeof path === "string" && path) paths.push(path);
    } catch {
      /* ignore malformed path headers */
    }
  }
  return paths;
}

/**
 * High-confidence Svelte 5 / SvelteKit regressions coding agents often introduce.
 * Injected only when the patch touches matching paths. Correctness only.
 */
export const svelteGuidance = [
  "Svelte 5: mutating plain load/$derived objects does not update the UI; use $state or owner-published replacements for mutable lists.",
  "Svelte 5: avoid $effect that clears loading in finally and re-enters itself; one automatic fetch per key, then Retry.",
  "Svelte 5: after invalidateAll(), if keyed children keep pagination/cache markers that leave displayed rows stale, reset those markers or refetch.",
  "Client fetches: guard with a request generation or ownership token so stale search/modal responses cannot overwrite newer UI.",
  "Pagination: if Previous/Next can show the wrong rows because fetches are skipped, fetch (or restore a valid cache) for the selected page.",
  "Svelte lists: use stable #each keys; never key editable/bindable lists by array index.",
  "SvelteKit load: throw error(status, …) or redirect(); never return { status, error } as page data.",
  "Hand-rolled modals: role=dialog, aria-modal, labelled title, and Escape to close.",
].join(" ");

export function frameworkNotesForDiff(diff: string): string {
  return pathsFromDiff(diff).some(isSvelteRelated) ? svelteGuidance : "";
}
