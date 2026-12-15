---
id: merge-confidence-contract
kind: invariant
status: active
confidence: medium
paths:
  - "src/github/merge-confidence.ts"
  - "src/github/presentation.ts"
  - "src/github/review.ts"
  - "tests/merge-confidence.test.ts"
  - "tests/presentation.test.ts"
source:
  pr: 12
  head: a20a43504cc6ba4451c20fb0021f1e6f842ac1a2
  merged_at: 2026-12-15T21:07:38Z
summary: "Merge confidence uses highest severity, floors incomplete coverage, and stays non-gating."
---

Risk is the highest severity across placed and unplaced findings. Incomplete coverage (no requests, skipped files, or skipped hunks) floors a low score to medium and sets readiness to incomplete. Any finding sets readiness to resolve-before-merge. A complete review with no findings is low risk and clear. Medium and high inline comments are labeled resolve-before-merge. Store the score on the review body and the published payload. The GitHub review event stays informational and must not approve or request changes.
