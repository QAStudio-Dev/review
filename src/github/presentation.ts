import type { Finding } from "../core/contract.js";
import {
  assessMergeConfidence,
  formatMergeConfidence,
} from "./merge-confidence.js";

// Model output is plain text. Do not create mentions, task lists or embeds.
export function plain(text: string) {
  return text
    .replace(/\s+/g, " ")
    .replace(/@/g, "@\u200b")
    .replace(/([\\`*_{}[\]()<>#+.!|~&-])/g, "\\$1");
}

/** Path/code for a markdown code span — never run plain() first (escapes go literal). */
export function codeSpan(text: string) {
  const cleaned = text.replace(/\s+/g, " ").replace(/@/g, "@\u200b");
  let fence = "`";
  while (cleaned.includes(fence)) fence += "`";
  const pad = fence.length > 1 ? " " : "";
  return `${fence}${pad}${cleaned}${pad}${fence}`;
}

const severityLabel = {
  high: "🔴 High · resolve before merge",
  medium: "🟠 Medium · resolve before merge",
  low: "🟡 Low",
} as const;

export function findingComment(f: Finding) {
  return [
    `### ${severityLabel[f.severity]} · ${plain(f.issue)}`,
    "",
    `**Why it matters**`,
    plain(f.impact),
    "",
    `**Suggested fix**`,
    plain(f.fix),
  ].join("\n");
}

export function reviewStatus(coverage: {
  requests: number;
  skippedFiles: number;
  skippedHunks: number;
}) {
  if (!coverage.requests) return "Nothing to chew on";
  if (coverage.skippedFiles || coverage.skippedHunks) return "Partial pass";
  return "Advisory review";
}

export function reviewHeadline(status: string, findingCount: number) {
  if (status === "Nothing to chew on") {
    return `## QA Studio Review · ${status}`;
  }
  if (findingCount === 0) {
    return `## QA Studio Review · ${status} — looking clean`;
  }
  if (findingCount === 1) {
    return `## QA Studio Review · ${status} — 1 thing to double-check`;
  }
  return `## QA Studio Review · ${status} — ${findingCount} things to double-check`;
}

export function coverageLine(coverage: {
  files: number;
  skippedFiles: number;
  skippedHunks: number;
  requests: number;
}) {
  const bits = [
    `📁 **${coverage.files}** file${coverage.files === 1 ? "" : "s"}`,
    `🧪 **${coverage.requests}** batch${coverage.requests === 1 ? "" : "es"}`,
  ];
  if (coverage.skippedFiles) {
    bits.push(
      `⏭️ **${coverage.skippedFiles}** skipped file${coverage.skippedFiles === 1 ? "" : "s"}`,
    );
  }
  if (coverage.skippedHunks) {
    bits.push(
      `⏭️ **${coverage.skippedHunks}** skipped hunk${coverage.skippedHunks === 1 ? "" : "s"}`,
    );
  }
  return bits.join(" · ");
}

export function formatReviewBody(options: {
  summary: string;
  findings: Finding[];
  unplaced: Finding[];
  coverage: {
    files: number;
    skippedFiles: number;
    skippedHunks: number;
    requests: number;
  };
  dataMarker: string;
}) {
  const status = reviewStatus(options.coverage);
  const count = options.findings.length + options.unplaced.length;
  const confidence = assessMergeConfidence({
    findings: options.findings,
    unplaced: options.unplaced,
    coverage: options.coverage,
  });
  const parts = [
    reviewHeadline(status, count),
    `> ${plain(options.summary)}`,
    formatMergeConfidence(confidence),
    coverageLine(options.coverage),
  ];
  if (options.unplaced.length) {
    parts.push("### Couldn’t pin these to a line");
    for (const f of options.unplaced) {
      parts.push(
        `**Unverified:** ${codeSpan(f.path)}:${f.line}\n\n${findingComment(f)}`,
      );
    }
  }
  parts.push(
    "---",
    "_Advisory only — I never approve or request changes. Merge confidence is guidance, not a GitHub approval. Your keys, your agent._",
    options.dataMarker,
  );
  return parts.filter(Boolean).join("\n\n");
}

/** Indeterminate sliding bar for sticky progress comments (no fake %). */
export function loadingIndicator(elapsedMs = 0, width = 12) {
  const window = 3;
  const travel = Math.max(1, width - window);
  const cycle = travel * 2;
  const step = Math.floor(Math.max(0, elapsedMs) / 500) % cycle;
  const offset = step <= travel ? step : cycle - step;
  let bar = "";
  for (let i = 0; i < width; i++) {
    bar += i >= offset && i < offset + window ? "█" : "░";
  }
  return `\`${bar}\``;
}
