import { test } from "node:test";
import assert from "node:assert/strict";
import type { Finding } from "../src/core/contract.js";
import {
  assessMergeConfidence,
  formatVerdictAlert,
} from "../src/github/merge-confidence.js";

const high: Finding = {
  path: "a.ts",
  line: 1,
  side: "RIGHT",
  severity: "high",
  issue: "Breaks auth",
  impact: "Outage",
  fix: "Revert",
};
const medium: Finding = { ...high, severity: "medium", issue: "Scoped bug" };
const low: Finding = { ...high, severity: "low", issue: "Nit" };
const complete = { requests: 1, skippedFiles: 0, skippedHunks: 0 };

test("clear low risk when complete coverage and no findings", () => {
  const c = assessMergeConfidence({
    findings: [],
    unplaced: [],
    coverage: complete,
  });
  assert.equal(c.risk, "low");
  assert.equal(c.readiness, "clear");
  assert.match(formatVerdictAlert(c, 0), /\[!TIP\]/);
  assert.match(formatVerdictAlert(c, 0), /looks merge-ready/);
});

test("high findings are blockers to resolve before merge", () => {
  const c = assessMergeConfidence({
    findings: [high],
    unplaced: [],
    coverage: complete,
  });
  assert.equal(c.risk, "high");
  assert.equal(c.readiness, "resolve_before_merge");
  assert.equal(c.blockers, 1);
  assert.match(formatVerdictAlert(c, 1), /\[!CAUTION\]/);
  assert.match(formatVerdictAlert(c, 1), /High risk/);
  assert.match(formatVerdictAlert(c, 1), /resolve findings before merging/);
});

test("medium findings raise risk and ask to resolve before merge", () => {
  const c = assessMergeConfidence({
    findings: [medium],
    unplaced: [low],
    coverage: complete,
  });
  assert.equal(c.risk, "medium");
  assert.equal(c.readiness, "resolve_before_merge");
  assert.match(formatVerdictAlert(c, 2), /\[!WARNING\]/);
});

test("incomplete coverage is never clear-to-merge", () => {
  const c = assessMergeConfidence({
    findings: [],
    unplaced: [],
    coverage: { requests: 1, skippedFiles: 2, skippedHunks: 0 },
  });
  assert.equal(c.risk, "medium");
  assert.equal(c.readiness, "incomplete");
  assert.match(formatVerdictAlert(c, 0), /\[!IMPORTANT\]/);
  assert.match(formatVerdictAlert(c, 0), /coverage incomplete/);
});

test("intentional ignores alone are not incomplete", () => {
  // ignoredFiles is presentation-only; assessMergeConfidence only sees gap skippedFiles.
  const c = assessMergeConfidence({
    findings: [],
    unplaced: [],
    coverage: { requests: 1, skippedFiles: 0, skippedHunks: 0 },
  });
  assert.equal(c.risk, "low");
  assert.equal(c.readiness, "clear");
  assert.equal(c.incomplete, false); // pragma: allowlist secret
});

test("ignore-only PRs with zero requests are not incomplete", async () => {
  const { prepare } = await import("../src/core/review.js");
  const { readConfig } = await import("../src/core/contract.js");
  const plan = prepare(
    [{ path: "dist/out.js", chunks: [] }],
    readConfig(""),
  );
  assert.equal(plan.coverage.ignoredFiles, 1);
  assert.equal(plan.coverage.skippedFiles, 0);
  assert.equal(plan.coverage.requests, 0);
  const c = assessMergeConfidence({
    findings: [],
    unplaced: [],
    coverage: plan.coverage,
  });
  assert.equal(c.incomplete, false); // pragma: allowlist secret
  assert.equal(c.risk, "low");
  assert.equal(c.readiness, "clear");
});
