---
id: live-cli-evals-diff-only
kind: invariant
status: active
confidence: medium
paths:
  - "CONTRIBUTING.md"
source:
  pr: 43
  head: 2264725e4059a70a7d7b98dc77899c6ea04a60e2
  merged_at: 2026-12-23T18:23:32Z
summary: "Live CLI evals stay diff-only."
---

Contributor notes keep live CLI evals diff-only. The tax-dropped fixture also needs unchanged src/tax.ts on the base. Future eval or contributor-doc changes should not expand those live CLI evals beyond the diff.
