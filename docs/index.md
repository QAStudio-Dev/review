---
title: Overview
description: Open-source advisory pull request review in GitHub Actions. Your coding agent, your API key, no GitHub App or QA Studio account.
---

# QA Studio Review

**Open-source code review. Your agent. Your keys.**

Advisory PR reviews in GitHub Actions: your coding agent, your API key, inline comments with trigger / impact / fix. No GitHub App, QA Studio account, or hosted reviewer service.

> **Release candidate.** Callers use `qastudio-dev/review` on GitHub. Prefer `@v0`. The local CLI works from a checkout of this repository. See the [trust model](../SECURITY.md) before enabling secrets.

## What you get

- Reviews run on **your** GitHub Actions runner
- One Actions secret for Grok Build, Claude Code, or an OpenAI-compatible provider
- QA Studio has **no receiving service** for your code or secrets
- Findings are **advisory**. The action never posts GitHub approve or request-changes

## Start here

1. [Set up the workflow](setup.md) with an agent prompt or by copying the example caller.
2. [Choose an agent](agents.md) and add the matching Actions secret.
3. [Pin `@v0`](releases.md) so callers track compatible releases.
4. Read the [trust model](../SECURITY.md) before enabling secrets.

## Docs

| Topic | What it covers |
| --- | --- |
| [Setup](setup.md) | Agent prompt, copy-example path, human checklist |
| [Agent setup prompt](setup-prompt.md) | Prompt to paste into Cursor, Claude Code, Codex, or Grok Build |
| [Choose an agent](agents.md) | Grok Build, Claude Code, OpenAI-compatible endpoints |
| [Pin and releases](releases.md) | `@v0`, SHA pins, changelog |
| [What a review looks like](review-output.md) | Progress comment, verdict, coverage, risk labels |
| [Repo learnings](learnings.md) | Optional `.qastudio/learnings/` notes |
| [Forks and reruns](forks.md) | Manual fork review and per-PR memory |
| [Review policy](policy.md) | `.qastudio/review.yml`, framework notes, coverage |
| [CLI](cli.md) | Local preview and review |
| [Trust model](../SECURITY.md) | Secrets, file tools, data flow |
| [Custom agents](adding-an-agent.md) | Wrappers and built-in adapters |
| [Contributing](contributing.md) | Evals, examples, maintainer notes |

Source: [github.com/QAStudio-Dev/review](https://github.com/QAStudio-Dev/review) · [Releases](https://github.com/QAStudio-Dev/review/releases) · [QA Studio](https://qastudio.dev) <!-- pragma: allowlist secret -->
