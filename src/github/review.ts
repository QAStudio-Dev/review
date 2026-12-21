import type { Adapter } from "../core/contract.js";
import { analyze, validateReport, type ProgressEvent } from "../core/review.js";
import type { GitHub } from "./client.js";
import { reviewDataMarker } from "./client.js";
import { assessMergeConfidence } from "./merge-confidence.js";
import { findingComment, formatReviewBody } from "./presentation.js";
import { ProgressHeartbeat } from "./progress.js";

export type Snapshot = NonNullable<Awaited<ReturnType<GitHub["load"]>>>;

export async function review(
  client: GitHub,
  snapshot: Snapshot,
  adapter: Adapter,
) {
  const { plan, publishPlan, config, head, base } = snapshot;
  await client.upsertProgress({
    head,
    phase: "loading",
    files: publishPlan.coverage.files,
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
      {
        prior: snapshot.prior,
        publishPlan: snapshot.publishPlan,
      },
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

export async function publish(
  client: GitHub,
  snapshot: Snapshot,
  encoded: string,
) {
  const { plan, publishPlan, config, head, base } = snapshot;
  await client.upsertProgress({
    head,
    phase: "publish",
    files: publishPlan.coverage.files,
    skippedHunks: publishPlan.coverage.skippedHunks,
  });
  const data = JSON.parse(Buffer.from(encoded, "base64").toString());
  if (data.head !== head || data.base !== base)
    throw Error("Stale review report.");
  // Validate placement against changed lines in the full PR diff, including
  // hunks the model budget skipped, so carried and incremental findings can post.
  const report = validateReport(data.report, publishPlan, config);
  const coverage = {
    ...publishPlan.coverage,
    requests: plan.coverage.requests,
    skipped: publishPlan.coverage.skipped,
    skippedHunks:
      publishPlan.coverage.skippedHunks +
      (snapshot.incremental ? plan.coverage.skippedHunks : 0),
  };
  const mergeConfidence = assessMergeConfidence({
    findings: report.findings,
    unplaced: report.unplaced,
    coverage,
  });
  const payload = Buffer.from(
    JSON.stringify({
      summary: report.summary,
      findings: report.findings,
      unplaced: report.unplaced,
      mergeConfidence,
    }),
  ).toString("base64");
  const body = formatReviewBody({
    summary: report.summary,
    findings: report.findings,
    unplaced: report.unplaced,
    coverage,
    dataMarker: reviewDataMarker(payload),
  });
  const comments = report.findings.map((f) => ({
    path: f.path,
    line: f.line,
    side: f.side,
    body: findingComment(f),
  }));
  await client.post(base, body.slice(0, 60000), comments);
  await client.clearProgress();
}
