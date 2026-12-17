---
id: same-repo-issue-urls
kind: invariant
status: active
confidence: high
paths:
  - "src/core/context.ts"
source:
  pr: 33
  head: b11e76dece088a22f68830a227c592dbad4de3ac
  merged_at: 2026-12-17T17:34:12Z
summary: "Issue numbers come from hash refs and same-repo issue URLs, in match order."
---

issueNumbersFromText records hash references and same-repository issue URLs with match indexes and emits issue numbers left to right. A same-repo issue URL in a title or body must yield the issue number and linked issue text. URLs for other repositories stay excluded by the repository check.
