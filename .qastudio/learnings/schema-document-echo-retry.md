---
id: schema-document-echo-retry
kind: invariant
status: active
confidence: medium
paths:
  - "src/core/schema-diagnostics.ts"
  - "src/core/review.ts"
  - "src/core/learnings.ts"
  - "src/core/contract.ts"
  - "src/github/learn.ts"
  - "tests/schema-diagnostics.test.ts"
source:
  pr: 30
  head: be6a960d86567140c6c8efff0de0c6b336cced19
  merged_at: 2026-12-16T19:57:51Z
summary: "Pure schema-document replies retry once; prompts ask for a filled JSON instance."
---

Review and curator prompts ask for a filled JSON instance. Schema diagnostics treat a pure schema-document reply as an echo, and the caller retries once. Keep analyze and curator on that shared detection path. Echo detection, prompt wording, and the analyze retry are tested; curator retry coverage can lag, so changes to either caller should preserve the single retry and update detection tests. A mixed schema-plus-instance payload currently skips the retry, and a copied empty example can still look valid. Those are existing detector limits, so raise them only when a diff changes detection or the prompt example.
