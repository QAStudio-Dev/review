---
title: Contributing
description: Add eval cases, improve adapters, and follow the maintainer release path for QA Studio Review.
---

# Contributing

Bring a small example of a missed bug, a false positive, or an integration that makes another agent useful. No model key is required to contribute. <!-- pragma: allowlist secret -->

The GitHub source for this page is [CONTRIBUTING.md](https://github.com/QAStudio-Dev/review/blob/main/CONTRIBUTING.md).

## Reproduce a review

Use Node 22.13+ on Linux or macOS. From a trusted checkout:

```sh
npm ci
npm run check
npm run build
npm test
npm run eval
```

The build generates `dist/` and `schemas/review.schema.json`; commit them with source changes. Do not hand-edit generated files. The tests exercise the bundled CLI and action with fake agent processes and a local GitHub API stand-in.

Docs site:

```sh
npm ci --prefix website
npm run docs:dev
```

## Share an example, not your repository

1. Recreate the behavior in a **synthetic**, minimal unified diff. Remove real identifiers, private code, secrets, logs and customer information. Only submit content you can license under MIT.
2. Copy a case in [evals/cases](https://github.com/QAStudio-Dev/review/tree/main/evals/cases). Include the reason, one small diff and the expected comments. Use one comment per expected changed line, medium or high severity. For a false positive use `expected: []`. A pair of nearly identical broken and safe cases is especially useful. <!-- pragma: allowlist secret -->
3. Framework-wide agent pitfalls (for example Svelte 5 reactivity, Prisma reset, auth/CSRF) belong in `src/core/frameworks/*` packs plus matching eval cases, not only in a consuming repo's `guidance`. Register new packs from `src/core/frameworks/index.ts`.
4. Run `npm run eval`. Offline replay feeds the expected answers through policy and placement, not a model. Check that paths and sides match and nothing is skipped.
5. Open a PR explaining the behavior, expected fix and test results. Keep changes to prompts, adapters or filters focused. See [adding an agent](adding-an-agent.md).

For an **optional paid** comparison, inspect the cases and code first, install the relevant runtime, and set the provider key in your environment. Never supply keys to an untrusted branch.

```sh
node dist/cli.mjs --install grok
npm run eval -- --live --adapter grok --model grok-4.7
```

Use the same adapter flags as the CLI. Compare runs using the same case set. The score matches path, side and line; a wrong diagnosis on the right line can still count as a match. Read the issues before drawing conclusions. Usage is reported only when returned by the provider; the tool reports how many batches supplied token counts. Don't post raw transcripts.

Live CLI evals stay diff-only. They do not start the Action file-tool broker, so they cannot score whether a model reads an unchanged caller or the rest of a changed file. Cover broker behavior with the Action unit tests. A GitHub Actions review of [`evals/cases/cross-file-tax-dropped.json`](https://github.com/QAStudio-Dev/review/blob/main/evals/cases/cross-file-tax-dropped.json) can check that a finding still anchors to the changed checkout line and that the job does not check out or execute PR code. That fixture is only the checkout diff; the unchanged helper belongs on the base as `src/tax.ts`. A correct finding alone does not prove the model read the helper, because the diff already shows the dropped `tax` call.

## Maintainers

Review generated changes and the pinned dependencies. After a merge to `main` that changes the action or reusable workflow, [Refresh pins](https://github.com/QAStudio-Dev/review/blob/main/.github/workflows/refresh-pins.yml) retargets both pin groups automatically and publishes a GitHub Release (changelog + caller SHA) so downstream repos can update. That workflow requires the `PIN_REFRESH_TOKEN` repository secret (Contents + Workflows write; add Pull requests write if the same secret is passed as `learnings_merge_token`). For a manual catch-up, run **Actions → Refresh pins** (force only when pins lag content), or follow the [release checklist](https://github.com/QAStudio-Dev/review/blob/main/docs/release.md).

No project telemetry. Turn a missed bug or noisy comment into a small sanitized example and open a PR. See also [evals/cases](https://github.com/QAStudio-Dev/review/tree/main/evals/cases) and the [MIT license](https://github.com/QAStudio-Dev/review/blob/main/LICENSE). Agent runtimes and model services have their own terms.
