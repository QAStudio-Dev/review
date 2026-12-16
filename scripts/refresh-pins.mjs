#!/usr/bin/env node
/**
 * Refresh SHA pins for the published action and reusable workflow.
 *
 * Pin groups (must stay internally consistent):
 * - action: `.github/workflows/review.yml`, `docs/adding-an-agent.md` (full SHAs)
 * - workflow callers: `examples/review.yml`, `.github/workflows/pr-review.yml`
 *   (prefer floating major `@v0`; SHA pins are still rewritten when present)
 *
 * Order matches docs/release.md: pin the action first, commit, then cut a
 * release that moves `v0`. SHA-pinned callers are rewritten when needed.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ACTION_PIN_FILES = [
  ".github/workflows/review.yml",
  "docs/adding-an-agent.md",
];

export const WORKFLOW_PIN_FILES = [
  "examples/review.yml",
  ".github/workflows/pr-review.yml",
];

/** Paths whose content changes mean the published action moved. */
export const ACTION_TRIGGER_PATHS = [
  "action.yml",
  "build.mjs",
  "package.json",
  "package-lock.json",
  "dist/",
  "runtimes/",
  "schemas/",
  "src/",
];

export const REUSABLE_WORKFLOW_PATH = ".github/workflows/review.yml";
export const PIN_REFRESH_PREFIX = "chore(review): refresh ";
export const CHANGELOG_PREFIX = "chore(review): changelog for ";
export const DEFAULT_REPO_SLUG = "qastudio-dev/review";

const ZERO_SHA = "0".repeat(40);
const FULL_SHA = /^[a-f0-9]{40}$/;

export function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function repoSlug(env = process.env, root = process.cwd()) {
  const fromEnv = env.GITHUB_REPOSITORY?.trim();
  if (fromEnv) return fromEnv.toLowerCase();
  try {
    const url = git(root, ["remote", "get-url", "origin"]);
    const match = url.match(/[:/]([^/]+\/[^/]+?)(?:\.git)?$/i);
    if (match) return match[1].toLowerCase();
  } catch {
    // fall through
  }
  return DEFAULT_REPO_SLUG;
}

export function actionPinRegex(slug) {
  return new RegExp(
    `(uses:\\s*${escapeRegExp(slug)})@[a-f0-9]{40}\\b(?!\\/)`,
    "gi",
  );
}

export function workflowPinRegex(slug) {
  return new RegExp(
    `(uses:\\s*${escapeRegExp(slug)}\\/\\.github\\/workflows\\/review\\.yml)@[a-f0-9]{40}\\b`,
    "gi",
  );
}

export function isPinRefreshMessage(message = "") {
  return message.startsWith(PIN_REFRESH_PREFIX);
}

export function isAutomationMessage(message = "") {
  return isPinRefreshMessage(message) || message.startsWith(CHANGELOG_PREFIX);
}

export function assertSha(sha, label = "sha") {
  if (!FULL_SHA.test(sha)) {
    throw new Error(
      `Expected ${label} to be a 40-character lowercase hex SHA.`,
    );
  }
  return sha;
}

export function rewriteActionPins(text, sha, slug = DEFAULT_REPO_SLUG) {
  assertSha(sha);
  return text.replace(actionPinRegex(slug), `$1@${sha}`);
}

export function rewriteWorkflowPins(text, sha, slug = DEFAULT_REPO_SLUG) {
  assertSha(sha);
  return text.replace(workflowPinRegex(slug), `$1@${sha}`);
}

export function readPinnedActionSha(text, slug = DEFAULT_REPO_SLUG) {
  const match = text.match(
    new RegExp(`uses:\\s*${escapeRegExp(slug)}@([a-f0-9]{40})\\b(?!\\/)`, "i"),
  );
  return match?.[1] ?? null;
}

export function readPinnedWorkflowSha(text, slug = DEFAULT_REPO_SLUG) {
  const match = text.match(
    new RegExp(
      `uses:\\s*${escapeRegExp(slug)}/\\.github/workflows/review\\.yml@([a-f0-9]{40})\\b`,
      "i",
    ),
  );
  return match?.[1] ?? null;
}

