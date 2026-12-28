---
title: Choose an agent
description: Configure Grok Build, Claude Code, or an OpenAI-compatible provider for QA Studio Review.
---

# Choose an agent

Change **only** `with` and `secrets` on the caller job. Pass one named secret — never `secrets: inherit`. Use a model ID your account supports.

## Grok Build

Default in the example · [API keys](https://docs.grok.com/build/agents-window/security/api-keys) · secret `GROK_BUILD_API_KEY`:

```yaml
with:
  adapter: grok
  model: grok-4.7
  timeout_ms: "1800000" # optional; per-request ms (30s–60m, default 30m)
secrets:
  review_api_key: ${{ secrets.GROK_BUILD_API_KEY }}
```

## Claude Code

Secret `ANTHROPIC_API_KEY`:

```yaml
with:
  adapter: claude-code
  model: sonnet
secrets:
  review_api_key: ${{ secrets.ANTHROPIC_API_KEY }}
```

## OpenAI-compatible

Chat Completions JSON in `choices[0].message.content` · secret `OPENAI_API_KEY`:

```yaml
with:
  adapter: openai-compatible
  model: gpt-5-mini
  base_url: https://api.openai.com/v1
secrets:
  review_api_key: ${{ secrets.OPENAI_API_KEY }}
```

`base_url` defaults to the URL above. For another provider, use its API root including the version — not `/chat/completions`. Another CLI: [adding an agent](adding-an-agent.md).

## Timeouts and runtime notes

With `maxRequests: 0` (unlimited), batches scale with diff size — roughly one per 48 KiB — so size `timeout-minutes` from the diff instead. `timeout_ms` caps each agent batch, not the whole job. Large PRs may run several batches; keep the reusable workflow’s analyze `timeout-minutes` above `timeout_ms × maxRequests`.

Grok runs via the [Grok Build TypeScript SDK](https://docs.grok.com/build/agents-window/sdk/typescript) on the runner. Built-in shell, edit, and subagent tools stay off. The Action may offer three parent-mediated read-only tools (`read_file`, `list_dir`, `search`) so the model can inspect unchanged callers and full files at the pinned base and head SHAs. The model process never receives the GitHub token. The npm package is still `@cursor/sdk`. Model usage and runner time can incur charges. Only enable automatic reviews where branch writers are trusted.
