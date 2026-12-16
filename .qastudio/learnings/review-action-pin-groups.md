---
id: review-action-pin-groups
kind: invariant
status: active
confidence: medium
paths:
  - ".github/workflows/pr-review.yml"
  - ".github/workflows/review.yml"
  - "docs/adding-an-agent.md"
  - "examples/review.yml"
source:
  pr: 8
  head: 9f4090ce5c7160b7696525b2db384d086c5a42d5
  merged_at: 2026-12-15T20:26:30Z
summary: "Review action pins move in two groups that must stay internally consistent."
---

Pin updates for the shared review actions are expected to change only the pinned ref. Keep the reusable workflow ref identical in .github/workflows/pr-review.yml and examples/review.yml (prefer floating major `@v0`, or the same full SHA in both). Keep the action ref identical for every install, analyze, publish, learn, prepare, and collect step in .github/workflows/review.yml and docs/adding-an-agent.md. Unchanged inputs, permissions, and step structure are normal on these bumps. Flag the diff when one file or step in a group stays on a different ref.
