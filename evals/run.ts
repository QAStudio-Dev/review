import { readFileSync, readdirSync } from "node:fs";
import { parseArgs } from "node:util";
import { z } from "zod";
import { createAdapter } from "../src/adapters.js";
import { finding, readConfig, type Finding } from "../src/core/contract.js";
import { analyze, fromDiff, prepare } from "../src/core/review.js";

const { values } = parseArgs({
  options: {
    live: { type: "boolean" },
    adapter: { type: "string" },
    model: { type: "string" },
    "base-url": { type: "string" },
  },
});
const fixture = z.strictObject({
  reason: z.string().min(1),
  diff: z.string().min(1),
  expected: z.array(finding),
});
const dir = new URL("./cases/", import.meta.url);
const config = readConfig();
const location = (f: Finding) => `${f.path}:${f.side}:${f.line}`;
const stats = {
  misses: 0,
  falsePositives: 0,
  requests: 0,
  tokens: 0,
  usageReports: 0,
};
const adapter = values.live
  ? createAdapter(
      values.adapter ?? "",
      values.model ?? "",
      values["base-url"],
      undefined,
      (tokens) => {
        stats.tokens += tokens;
        stats.usageReports++;
      },
    )
  : null;
console.log(
  adapter
    ? `Live: ${values.adapter}/${values.model}`
    : "Offline fixture replay (not a model score)",
);
for (const file of readdirSync(dir)
  .filter((f) => f.endsWith(".json"))
  .sort()) {
  const test = fixture.parse(
    JSON.parse(readFileSync(new URL(file, dir), "utf8")),
  );
  const plan = prepare(fromDiff(test.diff), config);
  if (
    plan.batches.length !== 1 ||
    plan.coverage.ignoredFiles ||
    plan.coverage.skippedFiles ||
    plan.coverage.skippedHunks
  ) {
    throw Error(`${file}: supply a minimal single-batch diff.`);
  }
  const result = await analyze(
    plan,
    config,
    adapter ??
      (async () => ({
        summary: {
          changes: [{ category: "other", text: test.reason.slice(0, 200) }],
          tests: "Eval fixture.",
          residualRisk: "Eval fixture.",
        },
        findings: test.expected,
      })),
  );
  if (adapter) stats.requests++;
  const missing = new Set(test.expected.map(location));
  let extras = result.unplaced.length;
  for (const f of result.findings) if (!missing.delete(location(f))) extras++;
  stats.misses += missing.size;
  stats.falsePositives += extras;
  console.log(file, {
    missing: [...missing],
    extras,
    issues: result.findings.map((f) => f.issue),
  });
}
console.log(stats);
if (stats.misses || stats.falsePositives) process.exitCode = 1;
