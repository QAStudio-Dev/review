---
id: legacy-summary-chunk-cap
kind: false_positive
status: active
confidence: medium
paths:
  - "src/core/memory.ts"
  - "tests/memory.test.ts"
source:
  pr: 36
  head: 8078ec5a2c51f14fa7622fcb7cc4814de3a5451d
  merged_at: 2026-12-17T21:44:40Z
summary: "Legacy summaries chunk to twelve 200-character items; mid-word splits and further drops are intended."
---

Coercing a legacy string summary produces at most twelve change items of 200 characters. Breaks may fall mid-word, and text past the twelfth chunk is dropped with no error. Long-prose chunking is covered by tests. Do not flag mid-word splits or that silent cap as defects.
