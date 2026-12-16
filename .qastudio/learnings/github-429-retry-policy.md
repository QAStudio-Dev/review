---
id: github-429-retry-policy
kind: invariant
status: active
confidence: medium
paths:
  - "src/github/client.ts"
  - "tests/github.test.ts"
source:
  pr: 27
  head: ee3753c14a493104477eab81fbb3e1cbf69483f6
  merged_at: 2026-12-16T17:14:41Z
summary: "HTTP 429 retries every GitHub method; other transient statuses retry only idempotent methods."
---

The GitHub client retries every method on HTTP 429, including non-idempotent POSTs such as blob upload. Other transient statuses still retry only idempotent methods. Replaying a content-addressed blob upload is acceptable. A 429 after a write has already landed can duplicate non-content-addressed calls such as ref creation, so do not extend any-method retry past 429. A test that only counts requests can pass when the replayed body is empty; retry coverage should assert the original body was sent again.
