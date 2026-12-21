import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mergeSummaries,
  readConfig,
  type Finding,
} from "../src/core/contract.js";
import {
  analyze,
  fromDiff,
  prepare,
  validateReport,
} from "../src/core/review.js";
import { summaryFixture } from "./summary-fixture.js";

const config = readConfig();
const diff = `diff --git a/old.ts b/new.ts
rename from old.ts
rename to new.ts
--- a/old.ts
+++ b/new.ts
@@ -10,2 +9,2 @@
-old
+new
 context
`;
const plan = prepare(fromDiff(diff), config);
const bug: Finding = {
  path: "new.ts",
  line: 9,
  side: "RIGHT",
  severity: "medium",
  issue: "Wrong result",
  impact: "Bad output",
  fix: "Restore",
};
const mock =
  (...findings: Finding[]) =>
  async () => ({ summary: summaryFixture(), findings });

test("maps rename, left/right and context; isolates unverified findings", async () => {
  const del: Finding = { ...bug, side: "LEFT", line: 10 };
  const context = { ...bug, line: 10 };
  const report = await analyze(plan, config, mock(bug, del, context));
  assert.deepEqual(report.findings, [bug, del]);
  assert.deepEqual(report.unplaced, [context]);
  assert.throws(() =>
    validateReport({ ...report, findings: [context] }, plan, config),
  );
});

test("prioritizes before limiting and deduplicates repeated comments", async () => {
  const high: Finding = { ...bug, severity: "high" };
  const result = await analyze(
    plan,
    config,
    mock(bug, high, { ...bug, issue: "Nit", severity: "low" }),
  );
  assert.deepEqual(result.findings, [high]);
  const one = await analyze(
    plan,
    { ...config, maxComments: 1 },
    mock(bug, { ...high, issue: "Urgent" }),
  );
  assert.equal(one.findings[0].issue, "Urgent");
});

test("merges batch summaries with category dedupe", () => {
  const merged = mergeSummaries([
    summaryFixture("Adds cache", {
      changes: [{ category: "feature", text: "Adds cache" }],
      tests: "Adds unit tests.",
      residualRisk: "Cache invalidation.",
    }),
    summaryFixture("Adds cache", {
      changes: [
        { category: "feature", text: "Adds cache" },
        { category: "performance", text: "Cuts latency" },
      ],
      tests: "Adds unit tests.",
      residualRisk: "Race on warm path.",
    }),
  ]);
  assert.deepEqual(merged.changes, [
    { category: "feature", text: "Adds cache" },
    { category: "performance", text: "Cuts latency" },
  ]);
  assert.equal(merged.tests, "Adds unit tests.");
  assert.equal(merged.residualRisk, "Cache invalidation. Race on warm path.");
});

test("invalid responses, failed batches and unknown config fail closed", async () => {
  await assert.rejects(
    analyze(plan, config, async () => ({ summary: "OK" })),
    /Invalid agent response after normalize/,
  );
  await assert.rejects(
    analyze(plan, config, async () => {
      throw Error("timeout");
    }),
    /timeout/,
  );
  assert.throws(() => readConfig("adapter: shell"));
  assert.throws(() => readConfig("maxRequests: 300"));
});

test("filters binaries, generated paths and maintainer exclusions without calling provider", async () => {
  const files = ["dist/index.js", ".env", "yarn.lock", "foo.lock", "image"].map(
    (path) => ({
      path,
      chunks: path === "image" ? [] : fromDiff(diff)[0].chunks,
    }),
  );
  const filtered = prepare(files, readConfig("ignore: ['*.lock']"));
  // dist/.env/locks are intentional ignores; empty-chunk "image" is a real gap.
  assert.equal(filtered.coverage.ignoredFiles, 4);
  assert.equal(filtered.coverage.skippedFiles, 1);
  await analyze(filtered, config, async () => assert.fail());
});

