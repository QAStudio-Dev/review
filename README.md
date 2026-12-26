# QA Studio Review

**Open-source code review. Your agent. Your keys.**

Advisory PR reviews in GitHub Actions: your coding agent, your API key, inline comments with trigger / impact / fix. No GitHub App, QA Studio account, or hosted reviewer service.

> **Release candidate.** Callers use `qastudio-dev/review` on GitHub. Prefer `@v0`. The local CLI works from this checkout. See [trust model](SECURITY.md) before enabling secrets.

## Setup

Pick one path. Both end the same way: a workflow on the **default branch**, one Actions secret, then a non-draft same-repo PR.

### Option A — Have an agent write the workflow (recommended)

1. Open the repo that should receive reviews in Cursor, Claude Code, Codex, or Grok Build.
2. Paste the prompt from [`docs/setup-prompt.md`](docs/setup-prompt.md).
3. Review the PR it opens (usually `.github/workflows/review.yml`, sometimes `.qastudio/review.yml`).
4. Do the human checklist below — **never paste API keys into the chat**.

### Option B — Copy the example by hand

1. Create a provider API key (see [Choose an agent](#choose-an-agent)).
2. In the target repo: **Settings → Secrets and variables → Actions** → add the secret name for that agent.
3. Copy [`examples/review.yml`](examples/review.yml) to `.github/workflows/review.yml`.
4. Set `adapter`, `model`, and `secrets.review_api_key` for your agent (defaults are Grok).
5. Commit to the **default branch**.

### Human checklist (both options)

1. Add the Actions secret (`GROK_BUILD_API_KEY`, `ANTHROPIC_API_KEY`, or `OPENAI_API_KEY`).
2. Merge the workflow to the default branch.
3. If learnings PRs are enabled (they are in the example): **Settings → Actions → General → Workflow permissions → Allow GitHub Actions to create and approve pull requests**.
4. Open a non-draft PR from a branch in the **same** repository.
5. Check **Actions → PR review**. Comments appear on the PR and on changed lines.

Drafts, Dependabot, and fork PRs skip automatic review. Forks need a manual run — see [Forks](#forks-and-reruns).

## Choose an agent

Change **only** `with` and `secrets` on the caller job. Pass one named secret — never `secrets: inherit`. Use a model ID your account supports.

**Grok Build** (default in the example) · [API keys](https://docs.grok.com/build/agents-window/security/api-keys) · secret `GROK_BUILD_API_KEY`:

```yaml
with:
  adapter: grok
  model: grok-4.7
  timeout_ms: "1800000" # optional; per-request ms (30s–60m, default 30m)
secrets:
  review_api_key: ${{ secrets.GROK_BUILD_API_KEY }}
```

**Claude Code** · secret `ANTHROPIC_API_KEY`:

```yaml
with:
  adapter: claude-code
  model: sonnet
secrets:
  review_api_key: ${{ secrets.ANTHROPIC_API_KEY }}
```

**OpenAI-compatible** · Chat Completions JSON in `choices[0].message.content` · secret `OPENAI_API_KEY`:

```yaml
with:
  adapter: openai-compatible
  model: gpt-5-mini
  base_url: https://api.openai.com/v1
secrets:
  review_api_key: ${{ secrets.OPENAI_API_KEY }}
```

`base_url` defaults to the URL above. For another provider, use its API root including the version — not `/chat/completions`. Another CLI: [adding an agent](docs/adding-an-agent.md).

With `maxRequests: 0` (unlimited), batches scale with diff size — roughly one per 48 KiB — so size `timeout-minutes` from the diff instead. `timeout_ms` caps each agent batch, not the whole job. Large PRs may run several batches; keep the reusable workflow’s analyze `timeout-minutes` above `timeout_ms × maxRequests`.

Grok runs via the [Grok Build TypeScript SDK](https://docs.grok.com/build/agents-window/sdk/typescript) on the runner. Built-in shell, edit, and subagent tools stay off. The Action may offer three parent-mediated read-only tools (`read_file`, `list_dir`, `search`) so the model can inspect unchanged callers and full files at the pinned base and head SHAs. The model process never receives the GitHub token. The npm package is still `@cursor/sdk`. Model usage and runner time can incur charges. Only enable automatic reviews where branch writers are trusted.

## Pin the workflow

Prefer the floating major tag so callers track the latest compatible release:

```yaml
uses: qastudio-dev/review/.github/workflows/review.yml@v0
```

Do not pin `@main`. Each pin refresh cuts a [GitHub Release](https://github.com/QAStudio-Dev/review/releases) and moves `v0`. For a fixed SHA (audits / Dependabot), copy it from the release notes or [CHANGELOG.md](CHANGELOG.md). Watch → Custom → Releases to hear about bumps. Other publish locations: [docs/release.md](docs/release.md).

## What a review looks like

While analyze runs, a sticky progress comment updates (wave-bars GIF + phase text). It is deleted when the advisory review posts. Progress never includes model output or the provider key.

The published review is skim-friendly: **Verdict**, **What changed**, **Coverage**, **How to read this** (risk `low` / `medium` / `high`). Medium and high findings are labeled resolve-before-merge in inline comments. The action never posts GitHub approve or request-changes — confidence is guidance only. Leave the check optional in branch protection.

A timeout, invalid reply, missing key, or GitHub error fails the job instead of a clean review.

## Repo learnings (opt-in)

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

Limits: at most 50 files considered, 2 KiB body per file, 8 KiB total in the prompt. Invalid files are skipped. `enable_learnings_pr` needs `contents: write` on the caller (see the example) plus the Actions setting that allows workflows to create PRs.

## Forks and reruns

Same-repo PRs run on open, reopen, synchronize, ready-for-review, and (for learnings) closed. Drafts, Dependabot, and forks skip automatic review.

For a fork:

1. Copy the **full 40-character head SHA** (latest commit in the PR, not the merge commit).
2. **Actions → PR review → Run workflow** on the default branch. Enter PR number and lowercase SHA.
3. A new push needs a new approval. If the head changes mid-run, results are discarded. An already reviewed head skips another review.

Do not enable sending repository secrets to fork workflows.

### Per-PR memory on new commits

A later push reloads prior findings from the `qa-studio-review-data` marker and analyzes only the incremental compare since the last reviewed head. Still-open findings that remain commentable are carried forward; findings the model marks fixed are dropped. After a rebase/force-push that drops the prior SHA, the run falls back to a full `base...head` review. This memory stays on the PR — separate from `.qastudio/learnings/`.

## Review policy

Optional `.qastudio/review.yml` on the **base** revision (defaults shown):

```yaml
ignore: [] # e.g. [".qastudio/learnings/**", "docs/**", "**/*.snap"]
guidance: "" # e.g. "Check rounding of monetary amounts."
minSeverity: medium # low | medium | high
maxComments: 5 # 1–50; highest severity first
maxInputBytes: 96000 # 1024–10000000, or 0 for unlimited; numbered diff, excluding instructions
maxRequests: 4 # 0–500 agent invocations (0 = unlimited), not a provider billing cap
```

Matching paths get built-in **Framework notes** (do not count against `guidance`): Svelte / SvelteKit, Prisma / migrations, and auth / sessions / API keys. App-specific extras: [`examples/svelte-guidance.yml`](examples/svelte-guidance.yml).

Analyze also injects **PR title, description, and linked same-repo issue text** (capped, labeled untrusted). Large PRs prioritize high-risk paths (auth, schema, public API, reporters) when `maxRequests` / `maxInputBytes` force partial coverage. Set `maxInputBytes: 0` and `maxRequests: 0` to review a whole PR regardless of size: the total budget and request cap are dropped, and hunks larger than the per-request guard are split into whole-line pieces instead of skipped.

The reviewer uses GitHub’s `base...head` compare (up to 300 files) for the patch, then may read other repository files at the pinned base or head SHA through the read-only tools above. It does not check out a working tree. Binaries, incomplete patches, common generated paths, lockfiles, and a few sensitive filenames are skipped in the diff. File tools separately deny traversal, secret filenames, binaries, and oversized files; they can still read ordinary text lockfiles or generated files that the diff skipped. Batches hold whole hunks up to 48,000 bytes; in unlimited mode, oversized hunks are split. Skipped paths show under **Coverage**. Unplaceable findings appear with unverified locations. File-tool reads are capped per batch and are sent to the chosen provider with the rest of the review input. Local CLI reviews stay diff-only.

## Try it locally

Node 22.13+ on Linux or macOS. From a trusted checkout, use the committed bundle or `npm ci && npm run build`. Preview needs no credentials:

```sh
git diff --no-color | node dist/cli.mjs
node dist/cli.mjs --schema
```

Real review (install the runtime once per version; OpenAI-compatible needs no install):

```sh
export GROK_BUILD_API_KEY=…   # same secret as the Actions workflow
node dist/cli.mjs --install grok
git diff --cached | node dist/cli.mjs --adapter grok --model grok-4.7
```

`--diff`, `--config`, and `--help` are available. Installed package binary: `qa-review`. Local runs never post to GitHub.

## Improve the reviewer

No project telemetry. Turn a missed bug or noisy comment into a small sanitized example and open a PR. See [CONTRIBUTING.md](CONTRIBUTING.md), [evals/cases](evals/cases), and the [MIT license](LICENSE). Agent runtimes and model services have their own terms.
