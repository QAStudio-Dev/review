import { createRequire } from "node:module";
import parseDiff from "parse-diff";
import type { Change, Chunk, File } from "parse-diff";
import picomatch from "picomatch";
import { z } from "zod";
import {
  finding,
  MAX_FINDINGS,
  mergeSummaries,
  priorities,
  response,
  summary,
  type Adapter,
  type Config,
  type Finding,
  type Request,
  type Summary,
} from "./contract.js";
import {
  formatLearningsBlock,
  selectLearningsForDiff,
  type Learning,
} from "./learnings.js";
import {
  anchorsFromPlan,
  carryForward,
  formatPriorFindings,
} from "./memory.js";
import { isHighRiskPath, orderByRisk } from "./risk.js";
import {
  describeRepairs,
  formatSchemaFailure,
  looksLikeJsonSchemaEcho,
  normalizeReviewResponse,
} from "./schema-diagnostics.js";

/** Appended once when the model returns a JSON Schema document instead of a review. */
export const SCHEMA_ECHO_RETRY_NUDGE =
  "CRITICAL: Reply with one filled review instance object that has summary object (changes/tests/residualRisk), findings array, and resolved array. Do not return the JSON Schema document or keys like $schema, type, properties, required, or additionalProperties.";

// parse-diff is CJS. esbuild bundles the default import; under tsx the same
// import can be an empty object, so fall back to createRequire for source tests.
const parse: (diff: string | undefined) => File[] =
  typeof parseDiff === "function"
    ? (parseDiff as (diff: string | undefined) => File[])
    : (createRequire(import.meta.url)("parse-diff") as (
        diff: string | undefined,
      ) => File[]);

export interface FileChange {
  path: string;
  chunks: Chunk[];
}

export function fromDiff(diff: string): FileChange[] {
  return parse(diff).map((file) => ({
    path: (file.to === "/dev/null" ? file.from : file.to) ?? "",
    chunks: file.chunks,
  }));
}

const exclusions = [
  "**/{node_modules,vendor,dist,build,coverage}/**",
  "**/{package-lock.json,pnpm-lock.yaml,yarn.lock,Cargo.lock,*.min.*,*.generated.*,*.map}",
  "**/{.env,.env.*,*.pem,*.key}",
];
const location = ({
  path,
  side,
  line,
}: Pick<Finding, "path" | "side" | "line">) =>
  JSON.stringify([path, side, line]);

export interface Batch {
  request: Request;
  anchors: Set<string>;
}

export type SkipReason =
  "ignored" | "no_patch" | "empty" | "too_long" | "truncated";
export interface SkippedFile {
  path: string;
  reason: SkipReason;
  /** How many skipped files this entry represents (default 1). */
  count?: number;
}

const MAX_SKIPPED_LIST = 12;

/** Per-request diff size. Caps each agent invocation's context, not coverage. */
const BATCH_BYTES = 48000;

function numberedChange(c: Change): string {
  if (c.type === "normal" || c.content.startsWith("\\")) return c.content;
  return `${c.content[0]}${c.ln} ${c.content.slice(1)}`;
}

/** Same numbered hunk text prepare sends to the model, including the File line. */
export function serializeHunk(
  path: string,
  chunk: Pick<Chunk, "content" | "changes">,
): string {
  return `File ${JSON.stringify(path)}\n${chunk.content}\n${chunk.changes.map(numberedChange).join("\n")}\n`;
}

function rebuildPiece(
  chunk: Chunk,
  changes: Change[],
  lastOld: number,
  lastNew: number,
): { piece: Chunk; lastOld: number; lastNew: number } {
  const oldLines = changes.filter((c) => c.type !== "add").length;
  const newLines = changes.filter((c) => c.type !== "del").length;
  const firstOld = changes.find((c) => c.type !== "add");
  const firstNew = changes.find((c) => c.type !== "del");
  const oldStart = firstOld
    ? firstOld.type === "normal"
      ? (firstOld.ln1 ?? lastOld)
      : (firstOld.ln ?? lastOld)
    : lastOld;
  const newStart = firstNew
    ? firstNew.type === "normal"
      ? (firstNew.ln2 ?? lastNew)
      : (firstNew.ln ?? lastNew)
    : lastNew;
  let nextOld = lastOld;
  let nextNew = lastNew;
  for (const c of changes) {
    if (c.type === "normal") {
      nextOld = c.ln1 ?? nextOld;
      nextNew = c.ln2 ?? nextNew;
    } else if (c.type === "del") nextOld = c.ln;
    else nextNew = c.ln;
  }
  return {
    piece: {
      ...chunk,
      content: `@@ -${oldStart},${oldLines} +${newStart},${newLines} @@`,
      changes,
      oldStart,
      newStart,
      oldLines,
      newLines,
    },
    lastOld: nextOld,
    lastNew: nextNew,
  };
}

