import { test } from "node:test";
import assert from "node:assert/strict";
import {
  QA_STUDIO_WORDMARK_ON_DARK_URL,
  QA_STUDIO_WORDMARK_URL,
  brandHeader,
  codeSpan,
  coverageLine,
  coverageSection,
  findingComment,
  fitReviewBody,
  formatChangelog,
  formatReviewBody,
  plain,
  loadingIndicator,
  reviewHeadline,
  reviewStatus,
} from "../src/github/presentation.js";
import { summaryFixture } from "./summary-fixture.js";

test("brand header uses the full wordmark with GitHub color scheme", () => {
  const header = brandHeader();
  assert.match(header, /<picture>/);
  assert.match(header, /prefers-color-scheme: dark/);
  assert.match(header, /qa-studio-wordmark/);
  assert.match(
    header,
    new RegExp(QA_STUDIO_WORDMARK_URL.replace(/\./g, "\\.")),
  );
  assert.match(
    header,
    new RegExp(QA_STUDIO_WORDMARK_ON_DARK_URL.replace(/\./g, "\\.")),
  );
  assert.match(header, /alt="QA Studio"/);
});

test("escapes model text so markdown and mentions stay inert", () => {
  assert.match(plain("see @admin and **boom**"), /@\u200badmin/);
  assert.match(plain("see @admin and **boom**"), /\\\*\\\*/);
});

