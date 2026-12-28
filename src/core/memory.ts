import { gunzipSync, gzipSync } from "node:zlib";
import { z } from "zod";
import {
  coerceSummary,
  finding,
  MAX_FINDINGS,
  priorities,
  summary,
  type Config,
  type Finding,
  type Summary,
} from "./contract.js";
import type { Plan, Report } from "./review.js";

export const MAX_PRIOR_PROMPT_BYTES = 4096;
export const REVIEW_BODY_LIMIT = 60000;
const DATA_PART =
  /<!-- qa-studio-review-data-part:([a-f0-9]{40}):(\d+)\/(\d+):([A-Za-z0-9+/=]+) -->/;

// z.object strips unknown keys (e.g. mergeConfidence from publish) instead of
// rejecting the whole marker payload the way strictObject would.
const reviewData = z.object({
  summary: z.union([summary, z.string()]).optional(),
  findings: z.array(finding).max(MAX_FINDINGS).default([]),
  unplaced: z.array(finding).max(MAX_FINDINGS).default([]),
  mergeConfidence: z
    .object({
      incomplete: z.boolean().optional(),
    })
    .optional(),
});

export type ReviewData = {
  summary?: Summary;
  findings: Finding[];
  unplaced: Finding[];
  incomplete: boolean;
};

/** Gzip JSON, then base64. Readers still accept legacy uncompressed payloads. */
export function encodePayload(value: unknown): string {
  return gzipSync(Buffer.from(JSON.stringify(value))).toString("base64");
}

export function decodePayload(encoded: string): unknown {
  const buf = Buffer.from(encoded, "base64");
  const raw =
    buf.length >= 2 && buf[0] === 0x1f && buf[1] === 0x8b
      ? gunzipSync(buf)
      : buf;
  return JSON.parse(raw.toString());
}

export function parseReviewDataPayload(payload: string): ReviewData | null {
  try {
    const parsed = reviewData.safeParse(decodePayload(payload));
    if (!parsed.success) return null;
    return {
      summary: coerceSummary(parsed.data.summary),
      findings: parsed.data.findings,
      unplaced: parsed.data.unplaced,
      incomplete: parsed.data.mergeConfidence?.incomplete === true,
    };
  } catch {
    return null;
  }
}

export function extractReviewData(body: string | null): ReviewData | null {
  if (!body) return null;
  const match = body.match(/<!-- qa-studio-review-data:([A-Za-z0-9+/=]+) -->/);
  if (!match) return null;
  return parseReviewDataPayload(match[1]!);
}

export function reviewDataPartMarker(
  sha: string,
  index: number,
  total: number,
  chunk: string,
) {
  return `<!-- qa-studio-review-data-part:${sha}:${index}/${total}:${chunk} -->`;
}

export function assembleReviewDataParts(
  sha: string,
  bodies: string[],
): string | null {
  const parts = new Map<number, { total: number; chunk: string }>();
  for (const body of bodies) {
    const match = body.match(DATA_PART);
    if (!match || match[1] !== sha) continue;
    parts.set(Number(match[2]), {
      total: Number(match[3]),
      chunk: match[4]!,
    });
  }
  if (!parts.size) return null;
  const total = [...parts.values()][0]!.total;
  if (!Number.isInteger(total) || total < 1 || parts.size !== total)
    return null;
  let payload = "";
  for (let i = 1; i <= total; i++) {
    const part = parts.get(i);
    if (!part || part.total !== total) return null;
    payload += part.chunk;
  }
  return payload;
}

export function priorFindingsFromData(data: ReviewData | null): Finding[] {
  if (!data) return [];
  return [...data.findings, ...data.unplaced].slice(0, MAX_FINDINGS);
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
  return new Set(plan.anchors);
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
  // New findings keep the placement analyze already decided. A restated
  // still-open prior is left for the prior loop, which can place it again.
  for (const f of report.unplaced) {
    const carried = prior.some(
      (p, i) =>
        !resolvedIdx.has(i + 1) &&
        findingKey(p) === findingKey(f) &&
        publishAnchors.has(locationKey(p)),
    );
    if (carried) continue;
    push(f, false);
  }
  for (let i = 0; i < prior.length; i++) {
    if (resolvedIdx.has(i + 1)) continue;
    const f = prior[i]!;
    if (!publishAnchors.has(locationKey(f))) continue;
    push(f, true);
  }

  return {
    summary: report.summary,
    findings,
    unplaced,
  };
}