/**
 * Split a hunk that exceeds the per-request diff budget into whole-line pieces,
 * each with a reconstructed @@ header. Anchors come from each change's own line
 * metadata (ln/ln1/ln2), so the reconstructed headers are informational only —
 * comment placement stays exact. A single change larger than the budget remains
 * oversized and is skipped by the caller, as before.
 */
export function splitChunk(chunk: Chunk, limit: number, path: string): Chunk[] {
  if (Buffer.byteLength(serializeHunk(path, chunk)) <= limit) return [chunk];

  const groups: Change[][] = [];
  let group: Change[] = [];
  let lastOld = chunk.oldStart;
  let lastNew = chunk.newStart;
  const pathOverhead = Buffer.byteLength(`File ${JSON.stringify(path)}\n`);
  const lineBytes = chunk.changes.map((change) =>
    Buffer.byteLength(numberedChange(change)),
  );
  type Acc = {
    count: number;
    bytes: number;
    oldLines: number;
    newLines: number;
    oldStart: number;
    newStart: number;
    sawOld: boolean;
    sawNew: boolean;
  };
  const emptyAcc = (): Acc => ({
    count: 0,
    bytes: 0,
    oldLines: 0,
    newLines: 0,
    oldStart: lastOld,
    newStart: lastNew,
    sawOld: Boolean(0),
    sawNew: Boolean(0),
  });
  const withChange = (acc: Acc, change: Change, bytes: number): Acc => {
    const next = { ...acc, count: acc.count + 1, bytes: acc.bytes + bytes };
    if (change.type !== "add") {
      next.oldLines++;
      if (!next.sawOld) {
        next.sawOld = true;
        next.oldStart =
          change.type === "normal"
            ? (change.ln1 ?? lastOld)
            : (change.ln ?? lastOld);
      }
    }
    if (change.type !== "del") {
      next.newLines++;
      if (!next.sawNew) {
        next.sawNew = true;
        next.newStart =
          change.type === "normal"
            ? (change.ln2 ?? lastNew)
            : (change.ln ?? lastNew);
      }
    }
    return next;
  };
  const pieceBytes = (acc: Acc) =>
    pathOverhead +
    Buffer.byteLength(
      `@@ -${acc.oldStart},${acc.oldLines} +${acc.newStart},${acc.newLines} @@`,
    ) +
    1 +
    acc.bytes +
    Math.max(0, acc.count - 1) +
    1;

  let acc = emptyAcc();
  for (let i = 0; i < chunk.changes.length; i++) {
    const change = chunk.changes[i]!;
    const next = withChange(acc, change, lineBytes[i]!);
    if (group.length && pieceBytes(next) > limit) {
      groups.push(group);
      const rebuilt = rebuildPiece(chunk, group, lastOld, lastNew);
      lastOld = rebuilt.lastOld;
      lastNew = rebuilt.lastNew;
      group = [];
      acc = emptyAcc();
    }
    group.push(change);
    acc =
      group.length === 1 ? withChange(emptyAcc(), change, lineBytes[i]!) : next;
  }
  if (group.length) groups.push(group);

  lastOld = chunk.oldStart;
  lastNew = chunk.newStart;
  return groups.map((changes) => {
    const rebuilt = rebuildPiece(chunk, changes, lastOld, lastNew);
    lastOld = rebuilt.lastOld;
    lastNew = rebuilt.lastNew;
    return rebuilt.piece;
  });
}

