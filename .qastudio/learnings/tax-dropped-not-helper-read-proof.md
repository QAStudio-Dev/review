---
id: tax-dropped-not-helper-read-proof
kind: invariant
status: active
confidence: medium
paths:
  - "docs/release.md"
  - "CONTRIBUTING.md"
source:
  pr: 43
  head: 2264725e4059a70a7d7b98dc77899c6ea04a60e2
  merged_at: 2026-12-23T18:23:32Z
summary: "A correct tax-dropped finding does not prove the helper was read."
---

Release live checks no longer treat a correct tax-dropped finding as proof that the unchanged helper was read. Live Action checks still cannot prove a model read that helper; broker coverage depends on existing Action unit tests.
