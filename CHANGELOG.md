# Changelog

## v0.1.17 - 2026-12-28

## Upgrade

Prefer the floating major tag so callers stay on the latest v0.x release:

```yaml
uses: qastudio-dev/review/.github/workflows/review.yml@v0
```

For a fixed pin (Dependabot/Renovate, audits), use the full commit SHA:

```yaml
uses: qastudio-dev/review/.github/workflows/review.yml@fc348368c7dac200d273f5f1207c7214d022cd0f
```

Action steps inside the reusable workflow are pinned to `e71a54b3848aa1603d75db526cc4270bf4577745`.

Each release force-moves `v0` to this workflow commit. Watch **Releases** if you pin SHAs instead.

## Changes since previous release

- docs: use the consumer learnings merge secret name
- docs: keep fragment headings and the home link accessible
- docs: add static Review documentation site

## v0.1.16 - 2026-12-28

## Upgrade

Prefer the floating major tag so callers stay on the latest v0.x release:

```yaml
uses: qastudio-dev/review/.github/workflows/review.yml@v0
```

For a fixed pin (Dependabot/Renovate, audits), use the full commit SHA:

```yaml
uses: qastudio-dev/review/.github/workflows/review.yml@08436dd64d2ffe5fd6212e5b15168a5ec4ea492b
```

Action steps inside the reusable workflow are pinned to `2852c1b61043dfbffa328b314939dcbb3fa33d7c`.

Each release force-moves `v0` to this workflow commit. Watch **Releases** if you pin SHAs instead.

## Changes since previous release

- fix(review): fall back to the Actions bot only when GET /user is forbidden
- fix(review): isolate spilled uploads and keep prior coverage honest
- fix(review): keep request slots and spilled review state recoverable
- fix(review): close unlimited-mode report and split gaps
- feat(review): unlimited mode for large PRs
- docs(review): clarify file-tool eval fixtures and live checks
- docs(review): tell agents to read learnings as prior-review guidance
- docs(review): tell consumers to ignore .qastudio in format, review, and deploy
- docs(review): align contributor and review guidance with file tools

## v0.1.15 - 2026-12-22

## Upgrade

Prefer the floating major tag so callers stay on the latest v0.x release:

```yaml
uses: qastudio-dev/review/.github/workflows/review.yml@v0
```

For a fixed pin (Dependabot/Renovate, audits), use the full commit SHA:

```yaml
uses: qastudio-dev/review/.github/workflows/review.yml@ea3dae61d146ddf90cfde0096aa0a60333c7aeea
```

Action steps inside the reusable workflow are pinned to `939fa74ba38dc6a40b0e2f498f9ef41bed3d1038`.

Each release force-moves `v0` to this workflow commit. Watch **Releases** if you pin SHAs instead.

## Changes since previous release

- fix(review): keep split UTF-8 output and abort retry sleeps at the deadline
- fix(review): bound file-tool quotas, deadlines, and MCP framing
- fix(review): follow directory symlinks and truncated trees in file tools
- fix(review): keep file-tool search and MCP replies bounded and ordered
- fix(review): read git blobs so file tools cannot follow secret symlinks
- feat(review): add read-only file tools for cross-file review

## v0.1.14 - 2026-12-21

## Upgrade

Prefer the floating major tag so callers stay on the latest v0.x release:

```yaml
uses: qastudio-dev/review/.github/workflows/review.yml@v0
```

For a fixed pin (Dependabot/Renovate, audits), use the full commit SHA:

```yaml
uses: qastudio-dev/review/.github/workflows/review.yml@b019852e8c800a5f9a7e19d98b5a79bc1ddc5b23
```

Action steps inside the reusable workflow are pinned to `ff58607aff7d130bc5216ca785b356b1d32e7fc3`.

Each release force-moves `v0` to this workflow commit. Watch **Releases** if you pin SHAs instead.

## Changes since previous release

- Keep restated prior findings placed during carry-forward
- Keep new unplaced findings unplaced during carry-forward
- Fix publish rejecting findings on budget-skipped diff lines
- Refresh QA STUDIO wordmarks for Facet Mixed 2.1 S

## v0.1.13 - 2026-12-17

## Upgrade

Prefer the floating major tag so callers stay on the latest v0.x release:

```yaml
uses: qastudio-dev/review/.github/workflows/review.yml@v0
```

For a fixed pin (Dependabot/Renovate, audits), use the full commit SHA:

```yaml
uses: qastudio-dev/review/.github/workflows/review.yml@3e2c16773d9cd4287131c5088b060bad144f385a
```

Action steps inside the reusable workflow are pinned to `b6d54f15ffc1c22eb8a62b5d6de5786e9c828acc`.

