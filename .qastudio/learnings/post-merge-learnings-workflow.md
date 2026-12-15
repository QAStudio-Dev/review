---
id: post-merge-learnings-workflow
kind: invariant
status: active
confidence: medium
paths:
  - ".github/workflows/pr-review.yml"
  - ".github/workflows/review.yml"
  - "examples/review.yml"
  - "README.md"
  - "SECURITY.md"
  - "docs/adding-an-agent.md"
  - "docs/release.md"
source:
  pr: 6
  head: 5d27f05264b2dfcc378adc126b64f5c7c04afe84
  merged_at: 2026-12-15T20:05:44Z
summary: "Post-merge learnings need closed pull_request and contents write"
---

Dogfood workflows and examples/review.yml enable base-branch learnings and open post-merge learnings pull requests. Those workflows must run on pull_request closed and grant contents: write so they can open the learnings PR. That permission is expected for this purpose when the closed trigger is present. Keep the dogfood workflows and the example workflow aligned on triggers, permissions, and reusable-workflow or action pins. Pin changes must follow the documented pin order in the README, SECURITY, adding-an-agent, and release docs. Those docs must still state that an extra Actions setting is required for workflows to open the learnings PRs.
