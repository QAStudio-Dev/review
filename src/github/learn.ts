import { flattenSummary } from "../core/contract.js";
import {
  applyCuratorChanges,
  curatorPrompt,
  curatorResponse,
  curatorSchema,
  type Learning,
} from "../core/learnings.js";
import { type ReviewData } from "../core/memory.js";
import type { createJsonAdapter } from "../adapters.js";
import { formatActionError } from "../adapters.js";
import {
  formatSchemaFailure,
  looksLikeJsonSchemaEcho,
} from "../core/schema-diagnostics.js";
import { GitHub } from "./client.js";

const CURATOR_SCHEMA_ECHO_NUDGE =
  "CRITICAL: Reply with one filled curator instance that has string summary and changes array. Do not return the JSON Schema document or keys like $schema, type, properties, required, or additionalProperties.";

function findingsText(
  data: ReviewData | null,
  comments: { path: string; line: number | null; body: string }[],
) {
  if (data?.findings || data?.unplaced) {
    return JSON.stringify({
      findings: data.findings ?? [],
      unplaced: data.unplaced ?? [],
    }).slice(0, 6000);
  }
  return comments
    .map((c) => `${c.path}:${c.line ?? "?"}\n${c.body}`)
    .join("\n\n")
    .slice(0, 6000);
}

export async function learn(
  client: GitHub,
  options: {
    defaultBranch: string;
    mergedAt: string;
    baseSha: string;
    complete: ReturnType<typeof createJsonAdapter>;
    dryRun?: boolean;
    /** When set (and different from the create token), squash-merges the PR. */
    mergeToken?: string;
    mergeApi?: string;
  },
): Promise<{
  url: string;
  files: Map<string, string | null>;
  merged?: boolean;
}> {
  console.log("Learnings: loading review, comments, and base notes…");
  const review = await client.findReviewForHead();
  if (!review) {
    console.log("No QA Studio review found for this head; skipping learnings.");
    return { url: "", files: new Map() };
  }
  const data = await client.loadReviewData(review.body, client.target.head);
  const comments = await client.listReviewComments();
  const existing = await client.loadLearnings(options.defaultBranch);
  const paths = await client.comparePaths(options.baseSha, client.target.head);

  console.log("Learnings: calling curator…");
  const promptText = curatorPrompt({
    reviewSummary: data?.summary
      ? flattenSummary(data.summary)
      : (review.body ?? ""),
    findings: findingsText(data, comments),
    existing,
    paths,
    pr: client.target.number,
    head: client.target.head,
    mergedAt: options.mergedAt,
  });
  let raw: unknown;
  try {
    raw = await options.complete(promptText);
  } catch (error) {
    throw Error(`Learnings curator failed: ${formatActionError(error)}`);
  }

  let parsed = curatorResponse.safeParse(raw);
  if (!parsed.success && looksLikeJsonSchemaEcho(raw)) {
    console.error(
      "Curator returned JSON Schema instead of an instance; retrying once.",
    );
    try {
      raw = await options.complete(
        `${promptText}\n${CURATOR_SCHEMA_ECHO_NUDGE}`,
      );
    } catch (error) {
      throw Error(`Learnings curator failed: ${formatActionError(error)}`);
    }
    parsed = curatorResponse.safeParse(raw);
  }
  if (!parsed.success) {
    const failure = formatSchemaFailure(
      "Invalid curator response",
      raw,
      parsed.error,
    );
    console.error(failure.detail);
    throw Error(failure.message);
  }
  if (!parsed.data.changes.length) {
    console.log("Curator proposed no learning changes.");
    return { url: "", files: new Map() };
  }
  const { files } = applyCuratorChanges(existing, parsed.data.changes, {
    pr: client.target.number,
    head: client.target.head,
    merged_at: options.mergedAt,
  });
  if (!files.size) {
    console.log("Curator changes failed validation; skipping.");
    return { url: "", files: new Map() };
  }
  if (options.dryRun) return { url: "", files };

  const branch = client.learningsBranch();
  const title = `chore(review): update QA Studio learnings from #${client.target.number}`;
  console.log(`Learnings: committing ${files.size} file(s) on ${branch}…`);
  const commit = await client.applyLearningsCommit({
    defaultBranch: options.defaultBranch,
    branch,
    message: title,
    files,
  });
  if (!commit) return { url: "", files };

  const autoMerge = Boolean(options.mergeToken?.trim());
  console.log("Learnings: opening pull request…");
  const pull = await client.upsertLearningsPull({
    branch: commit.branch,
    defaultBranch: options.defaultBranch,
    title,
    body: [
      `Updates \`.qastudio/learnings/\` from merged PR #${client.target.number} (\`${client.target.head}\`).`,
      "",
      parsed.data.summary,
      "",
      "### Files",
      ...[...files.keys()].map((path) => `- \`${path}\``),
      "",
      autoMerge
        ? "This PR is squash-merged automatically when a merge token is configured."
        : "Merging this PR updates future QA Studio reviews that have `enable_learnings` turned on.",
      "",
      "<!-- qa-studio-learnings-pr -->",
    ].join("\n"),
  });
  console.log(`Learnings: opened ${pull.url}`);

  let merged = false; // pragma: allowlist secret
  if (autoMerge && options.mergeToken) {
    try {
      const merger = new GitHub(
        client.target,
        options.mergeToken,
        options.mergeApi,
      );
      await merger.mergeLearningsPull(pull.number, {
        title,
        message: parsed.data.summary,
      });
      merged = true;
      console.log(`Merged learnings PR #${pull.number}.`);
    } catch (error) {
      console.warn(
        `Opened learnings PR #${pull.number} but auto-merge failed: ${formatActionError(error)}`,
      );
    }
  }

  return { url: pull.url, files, merged };
}

export type { Learning };
export { curatorSchema };
