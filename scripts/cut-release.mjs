#!/usr/bin/env node
/**
 * Cut a GitHub Release after pin refresh so consumer repos get a notice.
 *
 * Tags are the version source of truth for the action/workflow (package.json
 * stays at the npm RC until a separate npm publish). Release notes always
 * include the caller SHA to copy into consumer workflows.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_REPO_SLUG, repoSlug } from "./refresh-pins.mjs";

const CHANGELOG_PATH = "CHANGELOG.md";
const PACKAGE_PATH = "package.json";

export function parseVersion(tag) {
  const match = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(tag.trim());
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
  };
}

export function formatVersion(version) {
  return `${version.major}.${version.minor}.${version.patch}`;
}

export function bumpPatch(version) {
  return {
    major: version.major,
    minor: version.minor,
    patch: version.patch + 1,
  };
}

/** Floating major tag consumers can pin (`@v0`) while we stay on the 0.x line. */
export function majorTagName(version) {
  const parsed =
    typeof version === "string"
      ? parseVersion(version.startsWith("v") ? version : `v${version}`)
      : version;
  if (!parsed) {
    throw new Error(`Cannot derive major tag from version: ${version}`);
  }
  return `v${parsed.major}`;
}

export function isSemverTag(tag) {
  return Boolean(parseVersion(tag));
}

export function nextReleaseVersion({ tags, packageVersion }) {
  const parsedTags = tags
    .map(parseVersion)
    .filter(Boolean)
    .sort((a, b) => {
      if (a.major !== b.major) return b.major - a.major;
      if (a.minor !== b.minor) return b.minor - a.minor;
      return b.patch - a.patch;
    });
  if (parsedTags[0]) return formatVersion(bumpPatch(parsedTags[0]));
  const fromPackage = parseVersion(packageVersion);
  if (!fromPackage) {
    throw new Error(`Invalid package.json version: ${packageVersion}`);
  }
  return formatVersion(fromPackage);
}

export function buildReleaseNotes({
  version,
  actionSha,
  workflowSha,
  changes,
  slug = DEFAULT_REPO_SLUG,
}) {
  const major = majorTagName(version);
  const lines = [
    `## Upgrade`,
    ``,
    `Prefer the floating major tag so callers stay on the latest ${major}.x release:`,
    ``,
    "```yaml",
    `uses: ${slug}/.github/workflows/review.yml@${major}`,
    "```",
    ``,
    `For a fixed pin (Dependabot/Renovate, audits), use the full commit SHA:`,
    ``,
    "```yaml",
    `uses: ${slug}/.github/workflows/review.yml@${workflowSha}`,
    "```",
    ``,
    `Action steps inside the reusable workflow are pinned to \`${actionSha}\`.`,
    ``,
    `Each release force-moves \`${major}\` to this workflow commit. Watch **Releases** if you pin SHAs instead.`,
    ``,
    `## Changes since previous release`,
    ``,
  ];
  if (changes.length) {
    for (const change of changes) lines.push(`- ${change}`);
  } else {
    lines.push(`- Pin refresh for v${version}.`);
  }
  lines.push(``);
  return lines.join("\n");
}