/** Workflow caller ref: full SHA or floating major/tag (`v0`). */
export function readPinnedWorkflowRef(text, slug = DEFAULT_REPO_SLUG) {
  const match = text.match(
    new RegExp(
      `uses:\\s*${escapeRegExp(slug)}/\\.github/workflows/review\\.yml@([^\\s#]+)`,
      "i",
    ),
  );
  return match?.[1] ?? null;
}

export function isFloatingMajorRef(ref) {
  return Boolean(ref && /^v\d+$/i.test(ref));
}

export function resolveGitRef(root, ref) {
  if (!ref) return null;
  if (FULL_SHA.test(ref)) return ref;
  try {
    const sha = git(root, ["rev-parse", `${ref}^{commit}`]).toLowerCase();
    return FULL_SHA.test(sha) ? sha : null;
  } catch {
    return null;
  }
}

export function latestSemverTagSha(root) {
  try {
    const tags = git(root, ["tag", "-l", "v*", "--sort=-v:refname"])
      .split("\n")
      .filter(Boolean)
      .filter((name) => /^v\d+\.\d+\.\d+$/.test(name));
    if (!tags[0]) return null;
    return resolveGitRef(root, tags[0]);
  } catch {
    return null;
  }
}

export function normalizePinRefs(text) {
  return text.replace(/@[a-f0-9]{40}\b/gi, "@PIN");
}

export function isActionTriggerPath(filePath) {
  const normalized = filePath.replaceAll("\\", "/");
  return ACTION_TRIGGER_PATHS.some((prefix) =>
    prefix.endsWith("/")
      ? normalized === prefix.slice(0, -1) || normalized.startsWith(prefix)
      : normalized === prefix,
  );
}

/**
 * @param {{ files: string[], reviewWorkflowBefore?: string, reviewWorkflowAfter?: string }} input
 * @returns {{ refreshAction: boolean, refreshWorkflow: boolean, reason: string }}
 */
export function classifyChanges(input) {
  const files = input.files.map((f) => f.replaceAll("\\", "/"));
  const actionTouched = files.some(isActionTriggerPath);
  let workflowLogicTouched = !1;

  if (files.includes(REUSABLE_WORKFLOW_PATH)) {
    const before = input.reviewWorkflowBefore ?? "";
    const after = input.reviewWorkflowAfter ?? "";
    workflowLogicTouched = normalizePinRefs(before) !== normalizePinRefs(after);
  }

  if (actionTouched) {
    return {
      refreshAction: true,
      refreshWorkflow: true,
      reason: "action content changed",
    };
  }
  if (workflowLogicTouched) {
    return {
      refreshAction: !1,
      refreshWorkflow: true,
      reason: "reusable workflow logic changed",
    };
  }
  return {
    refreshAction: !1,
    refreshWorkflow: !1,
    reason: "no pin-triggering content changes",
  };
}

function parseArgs(argv) {
  const args = {
    command: "plan",
    before: "",
    sha: "",
    root: process.cwd(),
    commit: !1,
    force: !1,
  };
  const positionals = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--before") args.before = argv[++i] ?? "";
    else if (arg === "--sha") args.sha = argv[++i] ?? "";
    else if (arg === "--root") args.root = argv[++i] ?? args.root;
    else if (arg === "--commit") args.commit = true;
    else if (arg === "--force") args.force = true;
    else if (arg.startsWith("-")) {
      throw new Error(`Unknown flag: ${arg}`);
    } else positionals.push(arg);
  }
  if (positionals[0]) args.command = positionals[0];
  return args;
}

