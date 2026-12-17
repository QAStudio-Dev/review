---
id: dotted-risk-path-prefixes
kind: pattern
status: active
confidence: medium
paths:
  - "src/core/risk.ts"
  - "tests/risk.test.ts"
source:
  pr: 33
  head: b11e76dece088a22f68830a227c592dbad4de3ac
  merged_at: 2026-12-17T17:34:12Z
summary: "Dotted risk-name checks also match similarly prefixed paths."
---

Scoring that raises reporter, mcp, and mcp-server files to 70 or higher also matches similarly prefixed paths such as reporter.test.ts and mcp.config.ts. On risk-path diffs, treat that prefix overlap as a known property of the dotted-name checks and judge whether a new rule is meant to be exact or prefix-based.