Each release force-moves `v0` to this workflow commit. Watch **Releases** if you pin SHAs instead.

## Changes since previous release

- fix(review): parse published markers with mergeConfidence
- feat(review): render categorized What changed bullets

## v0.1.12 - 2026-12-17

## Upgrade

Prefer the floating major tag so callers stay on the latest v0.x release:

```yaml
uses: qastudio-dev/review/.github/workflows/review.yml@v0
```

For a fixed pin (Dependabot/Renovate, audits), use the full commit SHA:

```yaml
uses: qastudio-dev/review/.github/workflows/review.yml@c54859518088436b7a279b2c7e9096138e2232ba
```

Action steps inside the reusable workflow are pinned to `be6b222decf35dd5ec7f16234152e731686b562d`.

Each release force-moves `v0` to this workflow commit. Watch **Releases** if you pin SHAs instead.

## Changes since previous release

- Replace PR progress GIF with theme-aware QA bar SVGs

## v0.1.11 - 2026-12-17

## Upgrade

Prefer the floating major tag so callers stay on the latest v0.x release:

```yaml
uses: qastudio-dev/review/.github/workflows/review.yml@v0
```

For a fixed pin (Dependabot/Renovate, audits), use the full commit SHA:

```yaml
uses: qastudio-dev/review/.github/workflows/review.yml@6c901e0268961dc654e4de857838d8278844626d
```

Action steps inside the reusable workflow are pinned to `0226a61ddd5b917fc9380b0cb6bf11e9ffc58a7e`.

Each release force-moves `v0` to this workflow commit. Watch **Releases** if you pin SHAs instead.

## Changes since previous release

- chore: rebuild committed dist bundles after risk/context fixes
- fix: align risk path segments and mixed issue-ref order
- fix: address review feedback on risk scoring and issue context
- feat: stronger multi-repo reviews via packs, context, and risk batching

## v0.1.10 - 2026-12-16

## Upgrade

Prefer the floating major tag so callers stay on the latest v0.x release:

```yaml
uses: qastudio-dev/review/.github/workflows/review.yml@v0
```

For a fixed pin (Dependabot/Renovate, audits), use the full commit SHA:

```yaml
uses: qastudio-dev/review/.github/workflows/review.yml@28f26d27e5db13af21867c66ed6522c293129cc3
```

Action steps inside the reusable workflow are pinned to `f2328d71f525ded4852d9db9fc3674573b4135ef`.

Each release force-moves `v0` to this workflow commit. Watch **Releases** if you pin SHAs instead.

## Changes since previous release

- fix: use full QA STUDIO wordmark in review comments
- fix: theme-aware QA mark for light and dark GitHub

## v0.1.9 - 2026-12-16

## Upgrade

Prefer the floating major tag so callers stay on the latest v0.x release:

```yaml
uses: qastudio-dev/review/.github/workflows/review.yml@v0
```

For a fixed pin (Dependabot/Renovate, audits), use the full commit SHA:

```yaml
uses: qastudio-dev/review/.github/workflows/review.yml@d7b6c6111c34c2c2d5bb3e2b42dc2114a626808b
```

Action steps inside the reusable workflow are pinned to `ac1a669a2a3ebd79d3ae66993a6245785afaf1ce`.

Each release force-moves `v0` to this workflow commit. Watch **Releases** if you pin SHAs instead.

## Changes since previous release

- fix: harden against JSON Schema echo and document learnings ignore

## v0.1.8 - 2026-12-16

## Upgrade

Prefer the floating major tag so callers stay on the latest v0.x release:

```yaml
uses: qastudio-dev/review/.github/workflows/review.yml@v0
```

For a fixed pin (Dependabot/Renovate, audits), use the full commit SHA:

```yaml
uses: qastudio-dev/review/.github/workflows/review.yml@5753456af7c335000fd6937ae5bdf30494453ec7
```

Action steps inside the reusable workflow are pinned to `7d838418b3d8680c07413bd30e912e45fe3025b6`.

Each release force-moves `v0` to this workflow commit. Watch **Releases** if you pin SHAs instead.

## Changes since previous release

- style: update QA Studio mark and action branding

## v0.1.7 - 2026-12-16

## Upgrade

Prefer the floating major tag so callers stay on the latest v0.x release:

```yaml
uses: qastudio-dev/review/.github/workflows/review.yml@v0
```

For a fixed pin (Dependabot/Renovate, audits), use the full commit SHA:

```yaml
uses: qastudio-dev/review/.github/workflows/review.yml@9d150cd50c53cf82df079a51a022bf17fd4fc480
```

Action steps inside the reusable workflow are pinned to `b6b1b45597faff53c966c0be3d2629950b8b284e`.

