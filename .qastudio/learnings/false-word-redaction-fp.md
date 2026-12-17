---
id: false-word-redaction-fp
kind: false_positive
status: active
confidence: high
paths:
  - "src/core/contract.ts"
  - "src/github/presentation.ts"
source:
  pr: 33
  head: b11e76dece088a22f68830a227c592dbad4de3ac
  merged_at: 2026-12-17T17:34:12Z
summary: "Rendered reviews redact the word false and garble false-positive wording."
---

Review rendering redacts the word false, so prompt text such as known false positives can appear as known redacted positives. That garble is a display artifact. When a review claims the false-positive learnings caveat was deleted, check the source still says false positives before treating it as a prompt regression.
