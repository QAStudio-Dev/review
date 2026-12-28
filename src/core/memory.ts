import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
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
  /<!-- qa-studio-review-data-part:([a-f0-9]{40}):(?:([a-f0-9]{16}):)?(\d+)\/(\d+):([A-Za-z0-9+/=]+) -->/;
const JOB_REPORT_PART =
  /<!-- qa-studio-job-report-part:([a-f0-9]{40}):(?:([a-f0-9]{16}):)?(\d+)\/(\d+):([A-Za-z0-9+/=]+) -->/;
const JOB_REPORT_LOCATOR =
  /^qa-studio-job-report:([a-f0-9]{40})(?::([a-f0-9]{16}):([A-Za-z0-9_-]+))?$/;
const REVIEW_DATA_SPILL =
  /<!-- qa-studio-review-data-spill:([a-f0-9]{40}):([a-f0-9]{16}) -->/;
/** Inline job output stays under Linux's single environment-string limit. */
export const JOB_REPORT_INLINE_LIMIT = 125000;
/** Leave room for the part marker inside GitHub's 65,536-character comment cap. */
export const COMMENT_PART_CHARS = 60000;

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

export function newUploadId() {
  return randomBytes(8).toString("hex");
}

export function reviewDataPartMarker(
  sha: string,
  upload: string,
  index: number,
  total: number,
  chunk: string,
) {
  return `<!-- qa-studio-review-data-part:${sha}:${upload}:${index}/${total}:${chunk} -->`;
}

export function reviewDataSpillMarker(sha: string, upload: string) {
  return `<!-- qa-studio-review-data-spill:${sha}:${upload} -->`;
}

export function parseReviewDataSpill(
  body: string | null,
): { sha: string; upload: string } | null {
  const match = body?.match(REVIEW_DATA_SPILL);
  if (!match) return null;
  return { sha: match[1]!, upload: match[2]! };
}

type PartSet = { total: number; parts: Map<number, string> };

function completePayload(set: PartSet): string | null {
  if (set.parts.size !== set.total) return null;
  let payload = "";
  for (let i = 1; i <= set.total; i++) {
    const part = set.parts.get(i);
    if (!part) return null;
    payload += part;
  }
  return payload;
}

/**
 * Assemble one upload. Parts from different uploads never mix. When no upload
 * is named, the newest complete upload wins and a partial newer upload is ignored.
 */
function assembleParts(
  sha: string,
  bodies: string[],
  pattern: RegExp,
  upload?: string | null,
): string | null {
  const generations = new Map<string, PartSet>();
  const order: string[] = [];
  for (const body of bodies) {
    const match = body.match(pattern);
    if (!match || match[1] !== sha) continue;
    const generation = match[2] ?? "";
    const index = Number(match[3]);
    const declared = Number(match[4]);
    if (
      !Number.isInteger(index) ||
      !Number.isInteger(declared) ||
      declared < 1 ||
      index < 1 ||
      index > declared
    )
      continue;
    let set = generations.get(generation);
    if (!set) {
      set = { total: declared, parts: new Map() };
      generations.set(generation, set);
      order.push(generation);
    }
    if (set.total !== declared || set.parts.has(index)) continue;
    set.parts.set(index, match[5]!);
  }
  if (upload != null) {
    const set = generations.get(upload);
    return set ? completePayload(set) : null;
  }
  for (let i = order.length - 1; i >= 0; i--) {
    const payload = completePayload(generations.get(order[i]!)!);
    if (payload) return payload;
  }
  return null;
}

export function assembleReviewDataParts(
  sha: string,
  bodies: string[],
  upload?: string | null,
): string | null {
  return assembleParts(sha, bodies, DATA_PART, upload);
}

export type JobReportLocator = {
  sha: string;
  upload: string | null;
  key: string | null;
};

export function jobReportLocator(sha: string, upload?: string, key?: string) {
  if (upload && key) return `qa-studio-job-report:${sha}:${upload}:${key}`;
  return `qa-studio-job-report:${sha}`;
}

export function parseJobReportLocator(value: string): JobReportLocator | null {
  const match = value.match(JOB_REPORT_LOCATOR);
  if (!match) return null;
  return {
    sha: match[1]!,
    upload: match[2] ?? null,
    key: match[3] ?? null,
  };
}

export function jobReportPartMarker(
  sha: string,
  upload: string,
  index: number,
  total: number,
  chunk: string,
) {
  return `<!-- qa-studio-job-report-part:${sha}:${upload}:${index}/${total}:${chunk} -->`;
}

export function assembleJobReportParts(
  sha: string,
  bodies: string[],
  upload?: string | null,
): string | null {
  return assembleParts(sha, bodies, JOB_REPORT_PART, upload);
}

export function isJobReportPart(
  body: string,
  sha: string,
  upload?: string | null,
) {
  if (!body.includes(`qa-studio-job-report-part:${sha}:`)) return false; // pragma: allowlist secret
  if (upload == null) return true;
  return body.includes(`qa-studio-job-report-part:${sha}:${upload}:`);
}

export function isReviewDataPart(body: string, sha: string) {
  return body.includes(`qa-studio-review-data-part:${sha}:`);
}

/** Encrypt an oversized job report so PR comments are not a readable handoff. */
export function sealJobReport(payload: string): {
  sealed: string;
  key: string;
} {
  const key = randomBytes(32);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([
    cipher.update(payload, "utf8"),
    cipher.final(),
  ]);
  return {
    sealed: Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString(
      "base64",
    ),
    key: key.toString("base64url"),
  };
}

export function openJobReport(sealed: string, key: string): string {
  const buf = Buffer.from(sealed, "base64");
  if (buf.length < 28) throw Error("Stored review report could not be read.");
  const decipher = createDecipheriv(
    "aes-256-gcm",
    Buffer.from(key, "base64url"),
    buf.subarray(0, 12),
  );
  decipher.setAuthTag(buf.subarray(12, 28));
  return Buffer.concat([
    decipher.update(buf.subarray(28)),
    decipher.final(),
  ]).toString("utf8");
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
