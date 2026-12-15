import { z } from "zod";
import { finding, priorities, type Config, type Finding } from "./contract.js";
import type { Plan, Report } from "./review.js";

export const MAX_PRIOR_PROMPT_BYTES = 4096;

const reviewData = z.strictObject({
  summary: z.string().optional(),
  findings: z.array(finding).max(20).default([]),
  unplaced: z.array(finding).max(20).default([]),
});

export function extractReviewData(body: string | null) {
  if (!body) return null;
  const match = body.match(/<!-- qa-studio-review-data:([A-Za-z0-9+/=]+) -->/);
  if (!match) return null;
  try {
    const parsed = reviewData.safeParse(
      JSON.parse(Buffer.from(match[1]!, "base64").toString()),
    );
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function priorFindingsFromData(
  data: z.infer<typeof reviewData> | null,
): Finding[] {
  if (!data) return [];
  return [...data.findings, ...data.unplaced].slice(0, 20);
}

export function formatPriorFindings(findings: Finding[]) {
  if (!findings.length) return "";
  const lines: string[] = [];
  let bytes = 0;
  for (let i = 0; i < findings.length; i++) {
    const f = findings[i]!;
    const line = `${i + 1}. [${f.severity}] ${f.path}:${f.line} ${f.side} — ${f.issue}. ${f.impact} Fix: ${f.fix}`;
    const size = Buffer.byteLength(line) + (lines.length ? 1 : 0);
    if (bytes + size > MAX_PRIOR_PROMPT_BYTES) break;
    lines.push(line);
    bytes += size;
  }
  return lines.join("\n");
}

export function locationKey(
  f: Pick<Finding, "path" | "side" | "line">,
): string {
  return JSON.stringify([f.path, f.side, f.line]);
}

export function anchorsFromPlan(plan: Plan): Set<string> {
  const anchors = new Set<string>();
  for (const batch of plan.batches) {
    for (const anchor of batch.anchors) anchors.add(anchor);
  }
  return anchors;
}

const rank = (f: Finding) => priorities.indexOf(f.severity);

function findingKey(f: Finding) {
  return locationKey(f) + f.issue.toLowerCase().replace(/\s+/g, " ");
}

/** Merge incremental findings with still-open, still-placeable prior findings. */
export function carryForward(
  report: Report,
  prior: Finding[],
  resolved: Iterable<number>,
  publishAnchors: Set<string>,
  config: Config,
): Report {
  const resolvedIdx = new Set(
    [...resolved].filter(
      (n) => Number.isInteger(n) && n >= 1 && n <= prior.length,
    ),
  );
  const min = priorities.indexOf(config.minSeverity);
  const findings: Finding[] = [];
  const unplaced: Finding[] = [];
  const seen = new Set<string>();

  const push = (f: Finding, placed: boolean) => {
    if (rank(f) < min) return;
    const key = findingKey(f);
    if (seen.has(key)) return;
    if (findings.length + unplaced.length >= config.maxComments) return;
    seen.add(key);
    (placed ? findings : unplaced).push(f);
  };

  for (const f of report.findings) {
    push(f, publishAnchors.has(locationKey(f)));
  }
  for (const f of report.unplaced) {
    push(f, publishAnchors.has(locationKey(f)));
  }
  for (let i = 0; i < prior.length; i++) {
    if (resolvedIdx.has(i + 1)) continue;
    const f = prior[i]!;
    if (!publishAnchors.has(locationKey(f))) continue;
    push(f, true);
  }

  return {
    summary: report.summary.slice(0, 1800),
    findings,
    unplaced,
  };
}
