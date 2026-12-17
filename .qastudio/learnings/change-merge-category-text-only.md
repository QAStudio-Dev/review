---
id: change-merge-category-text-only
kind: invariant
status: active
confidence: medium
paths:
  - "src/core/memory.ts"
  - "src/github/learn.ts"
  - "tests/memory.test.ts"
  - "tests/learnings.test.ts"
source:
  pr: 36
  head: 8078ec5a2c51f14fa7622fcb7cc4814de3a5451d
  merged_at: 2026-12-17T21:44:40Z
summary: "Merging or coercing change items copies only category and text."
---

When change items are merged or coerced, only category and text are kept. Other fields on the incoming item are not preserved. Do not treat those omitted fields as accidental data loss.
