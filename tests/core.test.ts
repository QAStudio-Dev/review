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
  serializeHunk,
  splitChunk,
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
  assert.throws(() => readConfig("maxRequests: 501"));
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

test("unlimited mode drops the total budget and request cap", () => {
  const added = Array.from(
    { length: 240 },
    (_, i) => `+added${i} ${"x".repeat(850)}`,
  ).join("\n");
  const files = fromDiff(
    `diff --git a/big.ts b/big.ts\n--- a/big.ts\n+++ b/big.ts\n@@ -1,0 +1,240 @@\n${added}\n`,
  );
  const limited = prepare(files, config);
  assert.ok(limited.coverage.skippedHunks >= 1);
  const unlimited = prepare(files, {
    ...config,
    maxInputBytes: 0,
    maxRequests: 0,
  });
  assert.equal(unlimited.coverage.skippedHunks, 0);
  assert.ok(
    unlimited.coverage.requests >= 5,
    `expected >= 5 batches, got ${unlimited.coverage.requests}`,
  );
  for (const batch of unlimited.batches) {
    assert.ok(Buffer.byteLength(batch.request.diff) <= 48000);
  }
});

test("unlimited mode splits oversized hunks instead of skipping them", () => {
  const added = Array.from(
    { length: 80 },
    (_, i) => `+added${i} ${"y".repeat(700)}`,
  ).join("\n");
  const files = fromDiff(
    `diff --git a/huge.ts b/huge.ts\n--- a/huge.ts\n+++ b/huge.ts\n@@ -10,1 +10,81 @@\n context\n${added}\n`,
  );
  const limited = prepare(files, config);
  assert.equal(limited.coverage.skippedHunks, 1);
  const unlimited = prepare(files, {
    ...config,
    maxInputBytes: 0,
    maxRequests: 0,
  });
  assert.equal(unlimited.coverage.skippedHunks, 0);
  assert.ok(unlimited.coverage.requests >= 2);
  for (let i = 1; i <= 80; i++) {
    assert.ok(
      unlimited.anchors.has(JSON.stringify(["huge.ts", "RIGHT", 10 + i])),
    );
  }
});

test("unlimited mode still skips single lines over the request guard", () => {
  const huge = "+" + "z".repeat(60000);
  const files = fromDiff(
    `diff --git a/gen.ts b/gen.ts\n--- a/gen.ts\n+++ b/gen.ts\n@@ -1,0 +1,1 @@\n${huge}\n`,
  );
  const unlimited = prepare(files, {
    ...config,
    maxInputBytes: 0,
    maxRequests: 0,
  });
  assert.equal(unlimited.coverage.skippedHunks, 1);
});

test("config accepts unlimited sentinels and raised ceilings", () => {
  const unlimited = readConfig(
    "maxInputBytes: 0\nmaxRequests: 0\nmaxComments: 50",
  );
  assert.equal(unlimited.maxInputBytes, 0);
  assert.equal(unlimited.maxRequests, 0);
  assert.equal(unlimited.maxComments, 50);
  assert.equal(readConfig("maxInputBytes: 10000000").maxInputBytes, 10000000);
  assert.equal(readConfig("maxRequests: 500").maxRequests, 500);
  assert.throws(() => readConfig("maxInputBytes: 10000001"));
  assert.throws(() => readConfig("maxRequests: 501"));
  assert.throws(() => readConfig("maxComments: 51"));
  assert.throws(() => readConfig("maxInputBytes: -1"));
  assert.throws(() => readConfig("maxInputBytes: 100"));
  assert.throws(() => readConfig("maxInputBytes: 1023"));
  assert.equal(readConfig("maxInputBytes: 1024").maxInputBytes, 1024);
});