Each release force-moves `v0` to this workflow commit. Watch **Releases** if you pin SHAs instead.

## Changes since previous release

- fix(learn): retry HTTP 429 for mutating GitHub methods too
- fix(learn): scope GitHub retries to safe methods
- docs(learnings): document merge PAT setup vs create token
- fix(learn): retry transient GitHub fetch errors after curator idle

## v0.1.6 - 2026-12-16

## Upgrade

Prefer the floating major tag so callers stay on the latest v0.x release:

```yaml
uses: qastudio-dev/review/.github/workflows/review.yml@v0
```

For a fixed pin (Dependabot/Renovate, audits), use the full commit SHA:

```yaml
uses: qastudio-dev/review/.github/workflows/review.yml@1aa7532b56fdf7dfa6321abbe9a5acdec95a9ef8
```

Action steps inside the reusable workflow are pinned to `3ca2355b99cbf1906a72ae1aba58f78ca4900fd9`.

Each release force-moves `v0` to this workflow commit. Watch **Releases** if you pin SHAs instead.

## Changes since previous release

- Fix ignore-only PRs still marked incomplete
- Improve PR review comment clarity and coverage status

## v0.1.5 - 2026-12-16

## Upgrade

Prefer the floating major tag so callers stay on the latest v0.x release:

```yaml
uses: qastudio-dev/review/.github/workflows/review.yml@v0
```

For a fixed pin (Dependabot/Renovate, audits), use the full commit SHA:

```yaml
uses: qastudio-dev/review/.github/workflows/review.yml@6bfe063c41e91ae7664763af2543ca62fed97860
```

Action steps inside the reusable workflow are pinned to `0723e81b5a2de7b977276911125b528c631ee43c`.

Each release force-moves `v0` to this workflow commit. Watch **Releases** if you pin SHAs instead.

## Changes since previous release

- Keep findings: null as a hard schema failure.
- chore: retrigger PR review after flaky grok schema failure
- Log sanitized schema failures and recover common model drift.
- fix(docs): restore valid learning kind in README example
- docs: make README setup path easy to follow
- chore: retrigger PR review after flaky grok schema failure
- docs: add agent prompt to generate PR review workflow

## v0.1.4 - 2026-12-16

## Upgrade

Prefer the floating major tag so callers stay on the latest v0.x release:

```yaml
uses: qastudio-dev/review/.github/workflows/review.yml@v0
```

For a fixed pin (Dependabot/Renovate, audits), use the full commit SHA:

```yaml
uses: qastudio-dev/review/.github/workflows/review.yml@941aacce91156ff51f7e97d8c10ee7987ac6a5df
```

Action steps inside the reusable workflow are pinned to `31a56808b0783a408a43047767ce2b0e059271f3`.

Each release force-moves `v0` to this workflow commit. Watch **Releases** if you pin SHAs instead.

## Changes since previous release

- fix(review): log sanitized schema diagnostics on invalid agent replies, and recover common model drift (extra keys, line/side/severity coercion)
- fix(review): tolerate broken parse-diff ESM default under tsx without unbundling it from dist
- fix(review): tolerate trailing prose in model JSON replies
- feat(review): float major tag v0 for always-latest Action pins

## v0.1.3 - 2026-12-16

## Upgrade

Consumer repositories pin **commit SHAs** (not floating branches). Update your caller workflow to:

```yaml
uses: qastudio-dev/review/.github/workflows/review.yml@15c47f5da63f5d476e0a65bd121ae048ec999673
```

Action steps inside the reusable workflow are pinned to `0a79163cab4a7c4239eee80ae1e0e11bed6467e2`.

Watch **Releases** on this repository (or enable Dependabot/Renovate for GitHub Actions) to hear about the next pin bump.

## Changes since previous release

- Replace sticky progress spinner with wave-bars GIF

## v0.1.2 - 2026-12-16

## Upgrade

Consumer repositories pin **commit SHAs** (not floating branches). Update your caller workflow to:

```yaml
uses: qastudio-dev/review/.github/workflows/review.yml@df1610cd9ceed190821d64e4e1e36413491aca3c
```

Action steps inside the reusable workflow are pinned to `102a75fa697e62edc58de520a97921f060fafa65`.

Watch **Releases** on this repository (or enable Dependabot/Renovate for GitHub Actions) to hear about the next pin bump.

## Changes since previous release

- Count truncation sentinel toward Coverage unlisted math
- Make advisory review comments easier to skim
- Stop yielded progress runs from reclaiming sticky comments
- Harden sticky progress ownership across cancelled runs
- Collapse sticky progress comments across interrupted heads
- Use an animated GIF for sticky progress comments
- Improve learn failure logging and wire learnings merge token