export function prepare(
  files: FileChange[],
  config: Config,
  learnings: Learning[] = [],
  memory: { prior: Finding[]; incremental: boolean } = {
    prior: [],
    incremental: false, // pragma: allowlist secret
  },
  context = "",
) {
  const ignored = picomatch([...exclusions, ...config.ignore], {
    dot: true,
    nonegate: true,
  });
  const priorText = formatPriorFindings(memory.prior);
  const batches: Batch[] = [];
  // Changed lines from the parsed diff, including hunks the model budget skips.
  const anchors = new Set<string>();
  const skipped: SkippedFile[] = [];
  const highRiskSkippedPaths = new Set<string>();
  let bytes = 0,
    ignoredFiles = 0,
    skippedFiles = 0,
    skippedHunks = 0;
  const noteSkip = (path: string, reason: SkipReason) => {
    if (reason === "ignored") ignoredFiles++;
    else skippedFiles++;
    if (reason !== "ignored" && isHighRiskPath(path)) {
      highRiskSkippedPaths.add(path || "(empty path)");
    }
    if (skipped.length < MAX_SKIPPED_LIST)
      skipped.push({ path: path || "(empty path)", reason });
  };
  // Prefer auth / schema / public API / reporter paths when the budget truncates.
  // 0 = unlimited: no total diff budget and no request cap. Even unlimited mode
  // keeps BATCH_BYTES as a per-request guard; oversized hunks are split into
  // whole-line pieces instead of skipped, so whole PRs stay reviewable.
  const unlimitedInput = config.maxInputBytes === 0;
  const unlimitedRequests = config.maxRequests === 0;
  const limit = unlimitedInput
    ? BATCH_BYTES
    : Math.min(config.maxInputBytes, BATCH_BYTES);
  for (const { path, chunks } of orderByRisk(files)) {
    if (!path) {
      noteSkip(path, "empty");
      continue;
    }
    if (path.length > 1024) {
      noteSkip(path.slice(0, 200) + "…", "too_long");
      continue;
    }
    if (ignored(path)) {
      noteSkip(path, "ignored");
      continue;
    }
    if (!chunks.length) {
      noteSkip(path, "no_patch");
      continue;
    }
    const pieces = unlimitedInput
      ? chunks.flatMap((chunk) => splitChunk(chunk, limit, path))
      : chunks;
    for (const chunk of pieces) {
      const hunkAnchors: string[] = [];
      for (const c of chunk.changes) {
        if (c.type === "normal" || c.content.startsWith("\\")) continue;
        const side = c.type === "add" ? "RIGHT" : "LEFT";
        hunkAnchors.push(location({ path, side, line: c.ln }));
      }
      for (const anchor of hunkAnchors) anchors.add(anchor);
      const text = serializeHunk(path, {
        content: chunk.content,
        changes: chunk.changes,
      });
      const size = Buffer.byteLength(text);
      const overBudget =
        size > limit ||
        (!unlimitedInput && bytes + size > config.maxInputBytes);
      // Split pieces can be context-only. They are not review gaps, and they
      // must not open a new capped request ahead of later changed hunks.
      if (!hunkAnchors.length) {
        if (!unlimitedInput || overBudget) {
          if (!unlimitedInput) {
            skippedHunks++;
            if (isHighRiskPath(path)) highRiskSkippedPaths.add(path);
          }
          continue;
        }
        const batch = batches.at(-1);
        if (!batch || Buffer.byteLength(batch.request.diff) + size > limit)
          continue;
        bytes += size;
        batch.request.diff += text;
        continue;
      } else if (overBudget) {
        skippedHunks++;
        if (isHighRiskPath(path)) highRiskSkippedPaths.add(path);
        continue;
      }
      let batch = batches.at(-1);
      if (!batch || Buffer.byteLength(batch.request.diff) + size > limit) {
        if (!unlimitedRequests && batches.length >= config.maxRequests) {
          if (hunkAnchors.length) {
            skippedHunks++;
            if (isHighRiskPath(path)) highRiskSkippedPaths.add(path);
          }
          continue;
        }
        batch = {
          request: {
            version: 1,
            guidance: config.guidance,
            learnings: "",
            priorFindings: priorText,
            incremental: memory.incremental,
            context,
            diff: "",
          },
          anchors: new Set(),
        };
        batches.push(batch);
      }
      bytes += size;
      batch.request.diff += text;
      for (const anchor of hunkAnchors) batch.anchors.add(anchor);
    }
  }
  for (const batch of batches) {
    batch.request.learnings = formatLearningsBlock(
      selectLearningsForDiff(learnings, batch.request.diff),
    );
  }
  // Prefer high-risk file gaps in the Coverage list; do not invent entries for
  // hunk-budget skips (those are counted via skippedHunks + highRiskSkipped).
  if (highRiskSkippedPaths.size && skipped.length) {
    const prioritized: SkippedFile[] = [];
    const rest: SkippedFile[] = [];
    for (const entry of skipped) {
      (highRiskSkippedPaths.has(entry.path) ? prioritized : rest).push(entry);
    }
    skipped.length = 0;
    skipped.push(...prioritized, ...rest);
    if (skipped.length > MAX_SKIPPED_LIST) skipped.length = MAX_SKIPPED_LIST;
  }
  return {
    batches,
    anchors,
    coverage: {
      files: files.length,
      ignoredFiles,
      skippedFiles,
      skippedHunks,
      skipped,
      highRiskSkipped: highRiskSkippedPaths.size,
      bytes,
      requests: batches.length,
    },
  };
}
export type Plan = ReturnType<typeof prepare>;

