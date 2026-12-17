---
id: linked-issue-fetch-optional
kind: invariant
status: active
confidence: high
paths:
  - "src/github/client.ts"
  - ".github/workflows/review.yml"
  - ".github/workflows/pr-review.yml"
  - "examples/review.yml"
source:
  pr: 33
  head: b11e76dece088a22f68830a227c592dbad4de3ac
  merged_at: 2026-12-17T17:34:12Z
summary: "Linked-issue reads are optional and callers must grant issues read."
---

The analyze job loads issues named in the PR title or body. On a private repository a missing issues read permission can 403 that lookup, and a reusable job cannot receive a permission its caller does not grant. Handle 403 on this lookup like a missing issue: drop only that optional context and continue the review. Keep existing error behavior for other requests. Analyze and each caller or example workflow must declare issues read with their contents and pull-requests permissions.
