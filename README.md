# QA Studio Review

**Open-source code review. Your agent. Your keys.**

An open-source CodeRabbit-style PR reviewer you run yourself: your coding agent, your keys, on pull request diffs in GitHub Actions. Get one advisory review per commit, with inline comments explaining the trigger, impact and suggested fix. No GitHub App, QA Studio account, hosted reviewer service or personal access token.

> **Release candidate:** the examples target `qastudio-dev/review` on GitHub. The pinned commits must be available there before other repositories can call the workflow. For a different location or a squashed import, [update the pins](docs/release.md). The local CLI works from this checkout.

## Staying updated

Prefer the floating major tag so your workflow always pulls the latest compatible release:

```yaml
uses: qastudio-dev/review/.github/workflows/review.yml@v0
```

Each successful pin refresh on `main` cuts a [GitHub Release](https://github.com/QAStudio-Dev/review/releases) (`v0.x.y`) and force-moves `v0` to that workflow commit. Do not pin `@main`.

For a fixed pin (audits, Dependabot/Renovate), use the full commit SHA from the release notes (see [CHANGELOG.md](CHANGELOG.md)). To get notified of SHA bumps: **Watch → Custom → Releases** on this repository.

## Start with Grok Build

**Fast path for coding agents:** paste the prompt in [docs/setup-prompt.md](docs/setup-prompt.md) into Cursor, Claude Code, Codex, or Grok Build in the repository that should receive reviews. The agent generates `.github/workflows/review.yml` (and optional `.qastudio/review.yml`) from the current example. You still add the Actions secret yourself — never paste API keys into the chat.

Manual setup:

1. Create a [Grok Build API key](https://docs.grok.com/build/agents-window/security/api-keys):
   - Open the [Grok Dashboard → API Keys](https://grok.com/dashboard) page.
   - Prefer a **personal** fine-grained key for a solo setup, or an Enterprise **service account** key for shared CI (Team settings → API Keys → Service Accounts).
   - Create the key (**New API Key** / **Create API key**). For personal keys, include permission to sign in to the Grok Build CLI and SDK (run agents). Copy the secret once — it is not shown again.
   - In the repository you want reviewed, open **Settings → Secrets and variables → Actions**. Add a repository secret named `GROK_BUILD_API_KEY` with that value.
2. Copy [examples/review.yml](examples/review.yml) to `.github/workflows/review.yml` in that repository. Select an available Grok Build model ID your account supports. Commit the workflow to the default branch. The example defaults to `grok-4.7` with a 30-minute per-request budget.
3. Open a non-draft PR from a branch in the same repository. Under **Actions → PR review**, check analysis and publishing. Results appear in the PR conversation and on changed lines.

The example's provider settings are:

```yaml
with:
  adapter: grok
  model: grok-4.7
  timeout_ms: "1800000" # optional; per-request ms (30s–60m, default 30m)
secrets:
  review_api_key: ${{ secrets.GROK_BUILD_API_KEY }}
```

`timeout_ms` is set per repository in that caller workflow (or via `--timeout-ms` on the CLI). It caps each agent batch, not the whole job; large PRs may run several batches, so keep the reusable workflow's analyze `timeout-minutes` above `timeout_ms × maxRequests`.

The [Grok Build TypeScript SDK](https://docs.grok.com/build/agents-window/sdk/typescript) runs on the runner with built-in tools, MCP and subagents disabled. The published npm package is still `@cursor/sdk`; this action uses the `grok` adapter and `GROK_BUILD_API_KEY`, and passes the secret through the SDK `apiKey` option. Grok Build hosts inference; no open editor or Bugbot installation is needed. Model usage and GitHub runner time can incur charges. Only enable automatic reviews where branch writers are trusted. Read [the trust model](SECURITY.md) before enabling secrets.

## Choose a different agent

Replace **only** the `with` and `secrets` sections of the caller job. Use a model ID your account supports. Pass one named secret, not `secrets: inherit`.

**Claude Code** · Pinned, noninteractive CLI with tools disabled:

```yaml
with:
  adapter: claude-code
  model: sonnet
secrets:
  review_api_key: ${{ secrets.ANTHROPIC_API_KEY }}
```

**OpenAI-compatible** · Chat Completions API returning JSON in `choices[0].message.content`:

```yaml
with:
  adapter: openai-compatible
  model: gpt-5-mini
  base_url: https://api.openai.com/v1
secrets:
  review_api_key: ${{ secrets.OPENAI_API_KEY }}
```

`base_url` defaults to the URL above. For another provider, use its API root including the version, not `/chat/completions`. The runner must be able to reach it. No other provider is tried on failure. The [setup prompt](docs/setup-prompt.md) can generate the caller for any of these adapters. To connect another CLI, follow [adding an agent](docs/adding-an-agent.md).

## Progress

While a review runs, the action posts one sticky PR comment and updates it as work advances: preparing the plan, each model **batch i of N** (with elapsed-time heartbeats during a long call), validating, then publishing. The comment shows an animated wave-bars GIF (`docs/assets/progress-wave.gif`) plus phase text and elapsed time — not a percent estimate (model calls have no reliable completion signal). A newer push reuses that same sticky comment (interrupted runs must not leave orphans). The comment is deleted when the advisory review is posted. Progress updates use the GitHub token in the action process only; they never include model output or the provider key.

## Repo learnings (opt-in)

Learnings are markdown notes in the **consumer git repo** under `.qastudio/learnings/`. They are not model training and not a cloud memory service. With `enable_learnings: true`, analyze loads active files from the **base** revision and injects a bounded “Repo learnings” section into the prompt (path-matched when possible). With `enable_learnings_pr: true`, a merged same-repository PR can open a follow-up PR on a unique branch `qa-studio/learnings-<pr>-<shortsha>` that only changes those files. Pass optional secret `learnings_merge_token` (a token whose identity differs from `github.token`, e.g. `PIN_REFRESH_TOKEN` with Contents + Pull requests write) to squash-merge that PR automatically; without it the PR stays open for a human. Keep both flags off until you have refreshed action/workflow pins per [docs/release.md](docs/release.md).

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

Limits enforced in code: at most 50 files considered, 2 KiB body per file, 8 KiB total injected into the prompt. Invalid files are skipped. Enabling `enable_learnings_pr` needs `contents: write` on the caller job (see [examples/review.yml](examples/review.yml)) and the repository setting **Settings → Actions → General → Workflow permissions → Allow GitHub Actions to create and approve pull requests** (off by default on many new repos). Job write permissions alone are not enough for `POST /pulls`. Auto-merge via `learnings_merge_token` needs that token to have Contents + Pull requests write and enough access to squash-merge under your branch protection rules.

## Forks and reruns

Same-repository PRs run on open, reopen, new commits, ready-for-review and (for learnings) closed. Drafts, Dependabot and forks skip automatic review. For a fork:

1. Inspect the changes. Copy the **full 40-character head commit SHA** from the latest commit in the PR, not the merge commit.
2. With write access, choose **Actions → PR review → Run workflow** on the default branch. Enter the PR number and lowercase SHA.
3. A new push needs new approval. If the revision changes during analysis, results are discarded. Rerunning an already reviewed head skips another review.

### Per-PR memory on new commits

When a later push lands on a PR that already has a QA Studio review, the next run reloads that earlier review’s findings (from the `qa-studio-review-data` marker) and analyzes only the incremental compare from the last reviewed head SHA to the new head. Still-open findings that remain commentable on the full `base...head` diff are carried forward; findings the model marks as fixed are dropped. If the prior SHA is gone (rebase/force-push), the run falls back to a full `base...head` review and still includes the prior findings text when available. This memory stays on the PR — it is not written to the `review` repo and is separate from opt-in repo learnings under `.qastudio/learnings/`.

GitHub's general approval for running a fork workflow is not this approval. Do not enable sending repository secrets to fork workflows.

## Review policy

Optional `.qastudio/review.yml` in the **base revision** of the reviewed repository (values below show defaults):

```yaml
ignore: [] # e.g. ["docs/**", "**/*.snap"]
guidance: "" # e.g. "Check rounding of monetary amounts."
minSeverity: medium # low | medium | high
maxComments: 5 # 1–20; highest severity first
maxInputBytes: 96000 # 1024–500000; numbered diff, excluding instructions
maxRequests: 4 # 1–10 agent invocations, not a provider billing cap
```

When a batch includes Svelte or SvelteKit paths (`.svelte`, `+page*`, `+layout*`, `+server`, `hooks.server.*`, `svelte.config.*`), the prompt adds built-in **Framework notes** for common Svelte 5 agent pitfalls. Those notes do not count against the `guidance` character limit. For app-specific extras, see [examples/svelte-guidance.yml](examples/svelte-guidance.yml).

The reviewer reads GitHub's comparison of the base and head SHAs, not a full working tree. GitHub returns up to 300 changed files. Binaries, missing or incomplete patches, common generated files, dependency directories, lockfiles and a few sensitive filenames are skipped. Each batch holds whole hunks up to 48,000 bytes. Oversized or excess hunks are skipped. The review lists skipped paths under **Coverage** and marks incomplete coverage (that flag is automatic when anything is skipped — not a code finding by itself). Unplaceable findings appear with unverified locations.

Each published review is structured for a quick skim: **Verdict**, **What changed** (model summary of the patch, tests in the diff, and residual risk), **Coverage**, and **How to read this** (risk `low` / `medium` / `high` plus readiness). Medium and high findings are labeled resolve-before-merge in inline comments. The reviewer still never posts a GitHub approve or request-changes review—confidence is guidance in the comment body only. A timeout, invalid reply, missing key or GitHub error fails the job instead of reporting a clean review. Leave the check optional in branch protection for advisory use.

## Try it locally

Node 22.13+ on Linux or macOS. From a trusted checkout of this project, use the committed bundle, or rebuild with `npm ci && npm run build`. No installation or credentials are needed for preview:

```sh
git diff --no-color | node dist/cli.mjs
node dist/cli.mjs --schema
```

For a real review, set the corresponding key in your environment first. Install the chosen agent runtime once per version; the API adapter needs no installation.

```sh
export GROK_BUILD_API_KEY=…   # same secret as the Actions workflow
node dist/cli.mjs --install grok
git diff --cached | node dist/cli.mjs --adapter grok --model grok-4.7
```

Use `--diff patch.diff` to read a file, `--config path/to/rules.yml` to apply local policy explicitly, or `--help` for all options. The package exposes `qa-review` when installed. Local runs never post to GitHub.

## Improve the reviewer

There is no project telemetry or automatic sharing of review feedback. Turn a missed bug or noisy comment into a small, sanitized example and contribute it via PR. See [contributing](CONTRIBUTING.md), [evaluation cases](evals/cases) and the [MIT license](LICENSE). The optional agent runtimes and model services have their own terms.
