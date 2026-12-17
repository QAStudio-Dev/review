import { test } from "node:test";
import assert from "node:assert/strict";
import {
  formatPullContext,
  issueNumbersFromText,
  MAX_CONTEXT_BYTES,
} from "../src/core/context.js";

test("parses same-repo issue numbers in order without duplicates", () => {
  assert.deepEqual(
    issueNumbersFromText(["Fix #12 and #12 again", "Also see #3 and owner/repo#9"]),
    [12, 3],
  );
  assert.deepEqual(issueNumbersFromText(["no refs here"]), []);
});

test("parses same-repository issue URLs", () => {
  assert.deepEqual(
    issueNumbersFromText(
      ["Fixes https://github.com/QAStudio-Dev/review/issues/42 and #7"],
      { repository: "QAStudio-Dev/review" },
    ),
    [42, 7],
  );
  assert.deepEqual(
    issueNumbersFromText(
      ["See https://github.com/other/repo/issues/99"],
      { repository: "QAStudio-Dev/review" },
    ),
    [],
  );
});

test("preserves left-to-right order when mixing hash refs and issue URLs", () => {
  assert.deepEqual(
    issueNumbersFromText(
      ["#7 https://github.com/QAStudio-Dev/review/issues/42"],
      { repository: "QAStudio-Dev/review" },
    ),
    [7, 42],
  );
});

test("formatPullContext includes title body and linked issues", () => {
  const text = formatPullContext(
    { title: "Fix auth", body: "Closes #7\n\nMore detail." },
    [
      {
        number: 7,
        title: "CSRF missing",
        body: "Session cookie mutations skip CSRF.",
        state: "open",
      },
    ],
  );
  assert.match(text, /PR title: Fix auth/);
  assert.match(text, /PR description:/);
  assert.match(text, /Linked issue #7 \(open\): CSRF missing/);
  assert.match(text, /Issue #7 body:/);
});

test("formatPullContext stays within byte budget", () => {
  const text = formatPullContext(
    { title: "t".repeat(500), body: "b".repeat(20000) },
    [
      {
        number: 1,
        title: "i".repeat(500),
        body: "x".repeat(5000),
        state: "open",
      },
    ],
  );
  assert.ok(Buffer.byteLength(text) <= MAX_CONTEXT_BYTES);
});
