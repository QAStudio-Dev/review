#!/usr/bin/env node
/**
 * Refresh SHA pins for the published action and reusable workflow.
 *
 * Pin groups (must stay internally consistent):
 * - action: `.github/workflows/review.yml`, `docs/adding-an-agent.md`
 * - workflow: `examples/review.yml`, `.github/workflows/pr-review.yml`
 *
 * Order matches docs/release.md: pin the action first, commit, then pin
 * callers to that workflow commit.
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

const ZERO_SHA = "0".repeat(40);
const FULL_SHA = /^[a-f0-9]{40}$/;

/** Action pin: `uses: qastudio-dev/review@<sha>` (not the workflow path). */
const ACTION_PIN_RE = /(uses:\s*qastudio-dev\/review)@[a-f0-9]{40}\b(?!\/)/gi;

/** Workflow pin: `uses: qastudio-dev/review/.github/workflows/review.yml@<sha>`. */
const WORKFLOW_PIN_RE =
  /(uses:\s*qastudio-dev\/review\/\.github\/workflows\/review\.yml)@[a-f0-9]{40}\b/gi;

export function isPinRefreshMessage(message = "") {
  return message.startsWith(PIN_REFRESH_PREFIX);
}

export function assertSha(sha, label = "sha") {
  if (!FULL_SHA.test(sha)) {
    throw new Error(
      `Expected ${label} to be a 40-character lowercase hex SHA.`,
    );
  }
  return sha;
}

export function rewriteActionPins(text, sha) {
  assertSha(sha);
  return text.replace(ACTION_PIN_RE, `$1@${sha}`);
}

export function rewriteWorkflowPins(text, sha) {
  assertSha(sha);
  return text.replace(WORKFLOW_PIN_RE, `$1@${sha}`);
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

function listChangedFiles(root, before, sha) {
  if (!before || before === ZERO_SHA) {
    try {
      return git(root, [
        "diff-tree",
        "--no-commit-id",
        "--name-only",
        "-r",
        sha,
      ])
        .split("\n")
        .filter(Boolean);
    } catch {
      return [];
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

/**
 * Plan (and optionally commit) pin refreshes for a main push.
 * @param {{ root: string, before: string, sha: string, commit?: boolean, force?: boolean }} opts
 */
export function syncPins(opts) {
  const root = opts.root;
  const sha = assertSha(opts.sha, "sha");
  const before =
    opts.before && opts.before !== ZERO_SHA
      ? assertSha(opts.before, "before")
      : ZERO_SHA;

  const headMessage = git(root, ["log", "-1", "--format=%s", sha]);
  if (!opts.force && isPinRefreshMessage(headMessage)) {
    return {
      refreshAction: !1,
      refreshWorkflow: !1,
      reason: "head commit is a pin refresh",
      commits: [],
      changedFiles: [],
    };
  }

  const files = listChangedFiles(root, before, sha);
  const decision = opts.force
    ? {
        refreshAction: true,
        refreshWorkflow: true,
        reason: "forced refresh to sha",
      }
    : classifyChanges({
        files,
        reviewWorkflowBefore: readAt(root, before, REUSABLE_WORKFLOW_PATH),
        reviewWorkflowAfter: readAt(root, sha, REUSABLE_WORKFLOW_PATH),
      });

  const result = {
    ...decision,
    actionSha: sha,
    workflowSha: sha,
    commits: [],
    changedFiles: [],
  };

  if (!decision.refreshAction && !decision.refreshWorkflow) {
    return result;
  }

  if (!opts.commit) {
    if (decision.refreshAction) {
      const changed = [];
      for (const filePath of ACTION_PIN_FILES) {
        const absolute = path.join(root, filePath);
        if (!fs.existsSync(absolute)) continue;
        if (
          rewriteActionPins(readFile(root, filePath), sha) !==
          readFile(root, filePath)
        ) {
          changed.push(filePath);
        }
      }
      result.changedFiles.push(...changed);
    }
    if (decision.refreshWorkflow) {
      const pinTarget = decision.refreshAction ? "<action-pin-commit>" : sha;
      for (const filePath of WORKFLOW_PIN_FILES) {
        const absolute = path.join(root, filePath);
        if (!fs.existsSync(absolute)) continue;
        const current = readFile(root, filePath);
        const target =
          pinTarget === "<action-pin-commit>"
            ? current
            : rewriteWorkflowPins(current, sha);
        if (pinTarget === "<action-pin-commit>" || target !== current) {
          result.changedFiles.push(filePath);
        }
      }
    }
    result.changedFiles = [...new Set(result.changedFiles)];
    return result;
  }

  let workflowSha = sha;
  if (decision.refreshAction) {
    const changed = applyRewrites(root, ACTION_PIN_FILES, (text) =>
      rewriteActionPins(text, sha),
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
      // Pins already matched; callers still need the reusable workflow at sha.
      workflowSha = sha;
    }
  }

  if (decision.refreshWorkflow) {
    result.workflowSha = workflowSha;
    const changed = applyRewrites(root, WORKFLOW_PIN_FILES, (text) =>
      rewriteWorkflowPins(text, workflowSha),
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
