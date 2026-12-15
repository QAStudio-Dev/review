import type { Adapter, Finding } from "../core/contract.js";
import { analyze, validateReport } from "../core/review.js";
import type { GitHub } from "./client.js";

export type Snapshot = NonNullable<Awaited<ReturnType<GitHub["load"]>>>;

export async function review(
  client: GitHub,
  snapshot: Snapshot,
  adapter: Adapter,
) {
  const { plan, config, head, base } = snapshot;
  const report = await analyze(plan, config, async (request) => {
    await client.fresh(base);
    return adapter(request);
  });
  return Buffer.from(JSON.stringify({ base, head, report })).toString("base64");
}

// Model output is plain text. Do not create mentions, task lists or embeds.
function plain(text: string) {
  return text
    .replace(/\s+/g, " ")
    .replace(/@/g, "@\u200b")
    .replace(/([\\`*_{}[\]()<>#+.!|~&-])/g, "\\$1");
}
function comment(f: Finding) {
  return `**${f.severity.toUpperCase()} · ${plain(f.issue)}**\n\n${plain(f.impact)}\n\n**Suggested fix:** ${plain(f.fix)}`;
}

export async function publish(
  client: GitHub,
  snapshot: Snapshot,
  encoded: string,
) {
  const { plan, config, head, base } = snapshot;
  const data = JSON.parse(Buffer.from(encoded, "base64").toString());
  if (data.head !== head || data.base !== base)
    throw Error("Stale review report.");
  const report = validateReport(data.report, plan, config);
  const { skippedFiles, skippedHunks, requests, files } = plan.coverage;
  const status = !requests
    ? "Not reviewed — no eligible hunks"
    : skippedFiles || skippedHunks
      ? "Partial review"
      : "Advisory review";
  const body = [
    `## QA Studio Review · ${status}`,
    plain(report.summary),
    `${files} file(s) changed · ${skippedFiles} file(s) skipped · ${skippedHunks} hunk(s) skipped · ${requests} batch(es)`,
    ...report.unplaced.map(
      (f) =>
        `**Unverified location:** ${plain(f.path)}:${f.line}\n\n${comment(f)}`,
    ),
  ]
    .filter(Boolean)
    .join("\n\n");
  const comments = report.findings.map((f) => ({
    path: f.path,
    line: f.line,
    side: f.side,
    body: comment(f),
  }));
  await client.post(base, body.slice(0, 60000), comments);
}
