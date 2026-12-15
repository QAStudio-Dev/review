# Release checklist

The initial package is a release candidate, not a published npm package or Marketplace listing. The GitHub caller and action pins are different because a workflow cannot contain its own future commit hash.

1. Run `npm ci`, `npm run check`, `npm run build`, `npm test`, `npm run eval` and `actionlint .github/workflows/*.yml examples/review.yml`. Check `git status --porcelain -- dist schemas` for stale bundles. Inspect `npm pack --dry-run`. Install the tarball in a clean directory and exercise `qa-review --help` and both `--install` paths.
2. Make the **full history** available at `qastudio-dev/review` on GitHub. The current pins refer to real commits in this history. If importing a snapshot or using another organization, replace the owner/repository and generate fresh pins:
   - Commit the tested action including `dist/`, `action.yml` and `runtimes/`. Pin every `uses` for this action in `.github/workflows/review.yml` and `docs/adding-an-agent.md` to its full SHA.
   - Commit the reusable workflow. Pin `examples/review.yml` to that workflow commit. Ensure both commits remain reachable after merge. Do not squash away pinned commits.
3. **Live checks required before tagging:** use a disposable GitHub repository with Actions enabled, write permission for review comments, a fork and a budget-limited provider key. Merge the caller into the default branch. Do not put the key in a fork.
   - With Grok Build (`adapter: grok`), propose the change from `evals/cases/zero-discount.json` in a same-repository PR. Inspect the actual review, head SHA and line placement. Rerun and check for no duplicate. Try the safe variant and compare the results.
   - Open a fork PR. Confirm the analysis job skips and provider usage does not change. Push another commit, dispatch with the old SHA and verify rejection before billing. Dispatch with the current SHA and verify a single advisory review. Push during analysis and verify stale results aren't published.
   - Repeat the adapter smoke check with Claude Code and a compatible endpoint. Record model IDs, review quality, failures and costs, not prompts or keys. Confirm no review is posted on missing credentials or malformed results.
4. Only after these checks pass, choose a release tag and publish the pinned caller reference in release notes. npm publication requires control of the `@qastudio-dev` scope separately from the GitHub organization.

5. **Learnings + progress pin dance:** after merging a feature that changes `action.yml` / `dist/` / the reusable workflow, refresh pins in order: (1) commit the built action, (2) retarget every `uses: qastudio-dev/review@…` inside `.github/workflows/review.yml` (and `docs/adding-an-agent.md`) to that action SHA, (3) commit the reusable workflow, (4) retarget `examples/review.yml` and `.github/workflows/pr-review.yml` to the workflow SHA. Dogfood on `QAStudio-Dev/review` may set `enable_learnings` / `enable_learnings_pr` to true once those pins are live; keep example defaults aligned with that choice. Progress comments need no flag; confirm a multi-batch PR updates and then clears the sticky comment.

Keyless tests use simulated agents and a local GitHub API. They cannot establish real model access, quality, billing, GitHub permission policy or cross-repository resolution.
