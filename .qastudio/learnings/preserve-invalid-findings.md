---
id: preserve-invalid-findings
kind: invariant
status: active
confidence: medium
paths:
  - "src/core/review.ts"
  - "src/core/schema-diagnostics.ts"
  - "tests/core.test.ts"
  - "tests/schema-diagnostics.test.ts"
source:
  pr: 22
  head: 186cabb750a19c504f8ea78e9efb78285c6de16d
  merged_at: 2026-12-16T04:48:29Z
summary: "Leave non-array findings unchanged so schema validation rejects them."
---

normalizeReviewResponse must not rewrite findings when the value is null, undefined, or any other non-array. Coercing those values to an empty array lets review response schema parsing succeed and present a clean review with no findings, which hides a malformed model payload. Invalid findings should stay in place so parsing fails. A loose null check previously treated null and undefined the same; both must remain uncoerced. Tests should reject a null findings payload, including the analyze path that logs findings as null, and should also cover undefined, which is easy to leave untested once the null case is split out.
