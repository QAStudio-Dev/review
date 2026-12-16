import type { Finding } from "../core/contract.js";
import type { SkippedFile } from "../core/review.js";
import {
  assessMergeConfidence,
  formatMergeConfidence,
  type MergeConfidence,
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
  if (!coverage.requests) return "Nothing to review";
  if (coverage.skippedFiles || coverage.skippedHunks) return "Partial coverage";
  return "Advisory";
}

export function reviewHeadline(status: string, findingCount: number) {
  if (status === "Nothing to review") {
    return `## QA Studio Review · ${status}`;
  }
  if (findingCount === 0) {
    return `## QA Studio Review · ${status} — looking clean`;
  }
  if (findingCount === 1) {
    return `## QA Studio Review · ${status} — 1 finding`;
  }
  return `## QA Studio Review · ${status} — ${findingCount} findings`;
}

const skipReasonLabel: Record<SkippedFile["reason"], string> = {
  ignored: "ignored path (`dist/**`, lockfiles, secrets, or config `ignore`)",
  no_patch: "no text patch (binary, rename-only, or incomplete diff)",
  empty: "empty path",
  too_long: "path too long",
  truncated: "beyond GitHub compare page",
};

export function coverageSection(coverage: {
  files: number;
  skippedFiles: number;
  skippedHunks: number;
  requests: number;
  skipped?: SkippedFile[];
}) {
  const reviewed = Math.max(0, coverage.files - coverage.skippedFiles);
  const lines = [
    "### Coverage",
    `- **Considered:** ${coverage.files} file${coverage.files === 1 ? "" : "s"}`,
    `- **Reviewed:** ${reviewed} file${reviewed === 1 ? "" : "s"} · ${coverage.requests} batch${coverage.requests === 1 ? "" : "es"}`,
  ];
  if (coverage.skippedFiles) {
    lines.push(
      `- **Skipped files:** ${coverage.skippedFiles} (marks coverage incomplete automatically — not a code finding)`,
    );
    const listed = coverage.skipped ?? [];
    for (const s of listed) {
      lines.push(`  - ${codeSpan(s.path)} — ${skipReasonLabel[s.reason]}`);
    }
    const accounted = listed.reduce((n, s) => n + (s.count ?? 1), 0);
    const unlisted = coverage.skippedFiles - accounted;
    if (unlisted > 0) {
      lines.push(`  - _+${unlisted} more not listed (list cap)_`);
    }
  }
  if (coverage.skippedHunks) {
    lines.push(
      `- **Skipped hunks:** ${coverage.skippedHunks} (oversized or over the batch budget)`,
    );
  }
  return lines.join("\n");
}

/** @deprecated Prefer coverageSection — kept for existing tests. */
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

function verdictLine(confidence: MergeConfidence, findingCount: number) {
  const findings = findingCount === 0 ? "none" : `${findingCount} reported`;
  return [
    "**Verdict:** " +
      [
        confidence.risk === "low"
          ? "🟢 Low risk"
          : confidence.risk === "medium"
            ? "🟠 Medium risk"
            : "🔴 High risk",
        confidence.readiness === "clear"
          ? "looks merge-ready on the reviewed diff"
          : confidence.readiness === "resolve_before_merge"
            ? "resolve findings before merging"
            : "coverage incomplete — skim skipped paths",
      ].join(" · "),
    `**Findings:** ${findings}`,
  ].join("\n");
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
    skipped?: SkippedFile[];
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
    verdictLine(confidence, count),
    "### What changed",
    plain(options.summary),
    coverageSection(options.coverage),
    formatMergeConfidence(confidence),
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

/**
 * Animated wave-bars GIF for sticky progress comments.
 * GitHub issue/PR markdown cannot CSS-animate, so we embed a looping GIF.
 * Heartbeat still rewrites elapsed text; the GIF animates continuously.
 */
export const PROGRESS_INDICATOR_URL =
  "https://raw.githubusercontent.com/qastudio-dev/review/main/docs/assets/progress-wave.gif";

export function loadingIndicator(_elapsedMs = 0) {
  return `<img src="${PROGRESS_INDICATOR_URL}" alt="Working" width="180" height="28" />`;
}
