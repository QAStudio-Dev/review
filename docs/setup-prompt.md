# Agent setup prompt

Paste the prompt below into Cursor, Claude Code, Codex, Grok Build, or another coding agent that can edit the **consumer** repository (the one that should get PR reviews). The agent generates the caller workflow from the current QA Studio Review example — you do not need to copy YAML by hand.

Do **not** paste provider API keys into the chat. Add secrets in GitHub after the agent opens its PR.

## Prompt

```text
Set up QA Studio Review (open-source, self-hosted PR code review) in this repository.

## Goal
Add a GitHub Actions caller workflow so same-repository pull requests get an advisory AI review (inline comments + summary). Use the official reusable workflow from qastudio-dev/review. Do not invent a custom reviewer action.

## Source of truth (fetch these; do not invent pins)
1. Caller example (copy structure from here):
   https://raw.githubusercontent.com/QAStudio-Dev/review/main/examples/review.yml
2. Human setup docs:
   https://raw.githubusercontent.com/QAStudio-Dev/review/main/README.md
3. Trust / secrets model (required reading before enabling keys):
   https://raw.githubusercontent.com/QAStudio-Dev/review/main/SECURITY.md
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
   - Optionally wire learnings_merge_token only if they already have a suitable secret (different identity from github.token, Contents + Pull requests write). Otherwise leave it commented with a short note.
4. Optional policy file `.qastudio/review.yml` on the default-branch path the agent is editing:
   - Only create/update it when useful (repo-specific guidance, ignore globs, severity).
   - Keep guidance short (under ~2000 characters), correctness-focused, not style nits.
   - For Svelte/SvelteKit repos, start from examples/svelte-guidance.yml and tailor to this codebase.
5. Do not check out untrusted PR code in the caller. Do not enable sending secrets to fork PRs. Do not add a GitHub App, PAT for routine review, or third-party hosted reviewer.

## After writing files
- Open a PR (or commit on a branch) that only adds the workflow and optional `.qastudio/review.yml`.
- In the PR body, tell the human the exact checklist:
  1. Add the repository Actions secret named above (never commit the key).
  2. Merge the workflow to the default branch (workflow_call callers must exist on the default branch).
  3. If enable_learnings_pr is true: Settings → Actions → General → Workflow permissions → allow GitHub Actions to create and approve pull requests.
  4. Open a non-draft same-repo PR and confirm Actions → "PR review" runs; fork PRs need manual workflow_dispatch with PR number + full head SHA.
- Summarize which adapter/model/secret you chose and any `.qastudio/review.yml` guidance you added.
```

## What the human still does

The agent can write the workflow file; it cannot safely create provider keys for you.

1. Create the provider API key and store it under **Settings → Secrets and variables → Actions** with the secret name the agent chose (`GROK_BUILD_API_KEY`, `ANTHROPIC_API_KEY`, or `OPENAI_API_KEY`).
2. Merge the workflow PR to the default branch.
3. If learnings follow-up PRs are enabled, turn on **Allow GitHub Actions to create and approve pull requests**.
4. Open a non-draft same-repository PR and check **Actions → PR review**.

For adapters other than the three built-ins, see [adding an agent](adding-an-agent.md). For trust boundaries, see [SECURITY.md](../SECURITY.md).