test("whole-hunk splitting respects bytes and max requests", () => {
  const files = fromDiff(diff.replace("+new", "+" + "z".repeat(25000)));
  const big = prepare([...files, ...files, ...files], {
    ...config,
    maxRequests: 2,
  });
  assert.equal(big.batches.length, 2);
  assert.equal(big.coverage.skippedHunks, 1);
  assert.equal(
    prepare(files, { ...config, maxInputBytes: 1024 }).coverage.requests,
    0,
  );
});

test("publish accepts findings on diff lines the model budget skipped", async () => {
  const skippedDiff = `diff --git a/claim.ts b/claim.ts
--- a/claim.ts
+++ b/claim.ts
@@ -100,2 +100,3 @@
 context
+await claim()
 later
`.replace("+await claim()", "+" + "z".repeat(2000));
  const incremental = prepare(fromDiff(skippedDiff), config);
  const full = prepare(fromDiff(skippedDiff), {
    ...config,
    maxInputBytes: 1024,
  });
  const placed: Finding = {
    ...bug,
    path: "claim.ts",
    line: 101,
  };
  assert.equal(full.coverage.skippedHunks, 1);
  assert.equal(full.batches.length, 0);
  assert.equal(
    full.batches.some((batch) =>
      batch.anchors.has(JSON.stringify(["claim.ts", "RIGHT", 101])),
    ),
    false,
  );
  assert.ok(full.anchors.has(JSON.stringify(["claim.ts", "RIGHT", 101])));

  const report = await analyze(incremental, config, mock(placed));
  assert.deepEqual(report.findings, [placed]);
  assert.deepEqual(validateReport(report, full, config).findings, [placed]);
  assert.throws(() =>
    validateReport(
      { ...report, findings: [{ ...placed, line: 100 }] },
      full,
      config,
    ),
  );
});

test("carry-forward does not place a new finding the reviewed batch missed", async () => {
  const reviewed = `diff --git a/reviewed.ts b/reviewed.ts
--- a/reviewed.ts
+++ b/reviewed.ts
@@ -1,1 +1,2 @@
 keep
+added
`;
  const skippedDiff = `diff --git a/claim.ts b/claim.ts
--- a/claim.ts
+++ b/claim.ts
@@ -100,2 +100,3 @@
 context
+await claim()
 later
`.replace("+await claim()", "+" + "z".repeat(2000));
  const incremental = prepare(fromDiff(reviewed), config);
  const full = prepare([...fromDiff(reviewed), ...fromDiff(skippedDiff)], {
    ...config,
    maxInputBytes: 1024,
  });
  const fresh: Finding = {
    ...bug,
    path: "claim.ts",
    line: 101,
  };
  const prior: Finding = {
    ...bug,
    path: "reviewed.ts",
    line: 2,
    issue: "Earlier issue",
  };
  assert.equal(incremental.batches.length, 1);
  assert.ok(full.anchors.has(JSON.stringify(["claim.ts", "RIGHT", 101])));
  assert.equal(
    incremental.batches.some((batch) =>
      batch.anchors.has(JSON.stringify(["claim.ts", "RIGHT", 101])),
    ),
    false,
  );

  const report = await analyze(incremental, config, mock(fresh), undefined, {
    prior: [prior],
    publishPlan: full,
  });
  assert.deepEqual(report.findings, [prior]);
  assert.deepEqual(report.unplaced, [fresh]);
  assert.deepEqual(validateReport(report, full, config).unplaced, [fresh]);
});

test("carry-forward keeps a restated prior finding placed", async () => {
  const latest = `diff --git a/other.ts b/other.ts
--- a/other.ts
+++ b/other.ts
@@ -1,1 +1,2 @@
 keep
+added
`;
  const incremental = prepare(fromDiff(latest), config);
  assert.equal(
    incremental.batches.some((batch) =>
      batch.anchors.has(JSON.stringify(["new.ts", "RIGHT", 9])),
    ),
    false,
  );
  assert.ok(plan.anchors.has(JSON.stringify(["new.ts", "RIGHT", 9])));

  const report = await analyze(incremental, config, mock(bug), undefined, {
    prior: [bug],
    publishPlan: plan,
  });
  assert.deepEqual(report.findings, [bug]);
  assert.deepEqual(report.unplaced, []);
});