## v0.1.1 - 2026-12-15

## Upgrade

Consumer repositories pin **commit SHAs** (not floating branches). Update your caller workflow to:

```yaml
uses: qastudio-dev/review/.github/workflows/review.yml@e77485eb96cbd9c5350f1e758a92d95ab3eb351b
```

Action steps inside the reusable workflow are pinned to `1411228d868c4793fdcf1915710cf5138b23ddec`.

Watch **Releases** on this repository (or enable Dependabot/Renovate for GitHub Actions) to hear about the next pin bump.

## Changes since previous release

- Make advisory review comments easier to skim (Verdict, What changed, Coverage with skipped paths).
- Reuse one sticky progress comment across interrupted head SHAs.
- Use an animated GIF spinner in sticky progress comments.
- Clarify learn/adapter network failures in CI logs and wire dogfood learnings auto-merge token.
- Fix PR review startup failure from unknown reusable secret
- Improve review progress UX and auto-merge learnings PRs

## v0.1.0 - 2026-12-15

## Upgrade

Consumer repositories pin **commit SHAs** (not floating branches). Update your caller workflow to:

```yaml
uses: qastudio-dev/review/.github/workflows/review.yml@3ed5bd20795936375a9fbc213d57dc1fbce48147
```

Action steps inside the reusable workflow are pinned to `a20a43504cc6ba4451c20fb0021f1e6f842ac1a2`.

Watch **Releases** on this repository (or enable Dependabot/Renovate for GitHub Actions) to hear about the next pin bump.

## Changes since previous release

- Clarify learn/adapter network failures in CI logs and wire dogfood learnings auto-merge token.
- Replace fake progress percentages with an indeterminate loading indicator.
- Open learnings on unique `qa-studio/learnings-<pr>-<shortsha>` branches and optionally squash-merge via `learnings_merge_token`.
- Dogfood `pr-review.yml` wires `learnings_merge_token` only after the reusable workflow pin declares that secret.
- Resume releases when pins are already current and fix merge diffs.
- Harden release cutting against missing tags and non-main runs.
- Address review feedback on pin refresh automation.
- Automate pin refresh and GitHub Releases on main.
- Add merge confidence risk and readiness to advisory reviews.
- Raise default per-request agent timeout to 30 minutes.
- Add per-PR memory and incremental re-review on new commits.
- Pin reusable workflow for personality dogfood.
- Pin action SHA for warmer review presentation.
- Document Actions setting required to open learnings PRs
- Fix presentation test assertion for unverified paths
- Fix unplaced path escaping inside markdown code spans
- Fix github test types for inline comment bodies
- Warm up review and progress comment presentation
- Enable learnings dogfood and pin reusable workflow
- Pin action SHA for learnings and progress release
- Make dist allowlist pragmas part of the build
- Add opt-in repo learnings and granular PR review progress
- Default per-request timeout to 20 minutes.
- Raise default agent timeout to 600s for grok-4.7.
- Default Grok Build model to grok-4.7.
- Dogfood PR review on this repo with GROK_BUILD_API_KEY.
- Pin example caller workflow to the updated reusable workflow.
- Pin reusable workflow action uses to the grok adapter ops SHA.
- Improve grok adapter timeouts, failure logs, and publish gate.
- Stop passing systemPrompt to the Grok Build SDK.
- Clarify that Grok workflow example needs post-release pins.
- Fix dist to match clean build after Grok Build rename.
- Rename Cursor adapter branding to Grok Build.
- Address review feedback on Svelte fixtures and framework notes
- Add CodeRabbit configuration for this repository
- Position the product as an open-source CodeRabbit-style reviewer
- Fix committed dist to match clean build output
- Teach the reviewer common Svelte 5 agent pitfalls
- Document Cursor-first setup, privacy, custom adapters and the pinned release checklist
- Pin all reviewer jobs to the tested Composer-compatible bundle
- Exercise the bundled reviewer offline and add sanitized contributor evaluations
- Support Composer responses with local schema checks and preserve bundled dependency notices
- Add Cursor-first caller with automatic same-repo reviews and manual SHA dispatch
- Pin the reusable review workflow to a bundled action with least-privilege jobs
- Bundle the revision-gated action with separate review and GitHub publishing modes
- Connect isolated Cursor and Claude Code runtimes and compatible Chat Completions endpoints
- Define QA Studio Review contract, bounded diff batches and offline replay CLI
- Initialize project

Release notes for the GitHub Action and reusable workflow. Prefer `@v0` to track the latest 0.x release automatically; each GitHub Release also lists the exact SHA pin. npm package versions are tracked separately until `@qastudio-dev/review` is published.
