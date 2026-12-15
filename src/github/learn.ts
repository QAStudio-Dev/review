import {
  applyCuratorChanges,
  curatorPrompt,
  curatorResponse,
  curatorSchema,
  type Learning,
} from "../core/learnings.js";
import type { createJsonAdapter } from "../adapters.js";
import type { GitHub } from "./client.js";

function extractReviewData(body: string | null) {
  if (!body) return null;
  const match = body.match(/<!-- qa-studio-review-data:([A-Za-z0-9+/=]+) -->/);
  if (!match) return null;
  try {
    return JSON.parse(Buffer.from(match[1]!, "base64").toString()) as {
      summary?: string;
      findings?: unknown[];
      unplaced?: unknown[];
    };
  } catch {
    return null;
  }
}

function findingsText(
  data: {
    summary?: string;
    findings?: unknown[];
    unplaced?: unknown[];
  } | null,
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
  },
): Promise<{ url: string; files: Map<string, string | null> }> {
  const review = await client.findReviewForHead();
  if (!review) {
    console.log("No QA Studio review found for this head; skipping learnings.");
    return { url: "", files: new Map() };
  }
  const data = extractReviewData(review.body);
  const comments = await client.listReviewComments();
  const existing = await client.loadLearnings(options.defaultBranch);
  const paths = await client.comparePaths(options.baseSha, client.target.head);
  const raw = await options.complete(
    curatorPrompt({
      reviewSummary: data?.summary ?? review.body ?? "",
      findings: findingsText(data, comments),
      existing,
      paths,
      pr: client.target.number,
      head: client.target.head,
      mergedAt: options.mergedAt,
    }),
  );
  const parsed = curatorResponse.safeParse(raw);
  if (!parsed.success) throw Error("Invalid curator response.");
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

  const commit = await client.applyLearningsCommit({
    defaultBranch: options.defaultBranch,
    message: `chore(review): update QA Studio learnings from #${client.target.number}`,
    files,
  });
  if (!commit) return { url: "", files };
  const url = await client.upsertLearningsPull({
    branch: commit.branch,
    defaultBranch: options.defaultBranch,
    title: `chore(review): update QA Studio learnings from #${client.target.number}`,
    body: [
      `Updates \`.qastudio/learnings/\` from merged PR #${client.target.number} (\`${client.target.head}\`).`,
      "",
      parsed.data.summary,
      "",
      "### Files",
      ...[...files.keys()].map((path) => `- \`${path}\``),
      "",
      "Merging this PR updates future QA Studio reviews that have `enable_learnings` turned on.",
      "",
      "<!-- qa-studio-learnings-pr -->",
    ].join("\n"),
  });
  return { url, files };
}

export type { Learning };
export { curatorSchema };
