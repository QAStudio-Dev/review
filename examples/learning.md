---
id: billing-zero-or
kind: false_positive # pragma: allowlist secret
status: active
confidence: high
paths:
  - "src/billing/**"
source:
  pr: 123
  head: 0123456789abcdef0123456789abcdef01234567
  merged_at: "2026-03-01T00:00:00.000Z"
summary: Zero is a valid discount in billing
---

Do not flag `percent || 10` when domain docs treat explicit zero as valid.
Prefer `??` only when the change is unintentional.
