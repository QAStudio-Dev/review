---
title: Setup
description: Add QA Studio Review to a repository with an agent prompt or by copying the example caller workflow.
---

# Setup

Pick one path. Both end the same way: a workflow on the **default branch**, one Actions secret, then a non-draft same-repo PR.

## Option A — Have an agent write the workflow (recommended)

1. Open the repo that should receive reviews in Cursor, Claude Code, Codex, or Grok Build.
2. Paste the prompt from [Agent setup prompt](setup-prompt.md).
3. Review the PR it opens (usually `.github/workflows/review.yml`, sometimes `.qastudio/review.yml`).
4. Do the human checklist below — **never paste API keys into the chat**.

## Option B — Copy the example by hand

1. Create a provider API key (see [Choose an agent](agents.md)).
2. In the target repo: **Settings → Secrets and variables → Actions** → add the secret name for that agent.
3. Copy [`examples/review.yml`](https://github.com/QAStudio-Dev/review/blob/main/examples/review.yml) to `.github/workflows/review.yml`.
4. Set `adapter`, `model`, and `secrets.review_api_key` for your agent (defaults are Grok).
5. Commit to the **default branch**.

Example caller (Grok defaults, learnings enabled):

```yaml
name: PR review
on:
  pull_request:
    types: [opened, reopened, synchronize, ready_for_review, closed]
  workflow_dispatch:
    inputs:
      pr_number:
        description: Pull request number to review
        type: string
        required: true
      head_sha:
        description: Full 40-character PR head commit SHA approved for review
        type: string
        required: true

permissions: {}
concurrency:
  group: qa-studio-review-${{ github.event.pull_request.number || inputs.pr_number }}
  cancel-in-progress: true

jobs:
  review:
    if: >-
      (github.event_name == 'pull_request' &&
       github.event.pull_request.head.repo.full_name == github.repository &&
       !github.event.pull_request.draft &&
       github.event.pull_request.user.login != 'dependabot[bot]') ||
      (github.event_name == 'workflow_dispatch' &&
       github.ref == format('refs/heads/{0}', github.event.repository.default_branch))
    permissions:
      contents: write
      pull-requests: write
      issues: read
    uses: qastudio-dev/review/.github/workflows/review.yml@v0
    with:
      adapter: grok
      model: grok-4.7
      timeout_ms: "1800000"
      enable_learnings: true
      enable_learnings_pr: true
    secrets:
      review_api_key: ${{ secrets.GROK_BUILD_API_KEY }}
      # Optional: squash-merge learnings PRs only. Leave unset for a human merge.
      # The PAT must be a different identity from github.token.
      learnings_merge_token: ${{ secrets.LEARNINGS_MERGE_TOKEN }}
```

Leave `learnings_merge_token` unset unless you want Review to merge learnings PRs automatically. Store that PAT as `LEARNINGS_MERGE_TOKEN`, or another secret name you choose. The committed example is the source of truth: [`examples/review.yml`](https://github.com/QAStudio-Dev/review/blob/main/examples/review.yml).

## Human checklist (both options)

1. Add the Actions secret (`GROK_BUILD_API_KEY`, `ANTHROPIC_API_KEY`, or `OPENAI_API_KEY`).
2. Merge the workflow to the default branch.
3. If learnings PRs are enabled (they are in the example): **Settings → Actions → General → Workflow permissions → Allow GitHub Actions to create and approve pull requests**.
4. Open a non-draft PR from a branch in the **same** repository.
5. Check **Actions → PR review**. Comments appear on the PR and on changed lines.

Drafts, Dependabot, and fork PRs skip automatic review. Forks need a manual run — see [Forks and reruns](forks.md).

Pin the reusable workflow with `@v0`. Details: [Pin and releases](releases.md).
