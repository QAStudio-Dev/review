import { test } from "node:test";
import assert from "node:assert/strict";
import { readConfig, type Finding } from "../src/core/contract.js";
import {
  describeResponseShape,
  describeRepairs,
  formatSchemaFailure,
  formatZodIssues,
  normalizeReviewResponse,
  valueKind,
} from "../src/core/schema-diagnostics.js";
import { analyze, fromDiff, prepare } from "../src/core/review.js";
import { response as reviewResponse } from "../src/core/contract.js";

const config = readConfig();
const plan = prepare(
  fromDiff(`diff --git a/a.ts b/a.ts
--- a/a.ts
+++ b/a.ts
@@ -1,1 +1,1 @@
-old
+new
`),
  config,
);

test("valueKind and shape never embed string contents", () => {
  assert.equal(valueKind("secret payload here"), "string(len=19)");
  assert.equal(valueKind(42), "number(int)");
  assert.equal(valueKind(null), "null");
  const shape = describeResponseShape({
    summary: "leaks should not appear",
    findings: [
      {
        path: "/private/path.ts",
        line: "9",
        side: "right",
        severity: "Medium",
        issue: "bug text",
        impact: "bad",
        fix: "fix it",
        note: "extra",
      },
    ],
    chatter: true,
  });
  assert.match(shape, /summary=string\(len=23\)/);
  assert.match(shape, /line=string\(len=1\)/);
  assert.match(shape, /extra=note/);
  assert.match(shape, /extraKeys=chatter/);
  assert.doesNotMatch(shape, /leaks|private|bug text|fix it/);
});

test("formatZodIssues reports codes and paths without rejected values", () => {
  const parsed = reviewResponse.safeParse({
    summary: "ok",
    findings: [
      {
        path: "a.ts",
        line: "9",
        side: "right",
        severity: "Medium",
        issue: "x",
        impact: "y",
        fix: "z",
      },
    ],
  });
  assert.equal(parsed.success, false); // pragma: allowlist secret
  if (parsed.success) return;
  const { lines } = formatZodIssues(parsed.error);
  assert.ok(lines.some((line) => line.includes("findings.0.line")));
  assert.ok(lines.every((line) => !line.includes('"9"')));
  const { message, detail } = formatSchemaFailure(
    "Invalid agent response; expected review schema",
    {
      summary: "ok",
      findings: [
        {
          path: "a.ts",
          line: "9",
          side: "right",
          severity: "Medium",
          issue: "hidden",
          impact: "y",
          fix: "z",
        },
      ],
    },
    parsed.error,
  );
  assert.match(message, /Invalid agent response/);
  assert.match(detail, /Shape:/);
  assert.doesNotMatch(detail, /hidden/);
});

test("normalize strips extras and coerces common enum/type drift", () => {
  const { value, repairs } = normalizeReviewResponse({
    summary: "ok",
    findings: [
      {
        path: "a.ts",
        line: "9",
        side: "right",
        severity: "Medium",
        issue: "x",
        impact: "y",
        fix: "z",
        note: "drop me",
      },
    ],
    resolved: null,
    thinking: "nope",
  });
  assert.deepEqual(value, {
    summary: "ok",
    findings: [
      {
        path: "a.ts",
        line: 9,
        side: "RIGHT",
        severity: "medium",
        issue: "x",
        impact: "y",
        fix: "z",
      },
    ],
    resolved: [],
  });
  assert.match(describeRepairs(repairs), /stripped=thinking/);
  assert.match(describeRepairs(repairs), /findings\[0\]\.note/);
  assert.match(describeRepairs(repairs), /coerced=/);
  assert.equal(reviewResponse.safeParse(value).success, true);
});

test("normalize does not rewrite findings: null into an empty clean review", () => {
  const { value } = normalizeReviewResponse({
    summary: "looks fine",
    findings: null,
  });
  assert.equal((value as { findings: unknown }).findings, null);
  assert.equal(reviewResponse.safeParse(value).success, false); // pragma: allowlist secret
});

test("analyze recovers after normalize and logs diagnostics on hard failure", async () => {
  const bug: Finding = {
    path: "a.ts",
    line: 1,
    side: "RIGHT",
    severity: "medium",
    issue: "Wrong result",
    impact: "Bad output",
    fix: "Restore",
  };
  const errors: string[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => {
    errors.push(args.map(String).join(" "));
  };
  try {
    const recovered = await analyze(plan, config, async () => ({
      summary: "Recoverable",
      findings: [
        { ...bug, line: "1", side: "right", severity: "Medium", note: 1 },
      ],
      thinking: true,
    }));
    assert.equal(recovered.findings[0]?.issue, "Wrong result");
    assert.ok(
      errors.some((line) =>
        line.includes("Recovered review schema after normalize"),
      ),
    );

    errors.length = 0;
    await assert.rejects(
      analyze(plan, config, async () => ({ summary: "still broken" })),
      /Invalid agent response after normalize/,
    );
    assert.ok(errors.some((line) => line.includes("Shape:")));
    assert.ok(errors.some((line) => line.includes("findings=missing")));

    errors.length = 0;
    await assert.rejects(
      analyze(plan, config, async () => ({
        summary: "null findings must not become a clean review",
        findings: null,
      })),
      /Invalid agent response after normalize/,
    );
    assert.ok(errors.some((line) => /findings=null/.test(line)));
  } finally {
    console.error = original;
  }
});
