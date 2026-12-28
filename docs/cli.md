---
title: CLI
description: Preview and run QA Studio Review locally. Local runs never post to GitHub.
---

# Try it locally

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

Local CLI reviews stay on the supplied diff. They do not load `.qastudio/learnings/` and do not start the Action file-tool broker.
