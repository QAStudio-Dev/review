import { test } from "node:test";
import assert from "node:assert/strict";
import {
  coverageLine,
  findingComment,
  formatReviewBody,
  plain,
  progressBar,
  reviewHeadline,
  reviewStatus,
} from "../src/github/presentation.js";

test("escapes model text so markdown and mentions stay inert", () => {
  assert.match(plain("see @admin and **boom**"), /@\u200badmin/);
  assert.match(plain("see @admin and **boom**"), /\\\*\\\*/);
});

test("finding comments use severity color and clear sections", () => {
  const body = findingComment({
    path: "price.ts",
    line: 3,
    side: "RIGHT",
    severity: "medium",
    issue: "Zero discount replaced",
    impact: "Customers get 10% off by accident.",
    fix: "Use nullish coalescing.",
  });
  assert.match(body, /🟠 Medium/);
  assert.match(body, /Why it matters/);
  assert.match(body, /Suggested fix/);
});

test("review body is warmer than a bare status line", () => {
  const body = formatReviewBody({
    summary: "Touches pricing.",
    findings: [
      {
        path: "price.ts",
        line: 3,
        side: "RIGHT",
        severity: "high",
        issue: "Bug",
        impact: "Bad",
        fix: "Fix",
      },
    ],
    unplaced: [],
    coverage: {
      files: 2,
      skippedFiles: 1,
      skippedHunks: 0,
      requests: 1,
    },
    dataMarker: "<!-- data -->",
  });
  assert.match(body, /Partial pass/);
  assert.match(body, /1 thing to double-check/);
  assert.match(body, /Advisory only/);
  assert.match(
    coverageLine({ files: 1, skippedFiles: 0, skippedHunks: 0, requests: 1 }),
    /1\*\* file/,
  );
  assert.equal(
    reviewStatus({ requests: 0, skippedFiles: 0, skippedHunks: 0 }),
    "Nothing to chew on",
  );
  assert.match(reviewHeadline("Advisory review", 0), /looking clean/);
  assert.match(progressBar(50), /50%/);
});
