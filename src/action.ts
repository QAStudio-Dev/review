import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  createAdapter,
  createJsonAdapter,
  formatActionError,
  installRuntime,
  parseTimeoutMs,
} from "./adapters.js";
import { curatorSchema } from "./core/learnings.js";
import { GitHub, learnTarget, target } from "./github/client.js";
import { GitHubFileBroker } from "./github/file-broker.js";
import {
  startBrokerServer,
  type BrokerSession,
} from "./github/broker-server.js";
import { learn } from "./github/learn.js";
import { publish, review } from "./github/review.js";
import type { Adapter } from "./core/contract.js";
import {
  JOB_REPORT_INLINE_LIMIT,
  jobReportLocator,
  parseJobReportLocator,
} from "./core/memory.js";

const env = process.env;
const input = (name: string) => env[`INPUT_${name.toUpperCase()}`] ?? "";
const flag = (name: string) => /^(1|true|yes)$/i.test(input(name).trim());
function output(key: string, value: string) {
  if (/[\r\n]/.test(value) || value.length > JOB_REPORT_INLINE_LIMIT)
    throw Error("Invalid or oversized job output. Reduce maxComments.");
  appendFileSync(env.GITHUB_OUTPUT!, `${key}=${value}\n`);
}

async function main() {
  const event = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH!, "utf8"));
  const mode = input("mode");
  if (mode === "install") return installRuntime(input("adapter"));

  if (mode === "learn") {
    if (!flag("enable_learnings_pr")) {
      console.log("Learnings PR mode is disabled.");
      output("learnings_pr_url", "");
      return;
    }
    const revision = learnTarget(env.GITHUB_EVENT_NAME!, event);
    if (!revision) {
      console.log(
        "Skipped: learnings run only for merged same-repository pull requests.",
      );
      output("learnings_pr_url", "");
      return;
    }
    const client = new GitHub(revision, input("token"), env.GITHUB_API_URL);
    const mergedAt = event.pull_request?.merged_at ?? new Date().toISOString();
    const baseSha = event.pull_request?.base?.sha;
    if (!baseSha || !/^[a-f0-9]{40}$/.test(baseSha))
      throw Error("Missing merged PR base SHA.");
    const complete = createJsonAdapter(
      input("adapter"),
      input("model"),
      input("base_url"),
      input("review_api_key"),
      parseTimeoutMs(input("timeout_ms")),
      curatorSchema,
    );
    const mergeToken = input("learnings_merge_token").trim();
    const result = await learn(client, {
      defaultBranch: event.repository.default_branch,
      mergedAt,
      baseSha,
      complete,
      dryRun: flag("learnings_dry_run"),
      mergeToken: mergeToken || undefined,
      mergeApi: env.GITHUB_API_URL,
    });
    output("learnings_pr_url", result.url);
    return;
  }

  const revision = target(env.GITHUB_EVENT_NAME!, event, env.GITHUB_REF!);
  if (!revision) {
    console.log(
      "Skipped: automatic review is limited to eligible same-repository PRs.",
    );
    return;
  }
  const client = new GitHub(revision, input("token"), env.GITHUB_API_URL);
  const snapshot = await client.load({
    enableLearnings: flag("enable_learnings"),
  });
  if (!snapshot) {
    console.log("This revision already has a review.");
    return;
  }
  console.log("Review coverage:", snapshot.plan.coverage);
  if (mode === "publish") {
    let report = input("report");
    if (!report) {
      console.log("Skipped: no report to publish.");
      return;
    }
    const locator = parseJobReportLocator(report);
    if (locator) {
      if (locator.sha !== snapshot.head) throw Error("Stale review report.");
      const stored = await client.loadJobReport(locator);
      if (!stored) throw Error("Missing stored review report.");
      report = stored;
    }
    await publish(client, snapshot, report);
    if (locator) await client.clearJobReport(locator);
    return;
  }
  if (mode === "prepare") {
    await client.fresh(snapshot.base);
    const path = join(env.RUNNER_TEMP!, "qa-requests.json");
    writeFileSync(
      path,
      JSON.stringify({
        base: snapshot.base,
        head: snapshot.head,
        requests: snapshot.plan.batches.map((b) => b.request),
      }),
      { mode: 0o600 },
    );
    output("requests", path);
    return;
  }
  let adapter: Adapter | undefined;
  let brokerSession: BrokerSession | undefined;
  if (mode === "collect") {
    const results = JSON.parse(readFileSync(input("results"), "utf8"));
    if (
      results.base !== snapshot.base ||
      results.head !== snapshot.head ||
      !Array.isArray(results.replies) ||
      results.replies.length !== snapshot.plan.batches.length
    )
      throw Error("Expected revision-bound custom agent replies.");
    adapter = async () => results.replies.shift();
  } else if (mode === "analyze") {
    brokerSession = await startBrokerServer(
      new GitHubFileBroker(client, {
        base: snapshot.base,
        head: snapshot.head,
      }),
    );
  } else throw Error("Unknown review mode.");
  try {
    if (mode === "analyze") {
      adapter = createAdapter(
        input("adapter"),
        input("model"),
        input("base_url"),
        input("review_api_key"),
        undefined,
        parseTimeoutMs(input("timeout_ms")),
        brokerSession,
      );
    }
    if (!adapter) throw Error("Unknown review mode.");
    const encoded = await review(client, snapshot, adapter);
    if (encoded.length <= JOB_REPORT_INLINE_LIMIT) output("report", encoded);
    else {
      // Publish receives this value as INPUT_REPORT. Linux rejects a single
      // environment string at 128 KiB, so oversized reports travel as comments.
      const stored = await client.postJobReport(snapshot.head, encoded);
      output(
        "report",
        jobReportLocator(snapshot.head, stored.upload, stored.key),
      );
    }
  } catch (error) {
    await client.upsertProgress({ head: revision.head, phase: "failed" });
    throw error;
  } finally {
    await brokerSession?.close();
  }
}

main().catch((e) => {
  console.error(formatActionError(e));
  process.exitCode = 1;
});