export function prependChangelog(existing, { version, date, body }) {
  const header = `# Changelog\n`;
  const entry = `## v${version} - ${date}\n\n${body.trim()}\n`;
  if (!existing.trim()) return `${header}\n${entry}\n`;
  const withoutTitle = existing.replace(/^# Changelog\s*/i, "");
  return `${header}\n${entry}\n${withoutTitle.trim()}\n`;
}

function git(root, args) {
  return execFileSync("git", args, {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

function gh(root, args) {
  return execFileSync("gh", args, {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

export function changelogHasVersion(changelog, version) {
  const escaped = version.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`^## v${escaped}(?:\\s|$)`, "m").test(changelog);
}

function releaseLookup(root, tag) {
  try {
    gh(root, ["release", "view", tag, "--json", "id"]);
    return "exists";
  } catch (error) {
    const detail = `${error?.stderr ?? ""}\n${error?.message ?? error}`;
    if (
      /HTTP 404|Not Found|release not found|could not find release/i.test(
        detail,
      )
    ) {
      return "missing";
    }
    throw new Error(
      `Failed to look up GitHub Release ${tag}: ${detail.trim()}`,
    );
  }
}

function fetchRemoteTags(root) {
  try {
    git(root, ["fetch", "--tags", "--force", "origin"]);
  } catch (error) {
    const detail = `${error?.stderr ?? ""}\n${error?.message ?? error}`;
    throw new Error(`Failed to fetch tags from origin: ${detail.trim()}`);
  }
}

function listTags(root) {
  fetchRemoteTags(root);
  try {
    const out = git(root, ["tag", "-l", "v*", "--sort=-v:refname"]);
    return out ? out.split("\n").filter(Boolean) : [];
  } catch {
    return [];
  }
}

function commitsSince(root, fromRef, toSha) {
  const range = fromRef ? `${fromRef}..${toSha}` : toSha;
  try {
    const out = git(root, ["log", range, "--pretty=format:%s", "--no-merges"]);
    return out
      ? out
          .split("\n")
          .map((line) => line.trim())
          .filter(Boolean)
          .filter((line) => !line.startsWith("chore(review): refresh "))
          .filter(
            (line) =>
              !line.startsWith("chore(review): update QA Studio learnings"),
          )
          .filter((line) => !line.startsWith("chore(review): changelog for "))
      : [];
  } catch {
    return [];
  }
}

function parseArgs(argv) {
  const args = {
    root: process.cwd(),
    actionSha: "",
    workflowSha: "",
    publish: !1,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--root") args.root = argv[++i] ?? args.root;
    else if (arg === "--action-sha") args.actionSha = argv[++i] ?? "";
    else if (arg === "--workflow-sha") args.workflowSha = argv[++i] ?? "";
    else if (arg === "--publish") args.publish = true;
    else if (arg.startsWith("-")) throw new Error(`Unknown flag: ${arg}`);
  }
  return args;
}

function createGithubRelease(root, { tag, workflowSha, notes }) {
  const notesFile = path.join(root, ".git", "release-notes.md");
  fs.writeFileSync(notesFile, notes);
  gh(root, [
    "release",
    "create",
    tag,
    "--title",
    `QA Studio Review ${tag}`,
    "--notes-file",
    notesFile,
    "--target",
    workflowSha,
  ]);
}

/**
 * Force-move the floating major tag (v0, v1, …) to the released workflow commit.
 * Consumers pin `@v0` in GitHub Actions to always pull the latest compatible release.
 */
export function moveMajorTag(root, { version, workflowSha, publish = !1 }) {
  assertShaLike(workflowSha);
  const major = majorTagName(version);
  if (!publish) {
    return { tag: major, workflowSha, published: !1 };
  }
  try {
    git(root, ["tag", "-d", major]);
  } catch {
    // Major tag may not exist locally yet.
  }
  git(root, [
    "tag",
    "-a",
    major,
    workflowSha,
    "-m",
    `QA Studio Review ${major} (tracks latest ${major}.x)`,
  ]);
  git(root, ["push", "--force", "origin", `refs/tags/${major}`]);
  return { tag: major, workflowSha, published: true };
}

function assertShaLike(sha) {
  if (!/^[a-f0-9]{40}$/.test(sha)) {
    throw new Error("workflowSha must be a full lowercase SHA.");
  }
}

/**
 * @param {{ root: string, actionSha: string, workflowSha: string, publish?: boolean }} opts
 */
export function cutRelease(opts) {
  const root = opts.root;
  const actionSha = opts.actionSha;
  const workflowSha = opts.workflowSha;
  const slug = repoSlug(process.env, root);
  if (
    !/^[a-f0-9]{40}$/.test(actionSha) ||
    !/^[a-f0-9]{40}$/.test(workflowSha)
  ) {
    throw new Error("actionSha and workflowSha must be full lowercase SHAs.");
  }

  const branchName =
    process.env.GITHUB_REF_NAME ||
    git(root, ["rev-parse", "--abbrev-ref", "HEAD"]);
  if (opts.publish && branchName !== "main") {
    throw new Error(
      `Refusing to publish a release from branch ${branchName}; main only.`,
    );
  }

  const tags = listTags(root).filter(isSemverTag);
  const tagsAtTarget = git(root, [
    "tag",
    "-l",
    "v*",
    "--points-at",
    workflowSha,
  ])
    .split("\n")
    .filter(Boolean)
    .filter(isSemverTag);

  const packageVersion = JSON.parse(
    fs.readFileSync(path.join(root, PACKAGE_PATH), "utf8"),
  ).version;
  let version = nextReleaseVersion({ tags, packageVersion });
  let tag = `v${version}`;
  let resumeExistingTag = !1;

  if (tagsAtTarget.length) {
    const existingTag = tagsAtTarget[0];
    if (releaseLookup(root, existingTag) === "exists") {
      const existing = parseVersion(existingTag);
      const resolvedVersion = existing
        ? formatVersion(existing)
        : existingTag.replace(/^v/, "");
      const major = moveMajorTag(root, {
        version: resolvedVersion,
        workflowSha,
        publish: opts.publish,
      });
      return {
        skipped: true,
        reason: `workflowSha already released as ${tagsAtTarget.join(", ")}`,
        tag: existingTag,
        version: resolvedVersion,
        actionSha,
        workflowSha,
        majorTag: major.tag,
        majorTagPublished: major.published,
      };
    }
    // Tag exists without a GitHub Release — resume create.
    tag = existingTag;
    const parsed = parseVersion(existingTag);
    version = parsed ? formatVersion(parsed) : existingTag.replace(/^v/, "");
    resumeExistingTag = true;
  } else if (tags.includes(tag)) {
    if (releaseLookup(root, tag) === "exists") {
      const major = moveMajorTag(root, {
        version,
        workflowSha,
        publish: opts.publish,
      });
      return {
        skipped: true,
        reason: `tag ${tag} already exists`,
        tag,
        version,
        majorTag: major.tag,
        majorTagPublished: major.published,
      };
    }
    resumeExistingTag = true;
  }

  const previous = tags.find((name) => name !== tag) ?? "";
  const changes = commitsSince(root, previous, workflowSha);
  const date = new Date().toISOString().slice(0, 10);
  const notes = buildReleaseNotes({
    version,
    actionSha,
    workflowSha,
    changes,
    slug,
  });

  const changelogPath = path.join(root, CHANGELOG_PATH);
  const previousChangelog = fs.existsSync(changelogPath)
    ? fs.readFileSync(changelogPath, "utf8")
    : "";
  const shouldWriteChangelog = !changelogHasVersion(previousChangelog, version);
  if (shouldWriteChangelog) {
    fs.writeFileSync(
      changelogPath,
      prependChangelog(previousChangelog, {
        version,
        date,
        body: notes,
      }),
    );
  }

  if (!opts.publish) {
    return {
      skipped: !1,
      tag,
      version,
      actionSha,
      workflowSha,
      notes,
      changelogWritten: shouldWriteChangelog,
      published: !1,
      resumeExistingTag,
      majorTag: majorTagName(version),
      majorTagPublished: !1,
    };
  }

  if (!branchName || branchName === "HEAD") {
    throw new Error("Refusing to publish without a branch name.");
  }

  // Push the version tag before any changelog commit so a failed tag push
  // cannot leave a version bump on main.
  if (!resumeExistingTag) {
    git(root, ["tag", "-a", tag, workflowSha, "-m", `QA Studio Review ${tag}`]);
    git(root, ["push", "origin", tag]);
  }

  if (shouldWriteChangelog) {
    git(root, ["add", "--", CHANGELOG_PATH]);
    const staged = git(root, ["diff", "--cached", "--name-only"]);
    if (staged) {
      git(root, ["commit", "-m", `chore(review): changelog for ${tag}`]);
      git(root, ["push", "origin", `HEAD:refs/heads/${branchName}`]);
    }
  }

  createGithubRelease(root, { tag, workflowSha, notes });
  const major = moveMajorTag(root, {
    version,
    workflowSha,
    publish: true,
  });

  return {
    skipped: !1,
    tag,
    version,
    actionSha,
    workflowSha,
    notes,
    changelogWritten: shouldWriteChangelog,
    published: true,
    resumeExistingTag,
    majorTag: major.tag,
    majorTagPublished: major.published,
  };
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.actionSha || !args.workflowSha) {
    throw new Error(
      "Usage: cut-release.mjs --action-sha SHA --workflow-sha SHA [--publish]",
    );
  }
  const result = cutRelease(args);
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
