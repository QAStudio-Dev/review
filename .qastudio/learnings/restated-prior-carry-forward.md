---
id: restated-prior-carry-forward
kind: invariant
status: active
confidence: medium
paths:
  - "src/core/review.ts"
  - "src/github/review.ts"
  - "tests/core.test.ts"
source:
  pr: 39
  head: 2ba5986be9beb0188301ce970d3c5cfd6082d8b0
  merged_at: 2026-12-21T19:13:09Z
summary: "Restated still-open prior findings are omitted from unplaced so carry-forward can place them from full-diff anchors."
---

When a still-open prior finding is restated with a matching findingKey, skip it in the unplaced list. Carry-forward then places it from full-diff anchors even if the latest patch no longer includes that line. A restated prior whose findingKey no longer matches remains a new unplaced finding.
