---
title: Forks and reruns
description: Manual fork review, SHA approval, and incremental per-PR memory on new commits.
---

# Forks and reruns

Same-repo PRs run on open, reopen, synchronize, ready-for-review, and (for learnings) closed. Drafts, Dependabot, and forks skip automatic review.

## Forks

1. Copy the **full 40-character head SHA** (latest commit in the PR, not the merge commit).
2. **Actions → PR review → Run workflow** on the default branch. Enter PR number and lowercase SHA.
3. A new push needs a new approval. If the head changes mid-run, results are discarded. An already reviewed head skips another review.

Do not enable sending repository secrets to fork workflows.

## Per-PR memory on new commits

A later push reloads prior findings from the `qa-studio-review-data` marker and analyzes only the incremental compare since the last reviewed head. Still-open findings that remain commentable are carried forward; findings the model marks fixed are dropped. After a rebase/force-push that drops the prior SHA, the run falls back to a full `base...head` review. This memory stays on the PR — separate from [`.qastudio/learnings/`](learnings.md).
