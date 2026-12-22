---
id: github-retry-sleep-abort
kind: invariant
status: active
confidence: medium
paths:
  - "src/github/client.ts"
source:
  pr: 41
  head: 9780726a11b94fea14e090ca6bd10a30932eceda
  merged_at: 2026-12-22T18:01:07Z
summary: "GitHub retry sleeps must abort when the request AbortSignal fires."
---

Backoff waits between GitHub retries are part of the request lifetime. If the request AbortSignal fires during a retry sleep, the wait must stop and the request must fail as aborted rather than continuing to sleep or retry.
