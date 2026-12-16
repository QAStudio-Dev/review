import { test } from "node:test";
import assert from "node:assert/strict";
import type { Finding } from "../src/core/contract.js";
import {
  assessMergeConfidence,
  formatMergeConfidence,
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
  assert.match(formatMergeConfidence(c), /looking merge-ready/);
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
  assert.match(formatMergeConfidence(c), /High risk/);
  assert.match(formatMergeConfidence(c), /Resolve the reported findings/);
});

test("medium findings raise risk and ask to resolve before merge", () => {
  const c = assessMergeConfidence({
    findings: [medium],
    unplaced: [low],
    coverage: complete,
  });
  assert.equal(c.risk, "medium");
  assert.equal(c.readiness, "resolve_before_merge");
});

test("incomplete coverage is never clear-to-merge", () => {
  const c = assessMergeConfidence({
    findings: [],
    unplaced: [],
    coverage: { requests: 1, skippedFiles: 2, skippedHunks: 0 },
  });
  assert.equal(c.risk, "medium");
  assert.equal(c.readiness, "incomplete");
  assert.match(formatMergeConfidence(c), /incomplete/);
});
