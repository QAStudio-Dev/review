import { test } from "node:test";
import assert from "node:assert/strict";
import {
  codeSpan,
  coverageLine,
  findingComment,
  formatReviewBody,
  plain,
  loadingIndicator,
  reviewHeadline,
  reviewStatus,
} from "../src/github/presentation.js";

test("escapes model text so markdown and mentions stay inert", () => {
  assert.match(plain("see @admin and **boom**"), /@\u200badmin/);
  assert.match(plain("see @admin and **boom**"), /\\\*\\\*/);
});

test("code spans keep path punctuation without markdown escapes", () => {
  assert.equal(codeSpan("price.ts"), "`price.ts`");
  assert.equal(codeSpan("a`b"), "`` a`b ``");
  const body = formatReviewBody({
    summary: "x",
    findings: [],
    unplaced: [
      {
        path: "price.ts",
        line: 3,
        side: "RIGHT",
        severity: "low",
        issue: "Maybe",
        impact: "Small",
        fix: "Check",
      },
    ],
    coverage: { files: 1, skippedFiles: 0, skippedHunks: 0, requests: 1 },
    dataMarker: "<!-- data -->",
  });
  assert.match(body, /\*\*Unverified:\*\* `price\.ts`:3/);
  assert.doesNotMatch(body, /price\\\.ts/);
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
  assert.match(body, /🟠 Medium · resolve before merge/);
  assert.match(body, /Why it matters/);
  assert.match(body, /Suggested fix/);
});

test("review body includes merge confidence and stays advisory", () => {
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
  assert.match(body, /Merge confidence/);
  assert.match(body, /High risk/);
  assert.match(body, /incomplete/);
  assert.match(body, /Advisory only/);
  assert.match(body, /not a GitHub approval/);
  assert.match(
    coverageLine({ files: 1, skippedFiles: 0, skippedHunks: 0, requests: 1 }),
    /1\*\* file/,
  );
  assert.equal(
    reviewStatus({ requests: 0, skippedFiles: 0, skippedHunks: 0 }),
    "Nothing to chew on",
  );
  assert.match(reviewHeadline("Advisory review", 0), /looking clean/);
  assert.match(loadingIndicator(0), /progress-spinner\.gif/);
  assert.doesNotMatch(loadingIndicator(0), /%/);

  const clean = formatReviewBody({
    summary: "Safe rename.",
    findings: [],
    unplaced: [],
    coverage: { files: 1, skippedFiles: 0, skippedHunks: 0, requests: 1 },
    dataMarker: "<!-- data -->",
  });
  assert.match(clean, /Low risk/);
  assert.match(clean, /looking merge-ready/);
});
