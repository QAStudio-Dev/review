---
id: review-ignore-learnings-scope
kind: invariant
status: active
confidence: medium
paths:
  - "README.md"
  - "examples/review.yml"
source:
  pr: 44
  head: faae1a4f84ef24930c05104c369513f5df680736
  merged_at: 2026-12-23T18:22:32Z
summary: "Review ignore examples should scope to learnings paths so review.yml stays reviewable."
---

Blanket ignores such as .qastudio/ or .qastudio/** hide .qastudio/review.yml from review. Prefer a learnings-only ignore like .qastudio/learnings/**. Caller examples that still recommend ignoring all of .qastudio/ are a recurring documentation pitfall. An ignore-list entry for learnings paths does not by itself mean Action injection or agent use of those notes is off.
