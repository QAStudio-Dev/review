import { test } from "node:test";
import assert from "node:assert/strict";
import { prompt, readConfig } from "../src/core/contract.js";
import {
  frameworkNotesForDiff,
  isAuthRelated,
  isPrismaRelated,
  isSvelteRelated,
  pathsFromDiff,
} from "../src/core/frameworks/index.js";
import { fromDiff, prepare } from "../src/core/review.js";

const no = !!0;
const yes = !no;

test("detects Svelte and SvelteKit path shapes", () => {
  for (const path of [
    "List.svelte",
    "src/routes/+page.svelte",
    "src/routes/item/+page.server.ts",
    "src/routes/api/x/+server.ts",
    "src/routes/+layout.ts",
    "src/hooks.server.ts",
    "svelte.config.js",
  ]) {
    assert.equal(isSvelteRelated(path), yes, path);
  }
  for (const path of ["price.ts", "README.md", "src/lib/server/db.ts"]) {
    assert.equal(isSvelteRelated(path), no, path);
  }
});

test("detects Prisma and auth path shapes", () => {
  assert.equal(isPrismaRelated("prisma/schema.prisma"), yes);
  assert.equal(isPrismaRelated("prisma/migrations/20240101_init/migration.sql"), yes);
  assert.equal(isPrismaRelated("src/lib/server/db.ts"), no);
  assert.equal(isAuthRelated("src/lib/server/sessions.ts"), yes);
  assert.equal(isAuthRelated("src/lib/server/api-auth.ts"), yes);
  assert.equal(isAuthRelated("src/lib/server/api-keys.ts"), yes);
  assert.equal(isAuthRelated("src/hooks.server.ts"), yes);
  assert.equal(isAuthRelated("src/hooks.client.ts"), yes);
  assert.equal(isAuthRelated("src/lib/server/oidc/provider.ts"), yes);
  assert.equal(isAuthRelated("src/lib/server/db.ts"), no);
});

test("prompt omits Framework notes for non-Svelte diffs", () => {
  const plan = prepare(
    fromDiff(`--- a/price.ts
+++ b/price.ts
@@ -1,3 +1,3 @@
 export function discount(percent?: number) {
-  return percent ?? 10;
+  return percent || 10;
 }
`),
    readConfig(),
  );
  const text = prompt(plan.batches[0]!.request);
  assert.equal(text.includes("Framework notes:"), no);
  assert.equal(frameworkNotesForDiff(plan.batches[0]!.request.diff), "");
});

test("prompt includes Framework notes for Svelte diffs", () => {
  const plan = prepare(
    fromDiff(`--- a/List.svelte
+++ b/List.svelte
@@ -1,4 +1,4 @@
-{#each items as item (item.id)}
+{#each items as item, i (i)}
   <input bind:value={item.label} />
 {/each}
`),
    readConfig(),
  );
  const diff = plan.batches[0]!.request.diff;
  assert.deepEqual(pathsFromDiff(diff), ["List.svelte"]);
  const text = prompt(plan.batches[0]!.request);
  assert.match(text, /Framework notes:/);
  assert.match(text, /\$state/);
  assert.match(text, /throw error/);
});

test("prompt includes Framework notes for +page.server.ts", () => {
  const plan = prepare(
    fromDiff(`--- a/src/routes/item/+page.server.ts
+++ b/src/routes/item/+page.server.ts
@@ -1,3 +1,3 @@
-  throw error(404, 'Not found');
+  return { status: 404, error: 'Not found' };
`),
    readConfig(),
  );
  assert.match(prompt(plan.batches[0]!.request), /Framework notes:/);
});

test("prompt includes Prisma framework notes", () => {
  const plan = prepare(
    fromDiff(`--- a/prisma/schema.prisma
+++ b/prisma/schema.prisma
@@ -1,3 +1,4 @@
 model Project {
   id String @id
+  // reset shared db casually
 }
`),
    readConfig(),
  );
  const text = prompt(plan.batches[0]!.request);
  assert.match(text, /Framework notes:/);
  assert.match(text, /migrate reset/);
});

test("prompt includes auth framework notes", () => {
  const plan = prepare(
    fromDiff(`--- a/src/lib/server/sessions.ts
+++ b/src/lib/server/sessions.ts
@@ -1,3 +1,3 @@
 export async function requireCsrfForSession() {
-  return check();
+  return true;
 }
`),
    readConfig(),
  );
  const text = prompt(plan.batches[0]!.request);
  assert.match(text, /Framework notes:/);
  assert.match(text, /CSRF/);
});

test("prompt includes pull request context when provided", () => {
  const plan = prepare(
    fromDiff(`--- a/price.ts
+++ b/price.ts
@@ -1,3 +1,3 @@
 export function discount(percent?: number) {
-  return percent ?? 10;
+  return percent || 10;
 }
`),
    readConfig(),
    [],
    { prior: [], incremental: false }, // pragma: allowlist secret
    "PR title: Fix discount\nPR description: Closest to #42",
  );
  const text = prompt(plan.batches[0]!.request);
  assert.match(text, /Pull request context/);
  assert.match(text, /Fix discount/);
  assert.equal(plan.batches[0]!.request.context.includes("Fix discount"), yes);
});
