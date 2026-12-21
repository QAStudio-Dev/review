import { test } from "node:test";
import assert from "node:assert/strict";
import { readConfig, type Finding } from "../src/core/contract.js";
import {
  anchorsFromPlan,
  carryForward,
  extractReviewData,
  formatPriorFindings,
  priorFindingsFromData,
} from "../src/core/memory.js";
import { fromDiff, prepare, type Report } from "../src/core/review.js";
import { reviewDataMarker } from "../src/github/client.js";
import { summaryFixture } from "./summary-fixture.js";

const config = readConfig();
const bug: Finding = {
  path: "new.ts",
  line: 9,
  side: "RIGHT",
  severity: "medium",
  issue: "Wrong result",
  impact: "Bad output",
  fix: "Restore",
};

test("formats and bounds prior findings for the prompt", () => {
  const text = formatPriorFindings([bug, { ...bug, issue: "Other" }]);
  assert.match(text, /^1\. \[medium\] new\.ts:9 RIGHT/);
  assert.match(text, /\n2\. \[medium\]/);
  assert.equal(formatPriorFindings([]), "");
});

test("extracts review data marker payloads", () => {
  const payload = Buffer.from(
    JSON.stringify({
      summary: "Earlier",
      findings: [bug],
      unplaced: [],
      mergeConfidence: { risk: "medium", readiness: "caution" },
    }),
  ).toString("base64");
  const body = `## Review\n\n${reviewDataMarker(payload)}`;
  const data = extractReviewData(body);
  assert.deepEqual(data?.summary, {
    changes: [{ category: "other", text: "Earlier" }],
    tests: "Not recorded",
    residualRisk: "Not recorded",
  });
  assert.deepEqual(priorFindingsFromData(data), [bug]);
  assert.equal(extractReviewData("no marker"), null);
});

test("extracts structured summary payloads", () => {
  const structured = summaryFixture("Structured earlier");
  const payload = Buffer.from(
    JSON.stringify({
      summary: structured,
      findings: [bug],
      unplaced: [],
      mergeConfidence: { risk: "low", readiness: "ready" },
    }),
  ).toString("base64");
  const data = extractReviewData(`## Review\n\n${reviewDataMarker(payload)}`);
  assert.deepEqual(data?.summary, structured);
});

test("coerces long legacy prose into chunked changes", () => {
  const prose = "word ".repeat(80).trim(); // ~400 chars
  const payload = Buffer.from(
    JSON.stringify({
      summary: prose,
      findings: [],
      unplaced: [],
      mergeConfidence: { risk: "low", readiness: "ready" },
    }),
  ).toString("base64");
  const data = extractReviewData(`## Review\n\n${reviewDataMarker(payload)}`);
  assert.ok(data?.summary);
  assert.ok((data?.summary?.changes.length ?? 0) >= 2);
  assert.equal(data?.summary?.tests, "Not recorded");
  assert.equal(data?.summary?.residualRisk, "Not recorded");
  assert.equal(
    data?.summary?.changes.map((c) => c.text).join(""),
    prose.slice(0, 200 * (data?.summary?.changes.length ?? 0)),
  );
});

test("carry-forward keeps open placeable priors and drops resolved or unplaceable", () => {
  const diff = `diff --git a/old.ts b/new.ts
--- a/old.ts
+++ b/new.ts
@@ -10,2 +9,2 @@
-old
+new
 context
`;
  const publishPlan = prepare(fromDiff(diff), config);
  const anchors = anchorsFromPlan(publishPlan);
  assert.ok(anchors.has(JSON.stringify(["new.ts", "RIGHT", 9])));

  const report: Report = {
    summary: summaryFixture("Incremental"),
    findings: [],
    unplaced: [],
  };
  const stillOpen = carryForward(report, [bug], [], anchors, config);
  assert.deepEqual(stillOpen.findings, [bug]);

  const fixed = carryForward(report, [bug], [1], anchors, config);
  assert.deepEqual(fixed.findings, []);

  const gone = carryForward(
    report,
    [{ ...bug, line: 99 }],
    [],
    anchors,
    config,
  );
  assert.deepEqual(gone.findings, []);
});

test("carry-forward keeps a prior finding whose hunk missed the model budget", () => {
  const diff = `diff --git a/old.ts b/new.ts
--- a/old.ts
+++ b/new.ts
@@ -10,2 +9,2 @@
-old
+new
 context
`;
  const publishPlan = prepare(
    fromDiff(diff.replace("+new", "+" + "z".repeat(2000))),
    {
      ...config,
      maxInputBytes: 1024,
    },
  );
  assert.equal(publishPlan.coverage.skippedHunks, 1);
  assert.equal(publishPlan.batches.length, 0);
  const anchors = anchorsFromPlan(publishPlan);
  assert.ok(anchors.has(JSON.stringify(["new.ts", "RIGHT", 9])));

  const kept = carryForward(
    {
      summary: summaryFixture("Incremental"),
      findings: [],
      unplaced: [],
    },
    [bug],
    [],
    anchors,
    config,
  );
  assert.deepEqual(kept.findings, [bug]);
});

test("carry-forward leaves a new unplaced finding unplaced on a budget-skipped hunk", () => {
  const diff = `diff --git a/old.ts b/new.ts
--- a/old.ts
+++ b/new.ts
@@ -10,2 +9,2 @@
-old
+new
 context
`;
  const publishPlan = prepare(
    fromDiff(diff.replace("+new", "+" + "z".repeat(2000))),
    {
      ...config,
      maxInputBytes: 1024,
    },
  );
  const anchors = anchorsFromPlan(publishPlan);
  assert.ok(anchors.has(JSON.stringify(["new.ts", "RIGHT", 9])));

  const fresh: Finding = { ...bug, issue: "New issue the model did not see" };
  const kept = carryForward(
    {
      summary: summaryFixture("Incremental"),
      findings: [],
      unplaced: [fresh],
    },
    [bug],
    [],
    anchors,
    config,
  );
  assert.deepEqual(kept.findings, [bug]);
  assert.deepEqual(kept.unplaced, [fresh]);
});
