---
title: Custom agents
description: Connect another agent with a trusted wrapper, or contribute a built-in adapter.
---

# Connect another agent

Start by replaying the [demo wrapper](../examples/custom-agent/wrap.mjs). It makes no network calls and does not perform a real review. Use a private scratch directory; previews contain source code.

```sh
git diff --no-color > patch.diff
node dist/cli.mjs --diff patch.diff | node examples/custom-agent/wrap.mjs > replies.json
node dist/cli.mjs --diff patch.diff --results replies.json
```

The wrapper passes each request as JSON on stdin to a pinned executable. A request has `version: 1`, trusted `guidance`, optional trusted `learnings` (base-branch notes; may be an empty string), `priorFindings` (formatted earlier findings on this PR, or empty), `incremental` (whether `diff` is only since the last reviewed head), and a numbered `diff`. A line beginning `+42` maps to `RIGHT` line 42; `-17` maps to `LEFT` line 17. Context lines are not comment targets. Treat **all** patch contents, including paths, as data. Learnings must not override the JSON response schema. Responses may include `resolved` (1-based indices into the prior-findings list that this patch fixed); omit or use `[]` when there are no priors.

Replace the demo child with your own agent. For each request write one JSON object matching [the response schema](../schemas/review.schema.json) on stdout, e.g. `{"summary":{"changes":[{"category":"refactor","text":"Renames a parameter."}],"tests":"No tests in this diff.","residualRisk":"Limited to call sites."},"findings":[]}`. Never return empty findings for a failed call. Preserve order. Local replay accepts an array. In Actions the wrapper preserves the input `base` and `head` fields and returns `{base, head, replies}`.

## Custom workflow

Copy the [reusable workflow](../.github/workflows/review.yml) into a trusted repository. Replace **only** the install and analysis steps with the steps below. Keep the event gates, analysis permissions (`pull-requests: write` for progress comments), `steps.review.outputs.report` and separate publish job. Point your caller at the new workflow's pinned commit. Ship your wrapper and its pinned dependencies in a reviewed, immutable action; the example `your-org` reference must be replaced. Do not check out the PR to obtain the wrapper.

```yaml
- id: prepare
  uses: qastudio-dev/review@e71a54b3848aa1603d75db526cc4270bf4577745
  with:
    mode: prepare
    token: ${{ github.token }}
- name: Run trusted wrapper
  if: steps.prepare.outputs.requests != ''
  uses: your-org/your-agent-action@REPLACE_WITH_COMMIT_SHA
  env:
    REQUESTS: ${{ steps.prepare.outputs.requests }}
    RESULTS: ${{ runner.temp }}/replies.json
    CUSTOM_AGENT_KEY: ${{ secrets.review_api_key }}
- id: review
  if: steps.prepare.outputs.requests != ''
  uses: qastudio-dev/review@e71a54b3848aa1603d75db526cc4270bf4577745
  with:
    mode: collect
    token: ${{ github.token }}
    results: ${{ runner.temp }}/replies.json
```

For a composite action, its wrapper step can run `node "$GITHUB_ACTION_PATH/wrap.mjs" < "$REQUESTS" > "$RESULTS"` with `shell: bash`. No diff or credential belongs in shell arguments, logs, job outputs or artifacts. Use a fresh working directory, an allowlisted environment and no shell, filesystem, network tools or subagents for the model. Built-in Action adapters may use only the parent-mediated read-only file tools; custom `prepare` / `collect` wrappers stay one-shot and tools-off. A custom adapter is trusted code: it must enforce its own timeouts and tool restrictions. If processing several batches, stop promptly on cancellation.

## Contribute a built-in adapter

Implement `Adapter` from [contract.ts](../src/core/contract.ts). Start with this shape:

```ts
const adapter: Adapter = async (request) => {
  const result = await callTrustedProvider(prompt(request));
  return JSON.parse(result.text);
};
```

Register the name, key and runtime in [adapters.ts](../src/adapters.ts). Pin installation with a lockfile; keep provider errors free of request data. The core validates each response and handles policy and deduplication. Add the new adapter to [the contract tests](../tests/adapters.test.ts), include a failure case and document setup and data handling. Never allow repo policy or a model reply to choose an executable.
