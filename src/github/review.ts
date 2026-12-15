import type { Adapter, Finding } from "../core/contract.js";
import { analyze, validateReport, type ProgressEvent } from "../core/review.js";
import type { GitHub } from "./client.js";
import { reviewDataMarker } from "./client.js";
import { ProgressHeartbeat } from "./progress.js";

export type Snapshot = NonNullable<Awaited<ReturnType<GitHub["load"]>>>;

export async function review(
  client: GitHub,
  snapshot: Snapshot,
  adapter: Adapter,
) {
  const { plan, config, head, base } = snapshot;
  await client.upsertProgress({
    head,
    phase: "loading",
    files: plan.coverage.files,
    skippedHunks: plan.coverage.skippedHunks,
  });
  let heartbeat: ProgressHeartbeat | undefined;
  const onProgress = async (event: ProgressEvent) => {
    heartbeat?.stop();
    if (event.type === "batch_start") {
      await client.upsertProgress({
        head,
        phase: "batch",
        index: event.index,
        total: event.total,
        files: plan.coverage.files,
        skippedHunks: plan.coverage.skippedHunks,
      });
      heartbeat = new ProgressHeartbeat(async (elapsedMs) => {
        await client.upsertProgress({
          head,
          phase: "batch",
          index: event.index,
          total: event.total,
          elapsedMs,
          files: plan.coverage.files,
          skippedHunks: plan.coverage.skippedHunks,
        });
      });
      heartbeat.start();
      return;
    }
    if (event.type === "batch_end") {
      await client.upsertProgress({
        head,
        phase: "batch",
        index: event.index,
        total: event.total,
        files: plan.coverage.files,
        skippedHunks: plan.coverage.skippedHunks,
      });
      return;
    }
    await client.upsertProgress({
      head,
      phase: "validate",
      total: event.total,
      files: plan.coverage.files,
      skippedHunks: plan.coverage.skippedHunks,
    });
  };
  try {
    const report = await analyze(
      plan,
      config,
      async (request) => {
        await client.fresh(base);
        return adapter(request);
      },
      onProgress,
    );
    return Buffer.from(JSON.stringify({ base, head, report })).toString(
      "base64",
    );
  } catch (error) {
    heartbeat?.stop();
    await client.upsertProgress({ head, phase: "failed" });
    throw error;
  } finally {
    heartbeat?.stop();
  }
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
  await client.upsertProgress({
    head,
    phase: "publish",
    files: plan.coverage.files,
    skippedHunks: plan.coverage.skippedHunks,
  });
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
  const payload = Buffer.from(
    JSON.stringify({
      summary: report.summary,
      findings: report.findings,
      unplaced: report.unplaced,
    }),
  ).toString("base64");
  const body = [
    `## QA Studio Review · ${status}`,
    plain(report.summary),
    `${files} file(s) changed · ${skippedFiles} file(s) skipped · ${skippedHunks} hunk(s) skipped · ${requests} batch(es)`,
    ...report.unplaced.map(
      (f) =>
        `**Unverified location:** ${plain(f.path)}:${f.line}\n\n${comment(f)}`,
    ),
    reviewDataMarker(payload),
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
  await client.clearProgress();
}
