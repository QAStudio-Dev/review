---
title: Agent setup prompt
description: Prompt for Cursor, Claude Code, Codex, or Grok Build to add QA Studio Review to a consumer repository.
---

# Agent setup prompt

Use this when an AI coding agent should add QA Studio Review to a **consumer** repository (the one that gets PR reviews). Human docs: [review.qastudio.dev/setup](https://review.qastudio.dev/setup).

1. Open that repo in Cursor, Claude Code, Codex, Grok Build, or similar.
2. Paste the **Prompt** block below.
3. Review the PR it opens.
4. Finish the [human checklist](#what-you-still-do) yourself.

Do **not** paste provider API keys into the chat.

## Prompt

```text
Set up QA Studio Review (open-source, self-hosted PR code review) in this repository.

## Goal
Add a GitHub Actions caller workflow so same-repository pull requests get an advisory AI review (inline comments + summary). Use the official reusable workflow from qastudio-dev/review. Do not invent a custom reviewer action.

## Source of truth (fetch these; do not invent pins)
1. Caller example (copy structure from here):
   https://raw.githubusercontent.com/QAStudio-Dev/review/main/examples/review.yml
2. Human setup docs:
   https://review.qastudio.dev/setup
   Fallback: https://raw.githubusercontent.com/QAStudio-Dev/review/main/docs/setup.md
3. Trust / secrets model (required reading before enabling keys):
   https://review.qastudio.dev/trust
   Fallback: https://raw.githubusercontent.com/QAStudio-Dev/review/main/SECURITY.md
4. Optional Svelte guidance example (only if this repo is Svelte/SvelteKit):
   https://raw.githubusercontent.com/QAStudio-Dev/review/main/examples/svelte-guidance.yml

Prefer pinning the reusable workflow with the floating major tag:
  uses: qastudio-dev/review/.github/workflows/review.yml@v0
Do not pin @main. Only use a full 40-character commit SHA if the user explicitly asks for a fixed pin (audits / Dependabot).

## Deliverables
1. Create `.github/workflows/review.yml` by adapting the example caller:
   - Keep event triggers: pull_request (opened, reopened, synchronize, ready_for_review, closed) and workflow_dispatch with pr_number + head_sha.
   - Keep permissions: {} at workflow level; job permissions contents: write + pull-requests: write when learnings PRs are enabled, otherwise contents: read + pull-requests: write is enough for review-only.
   - Keep the same-repo / non-draft / non-Dependabot gates and concurrency group.
   - Call the reusable workflow with `uses: qastudio-dev/review/.github/workflows/review.yml@v0`.
   - Pass exactly one named secret as `review_api_key` (never `secrets: inherit`).
2. Choose adapter + model + secret name from the options below (ask the user if unclear; default to grok):
   - grok → adapter: grok, model: grok-4.7 (or a Grok Build model they name), secret GROK_BUILD_API_KEY
   - Claude Code → adapter: claude-code, model: sonnet (or a model they name), secret ANTHROPIC_API_KEY
   - OpenAI-compatible → adapter: openai-compatible, model they name, optional base_url (API root including version, not /chat/completions), secret OPENAI_API_KEY (or the name they use)
3. Learnings (default on, matching the official example, unless the user says off):
   - enable_learnings: true
   - enable_learnings_pr: true
   - Optionally wire learnings_merge_token only if they already have a suitable secret (different identity from github.token; classic `repo` or fine-grained Contents + Pull requests write). It only squash-merges after create — github.token still creates the branch/PR. Otherwise leave it commented with a short note.
4. Optional policy file `.qastudio/review.yml` on the default-branch path the agent is editing:
   - Only create/update it when useful (repo-specific guidance, ignore globs, severity).
   - Keep guidance short (under ~2000 characters), correctness-focused, not style nits.
   - For Svelte/SvelteKit repos, start from examples/svelte-guidance.yml and tailor to this codebase.
5. Add `.qastudio/` to ignore files so machine-written learnings do not waste format checks, review tokens, or deployments:
   - If the repo uses Prettier (or another Markdown formatter), add `.qastudio/` to `.prettierignore` (or the equivalent ignore list). Do not reformat learnings to match local Prettier options.
   - Add `.qastudio/learnings/**` to this reviewer’s `ignore` list in `.qastudio/review.yml`, and add `.qastudio/` to other review bots’ path filters (for example CodeRabbit `path_filters`). Leave `.qastudio/review.yml` itself reviewable if the team wants policy edits reviewed.
   - Add `.qastudio/` to deploy and preview ignore rules, and to CI `paths-ignore` where a learnings-only change should not start a build.
   - Ignoring the files does not mean agents should skip reading them. With `enable_learnings: true`, the Action injects active base-branch notes whose `paths` match the diff.
6. If this repo has an agent guidance file (`AGENTS.md`, `CLAUDE.md`, or similar), add a short instruction: before editing or reviewing code, read `.qastudio/learnings/`; use `status: active` notes whose `paths` match the files in play; treat them as guidance from issues caught in earlier PR reviews; skip `retired` notes; prefer the default-branch copy when the checkout may contain an unmerged learnings edit. Do not tell agents to reformat or re-review those files as product code.
7. Do not check out untrusted PR code in the caller. Do not enable sending secrets to fork PRs. Do not add a GitHub App, PAT for routine review, or third-party hosted reviewer.
8. The shared Action may read unchanged repository files at the pinned base and head SHAs through parent-mediated read-only tools and send those contents to the chosen provider. Do not add a consumer flag or extra permissions for that; `contents: read` is already required.

## After writing files
- Open a PR (or commit on a branch) that adds the workflow, the ignore-file updates, the agent guidance note, and optional `.qastudio/review.yml`.
- In the PR body, tell the human the exact checklist:
  1. Add the repository Actions secret named above (never commit the key).
  2. Merge the workflow to the default branch (workflow_call callers must exist on the default branch).
  3. If enable_learnings_pr is true: Settings → Actions → General → Workflow permissions → allow GitHub Actions to create and approve pull requests.
  4. If learnings_merge_token is wired: store that PAT as an Actions secret (never commit it); classic `repo` or fine-grained Contents + Pull requests write; different identity from github-actions[bot].
  5. Ensure `.qastudio/` is ignored by Prettier (or similar), by review bots, and by deploy/preview builds so learnings PRs do not fail format checks, spend review tokens, or start deployments.
  6. If the repo has agent guidance, confirm it tells coding agents to read active `.qastudio/learnings/` notes that match the files they are changing.
  7. Open a non-draft same-repo PR and confirm Actions → "PR review" runs; fork PRs need manual workflow_dispatch with PR number + full head SHA.
- Summarize which adapter/model/secret you chose and any `.qastudio/review.yml` guidance you added.
```

## What you still do

The agent writes the workflow; only you should create provider keys.

1. Create the API key and store it under **Settings → Secrets and variables → Actions** (`GROK_BUILD_API_KEY`, `ANTHROPIC_API_KEY`, or `OPENAI_API_KEY`).
2. Merge the workflow PR to the default branch.
3. If learnings follow-up PRs are enabled: **Allow GitHub Actions to create and approve pull requests**.
4. If you enabled auto-merge learnings: create the PAT (see [Repo learnings](learnings.md)), store it as the secret named in the workflow, and keep `token: ${{ github.token }}` for create.
5. Open a non-draft same-repository PR and check **Actions → PR review**.

Other adapters: [adding an agent](adding-an-agent.md). Trust boundaries: [SECURITY.md](../SECURITY.md). Full setup: [Setup](setup.md).
