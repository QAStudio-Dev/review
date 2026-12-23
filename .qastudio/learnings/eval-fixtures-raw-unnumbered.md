---
id: eval-fixtures-raw-unnumbered
kind: invariant
status: active
confidence: medium
paths:
  - "CONTRIBUTING.md"
  - "docs/release.md"
source:
  pr: 43
  head: 2264725e4059a70a7d7b98dc77899c6ea04a60e2
  merged_at: 2026-12-23T18:23:32Z
summary: "Cross-file eval fixtures are raw unnumbered diffs."
---

Eval guidance treats cross-file fixtures as raw unnumbered diffs. prepare() adds line numbers. Future fixture or eval diffs should keep fixtures unnumbered rather than baking line numbers into the stored diff.
