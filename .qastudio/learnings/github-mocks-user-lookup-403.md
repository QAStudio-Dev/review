---
id: github-mocks-user-lookup-403
kind: invariant
status: active
confidence: medium
paths:
  - "tests/github.test.ts"
source:
  pr: 47
  head: ff002cddd34e707b384b03fb04797095d92b9b54
  merged_at: 2026-12-28T17:14:58Z
summary: "GitHub test mocks return HTTP 403 for user lookup to simulate installation tokens."
---

Existing GitHub mock servers answer user lookup with HTTP 403 so tests exercise the installation-token path. A 200 with a login skips that path; a 500 makes job-report load fail. Keep mocks on 403 unless a test is specifically covering user-token or lookup-failure behavior.
