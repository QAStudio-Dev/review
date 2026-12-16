import { test } from "node:test";
import assert from "node:assert/strict";
import {
  classifyChanges,
  isActionTriggerPath,
  isFloatingMajorRef,
  isPinRefreshMessage,
  normalizePinRefs,
  readPinnedActionSha,
  readPinnedWorkflowRef,
  readPinnedWorkflowSha,
  rewriteActionPins,
  rewriteWorkflowPins,
} from "../scripts/refresh-pins.mjs";

const actionYaml = `
- uses: qastudio-dev/review@cfd9543725a84165580c6e77a1b3d7769fa6db61
  with:
    mode: analyze
- uses: qastudio-dev/review/.github/workflows/review.yml@88cfc5dba7f1e85933c3a5b745fe9aff7758c9fa
`;

test("rewrites action pins without touching workflow pins", () => {
  const sha = "a".repeat(40);
  const out = rewriteActionPins(actionYaml, sha);
  assert.match(out, new RegExp(`uses: qastudio-dev/review@${sha}`));
  assert.match(
    out,
    /uses: qastudio-dev\/review\/\.github\/workflows\/review\.yml@88cfc5dba7f1e85933c3a5b745fe9aff7758c9fa/,
  );
});

test("rewrites workflow pins without touching action pins", () => {
  const sha = "b".repeat(40);
  const out = rewriteWorkflowPins(actionYaml, sha);
  assert.match(
    out,
    /uses: qastudio-dev\/review@cfd9543725a84165580c6e77a1b3d7769fa6db61/,
  );
  assert.match(
    out,
    new RegExp(
      `uses: qastudio-dev/review/\\.github/workflows/review\\.yml@${sha}`,
    ),
  );
});

test("reads the action SHA pinned by the reusable workflow", () => {
  assert.equal(
    readPinnedActionSha(actionYaml),
    "cfd9543725a84165580c6e77a1b3d7769fa6db61",
  );
  assert.equal(
    readPinnedWorkflowSha(actionYaml),
    "88cfc5dba7f1e85933c3a5b745fe9aff7758c9fa",
  );
  assert.equal(
    readPinnedWorkflowRef(actionYaml),
    "88cfc5dba7f1e85933c3a5b745fe9aff7758c9fa",
  );
  assert.equal(
    readPinnedWorkflowRef(
      "uses: qastudio-dev/review/.github/workflows/review.yml@v0\n",
    ),
    "v0",
  );
  assert.equal(isFloatingMajorRef("v0"), true);
  assert.equal(isFloatingMajorRef("v0.1.2"), !1);
});

test("rewrites pins for a non-default repository slug", () => {
  const text = "uses: acme/review@cccccccccccccccccccccccccccccccccccccccc\n";
  const sha = "d".repeat(40);
  assert.match(
    rewriteActionPins(text, sha, "acme/review"),
    new RegExp(`uses: acme/review@${sha}`),
  );
});

test("classifies action content changes as a full pin dance", () => {
  const decision = classifyChanges({
    files: ["dist/action.mjs", "src/github/review.ts"],
  });
  assert.deepEqual(decision, {
    refreshAction: true,
    refreshWorkflow: true,
    reason: "action content changed",
  });
});

test("classifies pin-only reusable workflow edits as a no-op", () => {
  const before =
    "uses: qastudio-dev/review@aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\n";
  const after =
    "uses: qastudio-dev/review@bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb\n";
  const decision = classifyChanges({
    files: [".github/workflows/review.yml"],
    reviewWorkflowBefore: before,
    reviewWorkflowAfter: after,
  });
  assert.equal(decision.refreshAction, !1);
  assert.equal(decision.refreshWorkflow, !1);
});

test("classifies reusable workflow logic changes as workflow pin only", () => {
  const before = "timeout-minutes: 90\n";
  const after = "timeout-minutes: 120\n";
  const decision = classifyChanges({
    files: [".github/workflows/review.yml"],
    reviewWorkflowBefore: before,
    reviewWorkflowAfter: after,
  });
  assert.deepEqual(decision, {
    refreshAction: !1,
    refreshWorkflow: true,
    reason: "reusable workflow logic changed",
  });
});

test("recognizes pin refresh commit messages and trigger paths", () => {
  assert.equal(isPinRefreshMessage("chore(review): refresh action pins"), true);
  assert.equal(
    isPinRefreshMessage("chore(review): refresh workflow pins"),
    true,
  );
  assert.equal(isPinRefreshMessage("Add merge confidence"), !1);
  assert.equal(isActionTriggerPath("dist/action.mjs"), true);
  assert.equal(isActionTriggerPath("src/core/memory.ts"), true);
  assert.equal(isActionTriggerPath("examples/review.yml"), !1);
  assert.equal(
    normalizePinRefs(
      "uses: qastudio-dev/review@cfd9543725a84165580c6e77a1b3d7769fa6db61",
    ),
    "uses: qastudio-dev/review@PIN",
  );
});
