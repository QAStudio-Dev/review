---
title: Review policy
description: Optional .qastudio/review.yml settings, framework notes, and how coverage works.
---

# Review policy

Optional `.qastudio/review.yml` on the **base** revision (defaults shown):

```yaml
ignore: [] # e.g. [".qastudio/learnings/**", "docs/**", "**/*.snap"]
guidance: "" # e.g. "Check rounding of monetary amounts."
minSeverity: medium # low | medium | high
maxComments: 5 # 1–50; highest severity first
maxInputBytes: 96000 # 1024–10000000, or 0 for unlimited; numbered diff, excluding instructions
maxRequests: 4 # 0–500 agent invocations (0 = unlimited), not a provider billing cap
```

Matching paths get built-in **Framework notes** (do not count against `guidance`): Svelte / SvelteKit, Prisma / migrations, and auth / sessions / API keys. App-specific extras: [`examples/svelte-guidance.yml`](https://github.com/QAStudio-Dev/review/blob/main/examples/svelte-guidance.yml) and [`examples/stack-guidance.yml`](https://github.com/QAStudio-Dev/review/blob/main/examples/stack-guidance.yml).

Example Svelte guidance file:

```yaml
ignore: []
guidance: |
  Prefer runes and $app/state over export let, on:click, and $app/stores in new code.
  Guard client fetches with a request generation so stale responses cannot win.
  After invalidateAll, if keyed list children show stale rows, reset their pagination markers.
minSeverity: medium
maxComments: 5
```

Analyze also injects **PR title, description, and linked same-repo issue text** (capped, labeled untrusted). Large PRs prioritize high-risk paths (auth, schema, public API, reporters) when `maxRequests` / `maxInputBytes` force partial coverage. Set `maxInputBytes: 0` and `maxRequests: 0` to review a whole PR regardless of size: the total budget and request cap are dropped, and hunks larger than the per-request guard are split into whole-line pieces instead of skipped.

The reviewer uses GitHub’s `base...head` compare (up to 300 files) for the patch, then may read other repository files at the pinned base or head SHA through the read-only tools described in [Choose an agent](agents.md). It does not check out a working tree. Binaries, incomplete patches, common generated paths, lockfiles, and a few sensitive filenames are skipped in the diff. File tools separately deny traversal, secret filenames, binaries, and oversized files; they can still read ordinary text lockfiles or generated files that the diff skipped. Batches hold whole hunks up to 48,000 bytes; in unlimited mode, oversized hunks are split. Skipped paths show under **Coverage**. Unplaceable findings appear with unverified locations. File-tool reads are capped per batch and are sent to the chosen provider with the rest of the review input. Local CLI reviews stay diff-only.

Ignore paths skip files in the diff. They do not block the read-only file tools, and ignore patterns are not secret detection.