export const reportSchema = z.strictObject({
  summary,
  findings: z.array(finding).max(MAX_FINDINGS),
  unplaced: z.array(finding).max(MAX_FINDINGS),
});
export type Report = z.infer<typeof reportSchema>;
const rank = (f: Finding) => priorities.indexOf(f.severity);

// Repeat policy and anchor checks in the publisher; never trust job outputs.
export function validateReport(
  raw: unknown,
  plan: Plan,
  config: Config,
): Report {
  const parsed = reportSchema.safeParse(raw);
  if (!parsed.success) throw Error("Invalid review report.");
  const { summary, findings, unplaced } = parsed.data;
  if (
    findings.length + unplaced.length > config.maxComments ||
    [...findings, ...unplaced].some(
      (f) => rank(f) < priorities.indexOf(config.minSeverity),
    ) ||
    findings.some((f) => !plan.anchors.has(location(f)))
  ) {
    throw Error("Report no longer matches patch or policy.");
  }
  return { summary, findings, unplaced };
}

export type ProgressEvent =
  | { type: "batch_start"; index: number; total: number }
  | { type: "batch_end"; index: number; total: number }
  | { type: "validate"; total: number };

function parseReviewResponse(
  raw: unknown,
):
  | { success: true; data: z.infer<typeof response> }
  | { success: false; message: string } {
  // pragma: allowlist secret
  let parsed = response.safeParse(raw);
  if (parsed.success) return parsed;
  const first = formatSchemaFailure(
    "Invalid agent response; expected review schema",
    raw,
    parsed.error,
  );
  console.error(first.detail);
  const { value, repairs } = normalizeReviewResponse(raw);
  const repaired = response.safeParse(value);
  if (repaired.success) {
    console.error(
      `Recovered review schema after normalize (${describeRepairs(repairs)}).`,
    );
    return repaired;
  }
  const second = formatSchemaFailure(
    "Invalid agent response after normalize; expected review schema",
    value,
    repaired.error,
  );
  console.error(second.detail);
  return { success: false, message: second.message }; // pragma: allowlist secret
}

export async function analyze(
  plan: Plan,
  config: Config,
  adapter: Adapter,
  onProgress?: (event: ProgressEvent) => void | Promise<void>,
  memory?: { prior: Finding[]; publishPlan: Plan },
): Promise<Report> {
  const summaries: Summary[] = [];
  const candidates: { finding: Finding; placed: boolean }[] = [];
  const resolved = new Set<number>();
  const total = plan.batches.length;
  for (let i = 0; i < plan.batches.length; i++) {
    const { request, anchors } = plan.batches[i]!;
    await onProgress?.({ type: "batch_start", index: i + 1, total });
    let raw = await adapter(request);
    let parsed = parseReviewResponse(raw);
    if (!parsed.success && looksLikeJsonSchemaEcho(raw)) {
      console.error(
        "Agent returned JSON Schema instead of a review instance; retrying once.",
      );
      raw = await adapter({
        ...request,
        guidance: [request.guidance, SCHEMA_ECHO_RETRY_NUDGE]
          .filter((part) => part.trim())
          .join("\n"),
      });
      parsed = parseReviewResponse(raw);
    }
    if (!parsed.success) {
      throw Error(parsed.message);
    }
    const batch = parsed.data;
    await onProgress?.({ type: "batch_end", index: i + 1, total });
    summaries.push(batch.summary);
    for (const index of batch.resolved) resolved.add(index);
    for (const f of batch.findings) {
      if (rank(f) >= priorities.indexOf(config.minSeverity)) {
        candidates.push({ finding: f, placed: anchors.has(location(f)) });
      }
    }
  }
  await onProgress?.({ type: "validate", total });
  const report: Report = {
    summary: mergeSummaries(summaries),
    findings: [],
    unplaced: [],
  };
  const seen = new Set<string>();
  for (const { finding: f, placed } of candidates.sort(
    (a, b) => rank(b.finding) - rank(a.finding),
  )) {
    const key = location(f) + f.issue.toLowerCase().replace(/\s+/g, " ");
    if (seen.has(key)) continue;
    seen.add(key);
    (placed ? report.findings : report.unplaced).push(f);
    if (seen.size >= config.maxComments) break;
  }
  if (!memory?.prior.length) return report;
  return carryForward(
    report,
    memory.prior,
    resolved,
    anchorsFromPlan(memory.publishPlan),
    config,
  );
}