test("reports with more than 20 findings validate under the raised ceiling", async () => {
  const added = Array.from({ length: 30 }, (_, i) => `+line${i}`).join("\n");
  const files = fromDiff(
    `diff --git a/many.ts b/many.ts\n--- a/many.ts\n+++ b/many.ts\n@@ -1,0 +1,30 @@\n${added}\n`,
  );
  const cfg = { ...config, maxComments: 50 };
  const manyPlan = prepare(files, cfg);
  const findings: Finding[] = Array.from({ length: 30 }, (_, i) => ({
    path: "many.ts",
    line: i + 1,
    side: "RIGHT",
    severity: "medium",
    issue: `Issue ${i}`,
    impact: "Bad output",
    fix: "Restore",
  }));
  const report = await analyze(manyPlan, cfg, async () => ({
    summary: summaryFixture(),
    findings,
  }));
  assert.equal(report.findings.length, 30);
  assert.equal(validateReport(report, manyPlan, cfg).findings.length, 30);
});

test("unlimited mode still reviews split hunks on long paths", () => {
  const added = Array.from(
    { length: 80 },
    (_, i) => `+added${i} ${"y".repeat(700)}`,
  ).join("\n");
  const path = `${"p".repeat(1003)}.ts`;
  const files = fromDiff(
    `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -10,1 +10,81 @@\n context\n${added}\n`,
  );
  const unlimited = prepare(files, {
    ...config,
    maxInputBytes: 0,
    maxRequests: 0,
  });
  assert.equal(unlimited.coverage.skippedHunks, 0);
  assert.ok(unlimited.coverage.requests >= 2);
  for (const batch of unlimited.batches) {
    assert.ok(Buffer.byteLength(batch.request.diff) <= 48000);
  }
  for (let i = 1; i <= 80; i++) {
    assert.ok(unlimited.anchors.has(JSON.stringify([path, "RIGHT", 10 + i])));
  }
});

test("unlimited input keeps a request slot for changed lines after context splits", () => {
  const context = Array.from(
    { length: 400 },
    (_, i) => ` ctx${i} ${"c".repeat(180)}`,
  ).join("\n");
  const added = Array.from({ length: 5 }, (_, i) => `+added${i}`).join("\n");
  const files = fromDiff(
    `diff --git a/ctx.ts b/ctx.ts\n--- a/ctx.ts\n+++ b/ctx.ts\n@@ -1,400 +1,405 @@\n${context}\n${added}\n`,
  );
  const plan = prepare(files, {
    ...config,
    maxInputBytes: 0,
    maxRequests: 1,
  });
  assert.equal(plan.coverage.skippedHunks, 0);
  assert.equal(plan.coverage.requests, 1);
  assert.equal(plan.batches[0]?.anchors.size, 5);
  for (let i = 1; i <= 5; i++) {
    assert.ok(
      plan.batches[0]?.anchors.has(
        JSON.stringify(["ctx.ts", "RIGHT", 400 + i]),
      ),
    );
  }
});

test("unlimited mode does not count context-only split pieces as skipped hunks", () => {
  const context = Array.from(
    { length: 400 },
    (_, i) => ` ctx${i} ${"c".repeat(180)}`,
  ).join("\n");
  const added = Array.from({ length: 5 }, (_, i) => `+added${i}`).join("\n");
  const files = fromDiff(
    `diff --git a/ctx.ts b/ctx.ts\n--- a/ctx.ts\n+++ b/ctx.ts\n@@ -1,400 +1,405 @@\n${context}\n${added}\n`,
  );
  const unlimited = prepare(files, {
    ...config,
    maxInputBytes: 0,
    maxRequests: 0,
  });
  assert.equal(unlimited.coverage.skippedHunks, 0);
  assert.ok(unlimited.coverage.requests >= 1);
  for (let i = 1; i <= 5; i++) {
    assert.ok(
      unlimited.anchors.has(JSON.stringify(["ctx.ts", "RIGHT", 400 + i])),
    );
  }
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

test("split hunks keep the serialized size of each piece under the limit", () => {
  const added = Array.from({ length: 400 }, (_, i) => `+x${i}`).join("\n");
  const path = "wide.ts";
  const chunk = fromDiff(
    `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -1,0 +1,400 @@\n${added}\n`,
  )[0]!.chunks[0]!;
  const pieces = splitChunk(chunk, 2000, path);
  assert.ok(pieces.length > 1);
  let lines = 0;
  for (const piece of pieces) {
    assert.ok(Buffer.byteLength(serializeHunk(path, piece)) <= 2000);
    lines += piece.changes.length;
  }
  assert.equal(lines, chunk.changes.length);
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
