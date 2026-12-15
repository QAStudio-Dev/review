import parse from "parse-diff";
import picomatch from "picomatch";
import { z } from "zod";
import {
  finding,
  priorities,
  response,
  type Adapter,
  type Config,
  type Finding,
  type Request,
} from "./contract.js";

export interface FileChange {
  path: string;
  chunks: parse.Chunk[];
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
export function prepare(files: FileChange[], config: Config) {
  const ignored = picomatch([...exclusions, ...config.ignore], {
    dot: true,
    nonegate: true,
  });
  const batches: Batch[] = [];
  let bytes = 0,
    skippedFiles = 0,
    skippedHunks = 0;
  for (const { path, chunks } of files) {
    if (!path || ignored(path) || !chunks.length || path.length > 1024) {
      skippedFiles++;
      continue;
    }
    for (const chunk of chunks) {
      const anchors: string[] = [];
      const lines = chunk.changes.map((c) => {
        if (c.type === "normal" || c.content.startsWith("\\")) return c.content;
        const side = c.type === "add" ? "RIGHT" : "LEFT";
        anchors.push(location({ path, side, line: c.ln }));
        return `${c.content[0]}${c.ln} ${c.content.slice(1)}`;
      });
      const text = `File ${JSON.stringify(path)}\n${chunk.content}\n${lines.join("\n")}\n`;
      const size = Buffer.byteLength(text);
      const limit = Math.min(config.maxInputBytes, 48000);
      if (
        !anchors.length ||
        size > limit ||
        bytes + size > config.maxInputBytes
      ) {
        skippedHunks++;
        continue;
      }
      let batch = batches.at(-1);
      if (!batch || Buffer.byteLength(batch.request.diff) + size > limit) {
        if (batches.length >= config.maxRequests) {
          skippedHunks++;
          continue;
        }
        batch = {
          request: { version: 1, guidance: config.guidance, diff: "" },
          anchors: new Set(),
        };
        batches.push(batch);
      }
      bytes += size;
      batch.request.diff += text;
      for (const anchor of anchors) batch.anchors.add(anchor);
    }
  }
  return {
    batches,
    coverage: {
      files: files.length,
      skippedFiles,
      skippedHunks,
      bytes,
      requests: batches.length,
    },
  };
}
export type Plan = ReturnType<typeof prepare>;

export const reportSchema = z.strictObject({
  summary: z.string().max(1800),
  findings: z.array(finding).max(20),
  unplaced: z.array(finding).max(20),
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
    findings.some((f) => !plan.batches.some((b) => b.anchors.has(location(f))))
  ) {
    throw Error("Report no longer matches patch or policy.");
  }
  return { summary, findings, unplaced };
}

export async function analyze(
  plan: Plan,
  config: Config,
  adapter: Adapter,
): Promise<Report> {
  const summaries = new Set<string>();
  const candidates: { finding: Finding; placed: boolean }[] = [];
  for (const { request, anchors } of plan.batches) {
    const result = response.safeParse(await adapter(request));
    if (!result.success)
      throw Error("Invalid agent response; expected review schema.");
    summaries.add(result.data.summary);
    for (const f of result.data.findings) {
      if (rank(f) >= priorities.indexOf(config.minSeverity)) {
        candidates.push({ finding: f, placed: anchors.has(location(f)) });
      }
    }
  }
  const report: Report = {
    summary: [...summaries].join(" ").slice(0, 1800),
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
  return report;
}
