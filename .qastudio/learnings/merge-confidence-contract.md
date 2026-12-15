---
id: merge-confidence-contract
kind: invariant
status: active
confidence: medium
paths:
  - ".qastudio/learnings/merge-confidence-contract.md"
source:
  pr: 13
  head: e0947b5c84c61b14203562e7a3067377488f0950
  merged_at: 2026-12-15T21:14:52Z
summary: "Risk is the max severity of placed and unplaced findings; incomplete coverage floors low to medium; the review event stays informational."
---

Preserve this merge-confidence contract. Risk is the highest severity among placed and unplaced findings. Incomplete coverage floors a low score to medium and sets readiness to incomplete. Any finding sets resolve-before-merge; medium and high inline comments are labeled resolve-before-merge. A complete review with no findings is low risk and clear. Store the score on the review body and the published payload. Keep the GitHub review event informational so confidence does not gate merge.
