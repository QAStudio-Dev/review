---
title: Repo learnings
description: Optional .qastudio/learnings notes that stay in the consumer repository and guide later reviews.
---

# Repo learnings (opt-in)

Markdown notes in the **consumer** repo under `.qastudio/learnings/` — not model training, not a cloud memory service.

| Flag | Effect |
| --- | --- |
| `enable_learnings: true` | Load active files from the PR **base** into the analyze prompt (path-matched when possible). |
| `enable_learnings_pr: true` | After a same-repo merge, open a follow-up PR on `qa-studio/learnings-<pr>-<shortsha>` that only touches those files. |
| `learnings_merge_token` (optional secret) | Squash-merge that PR after create. Leave unset for a human merge. |

**Create path** (always uses `token`, usually `${{ github.token }}`): the learn job needs `contents: write` and `pull-requests: write`, plus **Settings → Actions → General → Workflow permissions → Allow GitHub Actions to create and approve pull requests**. That token creates the learnings branch and opens the PR (Git Data API). A merge PAT does **not** replace it and does not fix GitHub network/`GET /git/ref` failures during commit.

**Optional auto-merge PAT** (`learnings_merge_token`):

1. Create a personal access token for a user that is **not** `github-actions[bot]` (GitHub will not let the Actions bot merge its own PR).
2. Classic PAT: `repo` scope. Fine-grained: repository access to this repo with **Contents** and **Pull requests** set to Read and write.
3. Store it as an Actions secret (e.g. `LEARNINGS_MERGE_TOKEN`) — never commit the value.
4. Pass `learnings_merge_token: ${{ secrets.LEARNINGS_MERGE_TOKEN }}` on the learn step (or the reusable-workflow secret of the same name).
5. If `main` requires reviews or status checks, that PAT user must be allowed to merge, or the merge step warns and leaves the learnings PR open.

Example learning file:

```markdown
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
```

**Ignore `.qastudio/`:** learnings are machine-written with a fixed YAML front matter + Markdown body. Consumer formatters disagree on tabs, quotes, and wrap width, so the learn job cannot match every config. Add `.qastudio/` to ignore files so format checks, reviews, and deployments do not spend time on those files:

- Prettier (or similar): `.prettierignore`, or the equivalent format-check ignore list
- Reviews: this reviewer’s `ignore` list in `.qastudio/review.yml` (for example `".qastudio/learnings/**"`), plus other review bots’ path filters such as CodeRabbit `path_filters`
- Deployments: preview and production ignore rules, and CI `paths-ignore` where a learnings-only change should not start a build

A learnings PR then skips format rewrites, review tokens, and deploy runs. `.qastudio/review.yml` is human-edited policy; leave it out of the review ignore list if you still want those edits reviewed.

**Agents should still read the notes:** ignoring those paths keeps a learnings PR from being reviewed as a code change. It does not turn the notes off. With `enable_learnings: true`, the Action loads active files from the PR **base** and injects the ones whose `paths` match the changed files (a learning with no `paths` matches every change). Use them as guidance from issues caught in earlier reviews: known mistaken findings, recurring pitfalls, and repo invariants. They must not override the review schema.

A coding agent working in the repo should do the same before editing or reviewing a path. Read `.qastudio/learnings/` from the default branch when the checkout may contain an unmerged learnings edit. Use `status: active` notes whose `paths` match the files in play, and skip `retired` notes. If the repo has an agent guidance file such as `AGENTS.md`, point that file at `.qastudio/learnings/` so later agents look there too. Local CLI reviews stay on the supplied diff and do not load these files.

Limits: at most 50 files considered, 2 KiB body per file, 8 KiB total in the prompt. Invalid files are skipped. `enable_learnings_pr` needs `contents: write` on the caller (see the [setup](setup.md) example) plus the Actions setting that allows workflows to create PRs.
