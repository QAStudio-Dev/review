#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { readConfig, schema, type Adapter } from "./core/contract.js";
import { analyze, fromDiff, prepare } from "./core/review.js";
import { createAdapter, installRuntime, parseTimeoutMs } from "./adapters.js";

async function main() {
  const { values } = parseArgs({
    options: {
      config: { type: "string" },
      diff: { type: "string" },
      results: { type: "string" },
      install: { type: "string" },
      adapter: { type: "string" },
      model: { type: "string" },
      "base-url": { type: "string" },
      "timeout-ms": { type: "string" },
      help: { type: "boolean", short: "h" },
      schema: { type: "boolean" },
    },
  });
  if (values.help) {
    console.log(`QA Studio Review
  git diff | qa-review                         Preview numbered requests offline
  qa-review --diff patch.diff --config rules.yml
  qa-review --results replies.json < patch.diff  Replay one response per request
  qa-review --install grok                     Install pinned agent runtime
  qa-review --adapter grok --model MODEL < patch.diff
  qa-review --adapter openai-compatible --model MODEL [--base-url URL]
  qa-review --timeout-ms MS                    Per-request agent budget (default 1800000)
  qa-review --schema                           Print response JSON Schema
  Local CLI reviews stay diff-only; GitHub Action reviews may use read-only file tools.`);
    return;
  }
  if (values.schema) return schema;
  if (values.install) return installRuntime(values.install);
  const config = readConfig(
    values.config ? readFileSync(values.config, "utf8") : "",
  );
  const diff = readFileSync(values.diff ?? 0, "utf8");
  const plan = prepare(fromDiff(diff), config);
  if (values.adapter) {
    if (values.results) throw Error("Choose either --results or --adapter.");
    const adapter = createAdapter(
      values.adapter,
      values.model ?? "",
      values["base-url"],
      undefined,
      undefined,
      parseTimeoutMs(values["timeout-ms"]),
    );
    return {
      coverage: plan.coverage,
      ...(await analyze(plan, config, adapter)),
    };
  }
  if (!values.results)
    return {
      coverage: plan.coverage,
      requests: plan.batches.map((b) => b.request),
    };
  const results = JSON.parse(readFileSync(values.results, "utf8"));
  if (!Array.isArray(results) || results.length !== plan.batches.length)
    throw Error("Expected one response per request.");
  const adapter: Adapter = async () => results.shift();
  return { coverage: plan.coverage, ...(await analyze(plan, config, adapter)) };
}

main()
  .then((value) => {
    if (value) console.log(JSON.stringify(value, null, 2));
  })
  .catch((error) => {
    console.error(
      error instanceof SyntaxError ? "Invalid JSON." : error.message,
    );
    process.exitCode = 1;
  });
