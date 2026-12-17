import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ProgressHeartbeat,
  formatProgressBody,
  isProgressCommentBody,
  progressMarker,
  progressMarkerPrefix,
} from "../src/github/progress.js";
import {
  QA_STUDIO_WORDMARK_ON_DARK_URL,
  QA_STUDIO_WORDMARK_URL,
  QA_STUDIO_SITE_URL,
  loadingIndicator,
} from "../src/github/presentation.js";

const head = "a".repeat(40);

test("loading indicator embeds theme-aware progress SVGs", () => {
  const a = loadingIndicator(0);
  assert.match(a, /qa-progress-bar-light\.svg/);
  assert.match(a, /qa-progress-bar-dark\.svg/);
  assert.match(a, /prefers-color-scheme: dark/);
  assert.match(a, /<picture>/);
  assert.match(a, /<img /);
  assert.doesNotMatch(a, /%/);
});

test("progress marker prefix matches across head SHAs", () => {
  const a = progressMarker("a".repeat(40));
  const b = progressMarker("b".repeat(40));
  assert.notEqual(a, b);
  assert.ok(a.startsWith(progressMarkerPrefix));
  assert.ok(isProgressCommentBody(a));
  assert.ok(isProgressCommentBody(b));
  assert.equal(isProgressCommentBody("unrelated"), false); // pragma: allowlist secret
});

test("formats sticky progress bodies with marker and phases", () => {
  const loading = formatProgressBody({ head, phase: "loading", files: 3 });
  assert.match(loading, /Code review · Gathering the diff/);
  assert.match(loading, /qa-progress-bar-light\.svg/);
  assert.match(loading, /qa-progress-bar-dark\.svg/);
  assert.match(loading, /prefers-color-scheme: dark/);
  assert.match(loading, /\[!NOTE\]/);
  assert.match(loading, new RegExp(QA_STUDIO_WORDMARK_URL.replace(/\./g, "\\.")));
  assert.match(
    loading,
    new RegExp(QA_STUDIO_WORDMARK_ON_DARK_URL.replace(/\./g, "\\.")),
  );
  assert.match(loading, /prefers-color-scheme: dark/);
  assert.match(loading, new RegExp(QA_STUDIO_SITE_URL.replace(/\./g, "\\.")));
  assert.doesNotMatch(loading, /\*\*\d+%\*\*/);
  assert.match(loading, new RegExp(progressMarker(head)));

  const single = formatProgressBody({
    head,
    phase: "batch",
    index: 1,
    total: 1,
    files: 3,
  });
  assert.match(single, /Reviewing the changes/);
  assert.doesNotMatch(single, /batch/i);
  assert.doesNotMatch(single, /1 of 1/);

  const batch = formatProgressBody({
    head,
    phase: "batch",
    index: 2,
    total: 4,
    elapsedMs: 80000,
    files: 3,
    skippedHunks: 1,
  });
  assert.match(batch, /Reviewing changes · 2 of 4/);
  assert.match(batch, /1m 20s/);
  assert.match(batch, /Reviewing 3 files/);
  assert.match(batch, /1 large section skipped/);
  assert.match(batch, /qa-progress-bar-light\.svg/);

  const failed = formatProgressBody({ head, phase: "failed" });
  assert.match(failed, /Hit a snag/);
  assert.match(failed, /\[!CAUTION\]/);
  assert.doesNotMatch(failed, /qa-progress-bar/);

  const validate = formatProgressBody({ head, phase: "validate" });
  assert.match(validate, /Checking the findings/);
  const publish = formatProgressBody({ head, phase: "publish" });
  assert.match(publish, /Posting the review/);
});

test("heartbeat invokes tick and can be stopped", async () => {
  let ticks = 0;
  const hb = new ProgressHeartbeat(async () => {
    ticks++;
  }, 20);
  hb.start();
  await new Promise((r) => setTimeout(r, 55));
  hb.stop();
  assert.ok(ticks >= 1);
  const after = ticks;
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(ticks, after);
});
