import { test } from "node:test";
import assert from "node:assert/strict";
import { readConfig } from "../src/core/contract.js";
import { isHighRiskPath, orderByRisk, pathRisk } from "../src/core/risk.js";
import { fromDiff, prepare } from "../src/core/review.js";

test("scores auth schema and API paths above docs", () => {
  assert.ok(pathRisk("prisma/schema.prisma") > pathRisk("README.md"));
  assert.ok(pathRisk("src/lib/server/sessions.ts") > pathRisk("docs/guide.md"));
  assert.ok(pathRisk("src/routes/api/x/+server.ts") >= 80);
  assert.ok(pathRisk("src/api/users.ts") >= 80);
  assert.ok(pathRisk("app/api/users/route.ts") >= 80);
  assert.ok(pathRisk("src/lib/utils.ts") > pathRisk("README.md"));
  assert.equal(isHighRiskPath("prisma/schema.prisma"), true);
  assert.equal(isHighRiskPath("README.md"), false); // pragma: allowlist secret
});

test("auth risk includes hooks.client and require-csrf paths", () => {
  assert.ok(pathRisk("src/hooks.client.ts") >= 90);
  assert.ok(pathRisk("src/lib/server/require-csrf.ts") >= 90);
  assert.ok(pathRisk("src/lib/server/api-keys.ts") >= 90);
});

test("reporter api-client and mcp paths score as high-risk files or packages", () => {
  assert.ok(pathRisk("packages/api-client/src/index.ts") >= 70);
  assert.ok(pathRisk("src/reporter.ts") >= 70);
  assert.ok(pathRisk("src/mcp-server.ts") >= 70);
  assert.ok(pathRisk("src/mcp/index.ts") >= 70);
});

test("orderByRisk keeps higher-risk files first", () => {
  const ordered = orderByRisk([
    { path: "README.md" },
    { path: "prisma/schema.prisma" },
    { path: "src/lib/utils.ts" },
  ]);
  assert.deepEqual(
    ordered.map((f) => f.path),
    ["prisma/schema.prisma", "src/lib/utils.ts", "README.md"],
  );
});

test("prepare reviews high-risk hunks before low-risk when budget truncates", () => {
  const low = fromDiff(`--- a/README.md
+++ b/README.md
@@ -1,1 +1,1 @@
-old
+${"x".repeat(20000)}
`);
  const high = fromDiff(`--- a/prisma/schema.prisma
+++ b/prisma/schema.prisma
@@ -1,1 +1,1 @@
-old
+new
`);
  // One request, tiny byte budget: only the first accepted hunk fits.
  const plan = prepare(
    [...low, ...high],
    { ...readConfig(), maxRequests: 1, maxInputBytes: 4096 },
  );
  assert.equal(plan.batches.length, 1);
  assert.match(plan.batches[0]!.request.diff, /schema\.prisma/);
  assert.equal(plan.batches[0]!.request.diff.includes("README.md"), false); // pragma: allowlist secret
  assert.ok((plan.coverage.highRiskSkipped ?? 0) === 0);
  assert.ok(plan.coverage.skippedHunks >= 1);
});

test("prepare records highRiskSkipped without inventing skipped-file rows", () => {
  const huge = fromDiff(`--- a/src/lib/server/sessions.ts
+++ b/src/lib/server/sessions.ts
@@ -1,1 +1,1 @@
-old
+${"z".repeat(60000)}
`);
  const plan = prepare(huge, {
    ...readConfig(),
    maxRequests: 1,
    maxInputBytes: 4096,
  });
  assert.equal(plan.batches.length, 0);
  assert.ok((plan.coverage.highRiskSkipped ?? 0) >= 1);
  assert.equal(plan.coverage.skippedFiles, 0);
  assert.equal(plan.coverage.skipped.length, 0);
});