function git(root, gitArgs) {
  return execFileSync("git", gitArgs, {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

export function resolveActionContentSha(root, tip) {
  const paths = ACTION_TRIGGER_PATHS.map((prefix) =>
    prefix.endsWith("/") ? prefix.slice(0, -1) : prefix,
  );
  try {
    const found = git(root, ["log", "-1", "--format=%H", tip, "--", ...paths]);
    if (FULL_SHA.test(found)) return found;
  } catch {
    // fall through
  }
  return tip;
}

function listChangedFiles(root, before, sha) {
  if (!before || before === ZERO_SHA) {
    try {
      git(root, ["rev-parse", `${sha}^`]);
      return git(root, [
        "diff-tree",
        "-m",
        "--first-parent",
        "--no-commit-id",
        "--name-only",
        "-r",
        sha,
      ])
        .split("\n")
        .filter(Boolean);
    } catch {
      try {
        return git(root, [
          "diff-tree",
          "--no-commit-id",
          "--name-only",
          "-r",
          "--root",
          sha,
        ])
          .split("\n")
          .filter(Boolean);
      } catch {
        return [];
      }
    }
  }
  return git(root, ["diff", "--name-only", `${before}...${sha}`])
    .split("\n")
    .filter(Boolean);
}

function readAt(root, ref, filePath) {
  try {
    return git(root, ["show", `${ref}:${filePath}`]);
  } catch {
    return "";
  }
}

function readFile(root, filePath) {
  return fs.readFileSync(path.join(root, filePath), "utf8");
}

function writeFile(root, filePath, contents) {
  fs.writeFileSync(path.join(root, filePath), contents);
}

function applyRewrites(root, files, rewrite) {
  const changed = [];
  for (const filePath of files) {
    const absolute = path.join(root, filePath);
    if (!fs.existsSync(absolute)) continue;
    const before = readFile(root, filePath);
    const after = rewrite(before);
    if (after !== before) {
      writeFile(root, filePath, after);
      changed.push(filePath);
    }
  }
  return changed;
}

function commitIfNeeded(root, message, files) {
  if (!files.length) return null;
  git(root, ["add", "--", ...files]);
  const staged = git(root, ["diff", "--cached", "--name-only"]);
  if (!staged) return null;
  git(root, ["commit", "-m", message]);
  return git(root, ["rev-parse", "HEAD"]);
}

function pinnedActionShaAt(root, ref, slug) {
  return readPinnedActionSha(readAt(root, ref, REUSABLE_WORKFLOW_PATH), slug);
}

function resolvePublishedShas(root, tip, slug) {
  const caller =
    readAt(root, tip, "examples/review.yml") ||
    (fs.existsSync(path.join(root, "examples/review.yml"))
      ? readFile(root, "examples/review.yml")
      : "") ||
    readAt(root, tip, ".github/workflows/pr-review.yml") ||
    (fs.existsSync(path.join(root, ".github/workflows/pr-review.yml"))
      ? readFile(root, ".github/workflows/pr-review.yml")
      : "");
  const ref = readPinnedWorkflowRef(caller, slug);
  let workflowSha = null;
  if (ref && FULL_SHA.test(ref)) workflowSha = ref;
  else if (ref) workflowSha = resolveGitRef(root, ref) || latestSemverTagSha(root);
  else workflowSha = latestSemverTagSha(root);
  workflowSha = workflowSha || tip;
  const actionSha =
    pinnedActionShaAt(root, workflowSha, slug) ||
    pinnedActionShaAt(root, tip, slug) ||
    tip;
  return { actionSha, workflowSha };
}

/**
 * Plan (and optionally commit) pin refreshes for a main push.
 * @param {{ root: string, before: string, sha: string, commit?: boolean, force?: boolean, slug?: string }} opts
 */
export function syncPins(opts) {
  const root = opts.root;
  const slug = (opts.slug || repoSlug(process.env, root)).toLowerCase();
  const tip = assertSha(opts.sha, "sha");
  const before =
    opts.before && opts.before !== ZERO_SHA
      ? assertSha(opts.before, "before")
      : ZERO_SHA;

  const headMessage = git(root, ["log", "-1", "--format=%s", tip]);
  if (!opts.force && isAutomationMessage(headMessage)) {
    const published = resolvePublishedShas(root, tip, slug);
    return {
      refreshAction: !1,
      refreshWorkflow: !1,
      reason: "head commit is a pin/changelog automation commit",
      commits: [],
      changedFiles: [],
      ...published,
      slug,
    };
  }

  // Force must target action content, not a later changelog tip.
  const actionTarget = opts.force ? resolveActionContentSha(root, tip) : tip;

  const files = listChangedFiles(root, before, tip);
  const decision = opts.force
    ? {
        refreshAction: true,
        refreshWorkflow: true,
        reason: "forced refresh to action content sha",
      }
    : classifyChanges({
        files,
        reviewWorkflowBefore: readAt(root, before, REUSABLE_WORKFLOW_PATH),
        reviewWorkflowAfter: readAt(root, tip, REUSABLE_WORKFLOW_PATH),
      });

  const pinSha = decision.refreshAction ? actionTarget : tip;
  const result = {
    ...decision,
    actionSha: pinSha,
    workflowSha: tip,
    commits: [],
    changedFiles: [],
    slug,
  };

  if (!decision.refreshAction && !decision.refreshWorkflow) {
    const published = resolvePublishedShas(root, tip, slug);
    result.actionSha = published.actionSha;
    result.workflowSha = published.workflowSha;
    return result;
  }

  if (!opts.commit) {
    if (decision.refreshAction) {
      const changed = [];
      for (const filePath of ACTION_PIN_FILES) {
        const absolute = path.join(root, filePath);
        if (!fs.existsSync(absolute)) continue;
        if (
          rewriteActionPins(readFile(root, filePath), pinSha, slug) !==
          readFile(root, filePath)
        ) {
          changed.push(filePath);
        }
      }
      result.changedFiles.push(...changed);
    }
    if (decision.refreshWorkflow) {
      const pinTarget = decision.refreshAction ? "<action-pin-commit>" : tip;
      for (const filePath of WORKFLOW_PIN_FILES) {
        const absolute = path.join(root, filePath);
        if (!fs.existsSync(absolute)) continue;
        const current = readFile(root, filePath);
        const target =
          pinTarget === "<action-pin-commit>"
            ? current
            : rewriteWorkflowPins(current, tip, slug);
        if (pinTarget === "<action-pin-commit>" || target !== current) {
          result.changedFiles.push(filePath);
        }
      }
    }
    result.changedFiles = [...new Set(result.changedFiles)];
    return result;
  }

  let workflowSha = tip;
  if (decision.refreshAction) {
    const changed = applyRewrites(root, ACTION_PIN_FILES, (text) =>
      rewriteActionPins(text, pinSha, slug),
    );
    const commit = commitIfNeeded(
      root,
      `${PIN_REFRESH_PREFIX}action pins`,
      changed,
    );
    if (commit) {
      result.commits.push({ type: "action", sha: commit, files: changed });
      result.changedFiles.push(...changed);
      workflowSha = commit;
    } else {
      workflowSha = tip;
    }
  }

  if (decision.refreshWorkflow) {
    result.workflowSha = workflowSha;
    const changed = applyRewrites(root, WORKFLOW_PIN_FILES, (text) =>
      rewriteWorkflowPins(text, workflowSha, slug),
    );
    const commit = commitIfNeeded(
      root,
      `${PIN_REFRESH_PREFIX}workflow pins`,
      changed,
    );
    if (commit) {
      result.commits.push({ type: "workflow", sha: commit, files: changed });
      result.changedFiles.push(...changed);
    }
  } else {
    result.workflowSha = workflowSha;
  }

  const pinned = pinnedActionShaAt(root, result.workflowSha, slug);
  if (pinned) result.actionSha = pinned;
  if (!result.commits.length) {
    if (decision.refreshAction || decision.refreshWorkflow) {
      // Callers may pin `@v0` (floating major); no workflow-file rewrite, but
      // still release the tip / action-pin commit and move the major tag.
      result.workflowSha = workflowSha;
      const atTip = pinnedActionShaAt(root, result.workflowSha, slug);
      if (atTip) result.actionSha = atTip;
    } else {
      const published = resolvePublishedShas(root, tip, slug);
      result.actionSha = published.actionSha;
      result.workflowSha = published.workflowSha;
    }
  }
  result.changedFiles = [...new Set(result.changedFiles)];
  return result;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.command !== "plan" && args.command !== "sync") {
    throw new Error(
      "Usage: refresh-pins.mjs <plan|sync> [--before SHA] --sha SHA [--commit] [--force]",
    );
  }
  if (!args.sha) {
    args.sha = git(args.root, ["rev-parse", "HEAD"]);
  }

  const result = syncPins({
    root: args.root,
    before: args.before || ZERO_SHA,
    sha: args.sha,
    commit: args.command === "sync" && args.commit,
    force: args.force,
  });

  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === path.resolve(process.argv[1])
) {
  try {
    main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