test("code spans keep path punctuation without markdown escapes", () => {
  assert.equal(codeSpan("price.ts"), "`price.ts`");
  assert.equal(codeSpan("a`b"), "`` a`b ``");
  const body = formatReviewBody({
    summary: summaryFixture("x"),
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
  assert.match(body, /Unverified/);
  assert.match(body, /`price\.ts`:3/);
  assert.doesNotMatch(body, /price\\\.ts/);
  assert.match(body, /\[!NOTE\]/);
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

test("formatChangelog renders categorized bullets without escaping markers", () => {
  const markdown = formatChangelog(
    summaryFixture("Touches pricing", {
      changes: [
        { category: "feature", text: "Adds pricing preview" },
        { category: "bugfix", text: "Fixes @admin mention leak" },
        { category: "performance", text: "Caches discount lookup" },
      ],
      tests: "Tests cover the discount helper.",
      residualRisk: "Config defaults.",
    }),
  );
  assert.match(markdown, /\*\*New features\*\*\n- Adds pricing preview/);
  assert.match(
    markdown,
    /\*\*Bug fixes\*\*\n- Fixes @\u200badmin mention leak/,
  );
  assert.match(markdown, /\*\*Performance\*\*\n- Caches discount lookup/);
  assert.match(
    markdown,
    /\*\*Tests\*\*\n- Tests cover the discount helper\\\./,
  );
  assert.match(markdown, /\*\*Residual risk\*\*\n- Config defaults\\\./);
  assert.doesNotMatch(markdown, /\\-/);
});

test("ignored-only paths are Advisory, not Partial, with plain skipped list", () => {
  const body = formatReviewBody({
    summary: summaryFixture("Touches pricing", {
      changes: [{ category: "other", text: "Touches pricing" }],
      tests: "Tests cover the discount helper.",
      residualRisk: "Config defaults.",
    }),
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
      ignoredFiles: 1,
      skippedFiles: 0,
      skippedHunks: 0,
      requests: 1,
      skipped: [{ path: "dist/action.mjs", reason: "ignored" }],
    },
    dataMarker: "<!-- data -->",
  });
  assert.doesNotMatch(body, /Partial coverage/);
  assert.match(body, /Code review · 1 finding/);
  assert.match(body, /\[!CAUTION\]/);
  assert.match(body, /\| Reviewed \| Skipped \| Findings \|/);
  assert.match(body, /### What changed/);
  assert.match(body, /\*\*Other\*\*\n- Touches pricing/);
  assert.match(body, /Skipped files \(1\)/);
  assert.match(body, /dist\/action\.mjs/);
  assert.doesNotMatch(body, /marks coverage incomplete/);
  assert.doesNotMatch(body, /skim skipped paths/);
  assert.doesNotMatch(body, /How to read this/);
  assert.match(body, /High risk/);
  assert.match(body, /Advisory only/);
  assert.match(body, /not a GitHub approval/);
  assert.match(body, new RegExp(QA_STUDIO_WORDMARK_URL.replace(/\./g, "\\.")));
  assert.match(
    body,
    new RegExp(QA_STUDIO_WORDMARK_ON_DARK_URL.replace(/\./g, "\\.")),
  );
  assert.match(body, /prefers-color-scheme: dark/);
  assert.match(
    coverageLine({ files: 1, skippedFiles: 0, skippedHunks: 0, requests: 1 }),
    /1\*\* file/,
  );
  assert.match(
    coverageSection({
      files: 2,
      skippedFiles: 1,
      skippedHunks: 0,
      requests: 1,
      skipped: [{ path: "spinner.gif", reason: "no_patch" }],
    }),
    /no text patch/,
  );
  // Truncation sentinel count covers all omitted compare files — no "+more" footnote.
  const truncated = coverageSection({
    files: 20,
    ignoredFiles: 1,
    skippedFiles: 4,
    skippedHunks: 0,
    requests: 1,
    skipped: [
      { path: "dist/a.mjs", reason: "ignored" },
      {
        path: "(4 more files not returned by GitHub compare)",
        reason: "truncated",
        count: 4,
      },
    ],
  });
  assert.match(truncated, /4 more files not returned/);
  assert.doesNotMatch(truncated, /\+more not listed/);

  assert.equal(
    reviewStatus({ requests: 0, skippedFiles: 0, skippedHunks: 0 }),
    "Nothing to review",
  );
  assert.equal(
    reviewStatus({
      requests: 1,
      skippedFiles: 0,
      skippedHunks: 0,
      ignoredFiles: 3,
    }),
    "Advisory",
  );
  assert.equal(
    reviewStatus({ requests: 1, skippedFiles: 1, skippedHunks: 0 }),
    "Partial coverage",
  );
  assert.match(reviewHeadline("Advisory", 0), /looking clean/);
  assert.doesNotMatch(reviewHeadline("Advisory", 0), /Advisory/);
  assert.match(loadingIndicator(0), /qa-progress-bar-light\.svg/);
  assert.match(loadingIndicator(0), /qa-progress-bar-dark\.svg/);
  assert.match(loadingIndicator(0), /prefers-color-scheme: dark/);
  assert.match(loadingIndicator(0), /<picture>/);
  assert.doesNotMatch(loadingIndicator(0), /%/);

  const clean = formatReviewBody({
    summary: summaryFixture("Safe rename", {
      changes: [{ category: "refactor", text: "Safe rename" }],
      tests: "Tests unchanged.",
      residualRisk: "Low residual risk.",
    }),
    findings: [],
    unplaced: [],
    coverage: {
      files: 4,
      ignoredFiles: 3,
      skippedFiles: 0,
      skippedHunks: 0,
      requests: 1,
      skipped: [
        { path: "dist/a.mjs", reason: "ignored" },
        { path: "dist/b.mjs", reason: "ignored" },
        { path: "dist/c.mjs", reason: "ignored" },
      ],
    },
    dataMarker: "<!-- data -->",
  });
  assert.match(clean, /Code review · looking clean/);
  assert.doesNotMatch(clean, /Partial coverage/);
  assert.match(clean, /\[!TIP\]/);
  assert.match(clean, /Low risk/);
  assert.match(clean, /looks merge-ready/);
  assert.match(clean, /Skipped files \(3\)/);
  assert.doesNotMatch(clean, /skim skipped/);
});

test("true coverage gaps still mark Partial", () => {
  const body = formatReviewBody({
    summary: summaryFixture("Partial read of a large diff."),
    findings: [],
    unplaced: [],
    coverage: {
      files: 3,
      ignoredFiles: 0,
      skippedFiles: 1,
      skippedHunks: 2,
      requests: 1,
      skipped: [{ path: "big.bin", reason: "no_patch" }],
    },
    dataMarker: "<!-- data -->",
  });
  assert.match(body, /Partial coverage — looking clean/);
  assert.match(body, /\[!IMPORTANT\]/);
  assert.match(body, /coverage incomplete/);
  assert.match(body, /2.*large section/);
});

test("truncates display text without dropping the review data marker", () => {
  const marker = `<!-- qa-studio-review-data:${"A".repeat(200)} -->`;
  const body = `${"visible ".repeat(9000)}\n\n${marker}`;
  const fitted = fitReviewBody(body, marker, 60000);
  assert.equal(fitted.spilled, false); // pragma: allowlist secret
  assert.ok(fitted.body.length <= 60000);
  assert.ok(fitted.body.endsWith(marker));
  const overflow = `<!-- qa-studio-review-data:${"B".repeat(60000)} -->`;
  const spilled = fitReviewBody(`${"visible"}\n\n${overflow}`, overflow, 60000);
  assert.equal(spilled.spilled, true);
  assert.doesNotMatch(spilled.body, /qa-studio-review-data:/);
});
