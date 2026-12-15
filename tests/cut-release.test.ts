import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildReleaseNotes,
  bumpPatch,
  changelogHasVersion,
  nextReleaseVersion,
  parseVersion,
  prependChangelog,
} from "../scripts/cut-release.mjs";

test("parses and bumps semver tags", () => {
  assert.deepEqual(parseVersion("v1.2.3"), {
    major: 1,
    minor: 2,
    patch: 3,
  });
  assert.equal(parseVersion("nope"), null);
  assert.deepEqual(bumpPatch({ major: 0, minor: 1, patch: 0 }), {
    major: 0,
    minor: 1,
    patch: 1,
  });
});

test("chooses the next release version from tags or package.json", () => {
  assert.equal(
    nextReleaseVersion({ tags: ["v0.1.2", "v0.1.1"], packageVersion: "0.1.0" }),
    "0.1.3",
  );
  assert.equal(
    nextReleaseVersion({ tags: [], packageVersion: "0.1.0" }),
    "0.1.0",
  );
});

test("release notes tell consumers which workflow SHA to pin", () => {
  const actionSha = "a".repeat(40);
  const workflowSha = "b".repeat(40);
  const notes = buildReleaseNotes({
    version: "0.1.1",
    actionSha,
    workflowSha,
    changes: ["Add merge confidence wording"],
  });
  assert.match(
    notes,
    new RegExp(
      `uses: qastudio-dev/review/\\.github/workflows/review\\.yml@${workflowSha}`,
    ),
  );
  assert.match(notes, new RegExp(actionSha));
  assert.match(notes, /Add merge confidence wording/);
  assert.match(notes, /Watch \*\*Releases\*\* on this repository/);
});

test("prepends changelog entries under a stable title", () => {
  const body = buildReleaseNotes({
    version: "0.1.0",
    actionSha: "a".repeat(40),
    workflowSha: "b".repeat(40),
    changes: ["Initial automated release"],
  });
  const first = prependChangelog("", {
    version: "0.1.0",
    date: "2026-03-15",
    body,
  });
  assert.match(first, /^# Changelog\n/);
  assert.match(first, /## v0\.1\.0 - 2026-03-15/);
  assert.equal(changelogHasVersion(first, "0.1.0"), true);
  assert.equal(changelogHasVersion(first, "0.1.1"), !1);
  const second = prependChangelog(first, {
    version: "0.1.1",
    date: "2026-03-16",
    body: "Pin refresh only.",
  });
  assert.ok(second.indexOf("v0.1.1") < second.indexOf("v0.1.0"));
});
