import { test } from "node:test";
import assert from "node:assert/strict";
import { readConfig, type Finding } from "../src/core/contract.js";
import { summaryFixture } from "./summary-fixture.js";
import {
  describeResponseShape,
  describeRepairs,
  formatSchemaFailure,
  formatZodIssues,
  looksLikeJsonSchemaEcho,
  normalizeReviewResponse,
  valueKind,
} from "../src/core/schema-diagnostics.js";
import {
  analyze,
  fromDiff,
  prepare,
  SCHEMA_ECHO_RETRY_NUDGE,
} from "../src/core/review.js";
import {
  prompt,
  schema as reviewJsonSchema,
  response as reviewResponse,
} from "../src/core/contract.js";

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
    summary: summaryFixture("ok"),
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
    summary: summaryFixture("ok"),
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

test("looksLikeJsonSchemaEcho detects schema documents, not review instances", () => {
  assert.equal(looksLikeJsonSchemaEcho(reviewJsonSchema), true);
  assert.equal(
    looksLikeJsonSchemaEcho({
      $schema: "https://json-schema.org/draft/2020-12/schema",
      type: "object",
      properties: {},
      required: ["summary"],
      additionalProperties: false, // pragma: allowlist secret
    }),
    true,
  );
  assert.equal(
    looksLikeJsonSchemaEcho({
      summary: "ok",
      findings: [],
      resolved: [],
    }),
    false, // pragma: allowlist secret
  );
  assert.equal(looksLikeJsonSchemaEcho({ summary: "only summary" }), false); // pragma: allowlist secret
  assert.equal(looksLikeJsonSchemaEcho(null), false); // pragma: allowlist secret
});

test("prompt asks for a filled instance and includes an empty-findings example", () => {
  const text = prompt(plan.batches[0]!.request);
  assert.match(text, /filled JSON instance/);
  assert.match(text, /never echo the schema document/);
  assert.match(text, /"findings":\[]/);
  assert.match(text, /"resolved":\[]/);
  assert.match(text, /summary\.changes/);
  assert.match(text, /"category":"refactor"/);
});

test("analyze retries once after JSON Schema echo then succeeds", async () => {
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
  let calls = 0;
  try {
    const report = await analyze(plan, config, async (request) => {
      calls++;
      if (calls === 1) return reviewJsonSchema;
      assert.ok(request.guidance.includes(SCHEMA_ECHO_RETRY_NUDGE));
      return {
        summary: summaryFixture("Recovered after schema echo"),
        findings: [bug],
        resolved: [],
      };
    });
    assert.equal(calls, 2);
    assert.equal(report.findings[0]?.issue, "Wrong result");
    assert.ok(
      errors.some((line) =>
        line.includes("JSON Schema instead of a review instance"),
      ),
    );
  } finally {
    console.error = original;
  }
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
      summary: summaryFixture("Recoverable"),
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
