# QA Studio Review

**Open-source code review. Your agent. Your keys.**

Advisory PR reviews in GitHub Actions: your coding agent, your API key, inline comments with trigger / impact / fix. No GitHub App, QA Studio account, or hosted reviewer service.

**Docs:** [review.qastudio.dev](https://review.qastudio.dev)

> **Release candidate.** Callers use `qastudio-dev/review` on GitHub. Prefer `@v0`. The local CLI works from this checkout. See [trust model](SECURITY.md) before enabling secrets.

## Setup

Pick one path. Both end the same way: a workflow on the **default branch**, one Actions secret, then a non-draft same-repo PR.

### Option A — Have an agent write the workflow (recommended)

1. Open the repo that should receive reviews in Cursor, Claude Code, Codex, or Grok Build.
2. Paste the prompt from [`docs/setup-prompt.md`](docs/setup-prompt.md).
3. Review the PR it opens (usually `.github/workflows/review.yml`, sometimes `.qastudio/review.yml`).
4. Do the human checklist below — **never paste API keys into the chat**.

### Option B — Copy the example by hand

1. Create a provider API key (see [Choose an agent](docs/agents.md)).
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

Drafts, Dependabot, and fork PRs skip automatic review. Forks need a manual run — see [Forks](docs/forks.md).

## Pin the workflow

```yaml
uses: qastudio-dev/review/.github/workflows/review.yml@v0
```

Do not pin `@main`. Details: [docs/releases.md](docs/releases.md).

## Documentation

| Topic | Page |
| --- | --- |
| Setup | [docs/setup.md](docs/setup.md) · [review.qastudio.dev/setup](https://review.qastudio.dev/setup) |
| Choose an agent | [docs/agents.md](docs/agents.md) |
| What a review looks like | [docs/review-output.md](docs/review-output.md) |
| Repo learnings | [docs/learnings.md](docs/learnings.md) |
| Forks and reruns | [docs/forks.md](docs/forks.md) |
| Review policy | [docs/policy.md](docs/policy.md) |
| CLI | [docs/cli.md](docs/cli.md) |
| Trust model | [SECURITY.md](SECURITY.md) |
| Custom agents | [docs/adding-an-agent.md](docs/adding-an-agent.md) |
| Contributing | [CONTRIBUTING.md](CONTRIBUTING.md) |

## Improve the reviewer

No project telemetry. Turn a missed bug or noisy comment into a small sanitized example and open a PR. See [CONTRIBUTING.md](CONTRIBUTING.md), [evals/cases](evals/cases), and the [MIT license](LICENSE). Agent runtimes and model services have their own terms.
