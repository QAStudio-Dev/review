---
id: strip-unknown-review-markers
kind: invariant
status: active
confidence: medium
paths:
  - "src/core/review.ts"
  - "src/core/schema-diagnostics.ts"
  - "schemas/review.schema.json"
source:
  pr: 36
  head: 8078ec5a2c51f14fa7622fcb7cc4814de3a5451d
  merged_at: 2026-12-17T21:44:40Z
summary: "Unknown review-marker keys are stripped instead of rejecting the payload."
---

Extra review-marker keys, including mergeConfidence, are removed and the payload is still accepted. Stripping that key does not change risk calculation for the review event. Do not require rejection or preservation of unknown marker keys.
