import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createAdapter, installRuntime, parseTimeoutMs } from "./adapters.js";
import { GitHub, target } from "./github/client.js";
import { publish, review } from "./github/review.js";
import type { Adapter } from "./core/contract.js";

const env = process.env;
const input = (name: string) => env[`INPUT_${name.toUpperCase()}`] ?? "";
function output(key: string, value: string) {
  if (/[\r\n]/.test(value) || value.length > 125000)
    throw Error("Invalid or oversized job output. Reduce maxComments.");
  appendFileSync(env.GITHUB_OUTPUT!, `${key}=${value}\n`);
}

async function main() {
  const event = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH!, "utf8"));
  const revision = target(env.GITHUB_EVENT_NAME!, event, env.GITHUB_REF!);
  if (!revision) {
    console.log(
      "Skipped: automatic review is limited to eligible same-repository PRs.",
    );
    return;
  }
  const mode = input("mode");
  if (mode === "install") return installRuntime(input("adapter"));
  const client = new GitHub(revision, input("token"), env.GITHUB_API_URL);
  const snapshot = await client.load();
  if (!snapshot) {
    console.log("This revision already has a review.");
    return;
  }
  console.log("Review coverage:", snapshot.plan.coverage);
  if (mode === "publish") {
    const report = input("report");
    if (!report) {
      console.log("Skipped: no report to publish.");
      return;
    }
    return publish(client, snapshot, report);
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
  let adapter: Adapter;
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
    adapter = createAdapter(
      input("adapter"),
      input("model"),
      input("base_url"),
      input("review_api_key"),
      undefined,
      parseTimeoutMs(input("timeout_ms")),
    );
  } else throw Error("Unknown review mode.");
  output("report", await review(client, snapshot, adapter));
}

main().catch((e) => {
  console.error(e instanceof SyntaxError ? "Invalid JSON data." : e.message);
  process.exitCode = 1;
});
