#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { readConfig, schema, type Adapter } from "./core/contract.js";
import { analyze, fromDiff, prepare } from "./core/review.js";

async function main() {
  const { values } = parseArgs({
    options: {
      config: { type: "string" },
      diff: { type: "string" },
      results: { type: "string" },
      help: { type: "boolean", short: "h" },
      schema: { type: "boolean" },
    },
  });
  if (values.help) {
    console.log(`QA Studio Review
  git diff | qa-review                         Preview numbered requests offline
  qa-review --diff patch.diff --config rules.yml
  qa-review --results replies.json < patch.diff  Replay one response per request
  qa-review --schema                           Print response JSON Schema`);
    return;
  }
  if (values.schema) return schema;
  const config = readConfig(
    values.config ? readFileSync(values.config, "utf8") : "",
  );
  const diff = readFileSync(values.diff ?? 0, "utf8");
  const plan = prepare(fromDiff(diff), config);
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
