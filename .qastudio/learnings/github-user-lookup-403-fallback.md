---
id: github-user-lookup-403-fallback
kind: invariant
status: active
confidence: medium
paths:
  - "src/github/client.ts"
  - "src/github/review.ts"
  - "src/github/learn.ts"
  - "tests/github.test.ts"
source:
  pr: 47
  head: ff002cddd34e707b384b03fb04797095d92b9b54
  merged_at: 2026-12-28T17:14:58Z
summary: "User lookup falls back to the Actions bot only on HTTP 403; other failures and empty logins fail."
---

Installation tokens cannot read the authenticated user and receive HTTP 403. Comment-author resolution may treat only that 403 as github-actions[bot]. Other lookup errors must rethrow, and a successful lookup with no login must fail rather than assume the Actions bot. Job-report load should fail when user lookup returns HTTP 500. A 403 without a response body can still be a rate-limit response, so do not broaden the fallback beyond that status.
