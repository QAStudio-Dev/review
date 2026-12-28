import {
  CATEGORY_LABELS,
  changeCategories,
  type Finding,
  type Summary,
} from "../core/contract.js";
import { REVIEW_BODY_LIMIT } from "../core/memory.js";
import type { SkippedFile } from "../core/review.js";
import {
  assessMergeConfidence,
  formatVerdictAlert,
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

const severityAlert = {
  high: "CAUTION",
  medium: "WARNING",
  low: "NOTE",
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

export function unplacedFindingBlock(f: Finding) {
  const kind = severityAlert[f.severity];
  return [
    `> [!${kind}]`,
    `> **Unverified** · ${codeSpan(f.path)}:${f.line}`,
    ">",
    `> ${severityLabel[f.severity]} · ${plain(f.issue)}`,
    ">",
    `> **Why it matters:** ${plain(f.impact)}`,
    ">",
    `> **Suggested fix:** ${plain(f.fix)}`,
  ].join("\n");
}

export function reviewStatus(coverage: {
  requests: number;
  skippedFiles: number;
  skippedHunks: number;
  ignoredFiles?: number;
}) {
  if (!coverage.requests) return "Nothing to review";
  // Intentional ignores do not mark partial — only real gaps do.
  if (coverage.skippedFiles || coverage.skippedHunks) return "Partial coverage";
  return "Advisory";
}

export function reviewHeadline(status: string, findingCount: number) {
  if (status === "Nothing to review") {
    return `## Code review · ${status}`;
  }
  if (status === "Partial coverage") {
    if (findingCount === 0) {
      return `## Code review · ${status} — looking clean`;
    }
    if (findingCount === 1) {
      return `## Code review · ${status} — 1 finding`;
    }
    return `## Code review · ${status} — ${findingCount} findings`;
  }
  if (findingCount === 0) {
    return `## Code review · looking clean`;
  }
  if (findingCount === 1) {
    return `## Code review · 1 finding`;
  }
  return `## Code review · ${findingCount} findings`;
}

const gapReasonLabel: Partial<Record<SkippedFile["reason"], string>> = {
  no_patch: "no text patch",
  empty: "empty path",
  too_long: "path too long",
  truncated: "beyond GitHub compare page",
};

export type CoverageInput = {
  files: number;
  skippedFiles: number;
  skippedHunks: number;
  requests: number;
  ignoredFiles?: number;
  skipped?: SkippedFile[];
  /** High-risk paths (auth/schema/API/reporter) skipped by budget or gaps. */
  highRiskSkipped?: number;
};

export function reviewedFileCount(coverage: CoverageInput) {
  const ignored = coverage.ignoredFiles ?? 0;
  return Math.max(0, coverage.files - ignored - coverage.skippedFiles);
}

export function skippedPathCount(coverage: CoverageInput) {
  return (coverage.ignoredFiles ?? 0) + coverage.skippedFiles;
}

export function metricsTable(coverage: CoverageInput, findingCount: number) {
  const reviewed = reviewedFileCount(coverage);
  const skipped = skippedPathCount(coverage);
  return [
    "| Reviewed | Skipped | Findings |",
    "| ---: | ---: | ---: |",
    `| ${reviewed} | ${skipped} | ${findingCount} |`,
  ].join("\n");
}

/** Collapsible path list for skipped/ignored files — CodeRabbit-style, no nagging. */
export function coverageSection(coverage: CoverageInput) {
  const listed = coverage.skipped ?? [];
  const totalSkipped = skippedPathCount(coverage);
  const parts: string[] = [];

  if (totalSkipped > 0) {
    const lines: string[] = [];
    for (const s of listed) {
      const reason =
        s.reason === "ignored"
          ? ""
          : gapReasonLabel[s.reason]
            ? ` — ${gapReasonLabel[s.reason]}`
            : "";
      lines.push(`- ${codeSpan(s.path)}${reason}`);
    }
    const accounted = listed.reduce((n, s) => n + (s.count ?? 1), 0);
    const unlisted = totalSkipped - accounted;
    if (unlisted > 0) {
      lines.push(`- _+${unlisted} more not listed_`);
    }
    parts.push(
      [
        "<details>",
        `<summary>Skipped files (${totalSkipped})</summary>`,
        "",
        ...lines,
        "",
        "</details>",
      ].join("\n"),
    );
  }

  if (coverage.skippedHunks) {
    parts.push(
      `> [!NOTE]\n> **${coverage.skippedHunks}** large section${coverage.skippedHunks === 1 ? "" : "s"} skipped (oversized or over the review budget)`,
    );
  }

  if (coverage.highRiskSkipped) {
    parts.push(
      `> [!WARNING]\n> **${coverage.highRiskSkipped}** high-risk path${coverage.highRiskSkipped === 1 ? "" : "s"} (auth, schema, public API, or reporter) were not fully reviewed — prefer a smaller PR or raise \`maxRequests\` / \`maxInputBytes\`.`,
    );
  }

  return parts.join("\n\n");
}

/** @deprecated Prefer coverageSection — kept for existing tests. */
export function coverageLine(coverage: {
  files: number;
  skippedFiles: number;
  skippedHunks: number;
  requests: number;
  ignoredFiles?: number;
}) {
  const ignored = coverage.ignoredFiles ?? 0;
  const bits = [
    `📁 **${coverage.files}** file${coverage.files === 1 ? "" : "s"}`,
    `🧪 **${coverage.requests}** batch${coverage.requests === 1 ? "" : "es"}`,
  ];
  if (ignored) {
    bits.push(`⏭️ **${ignored}** ignored file${ignored === 1 ? "" : "s"}`);
  }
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

/** Render categorized changelog bullets for the review body. */
export function formatChangelog(value: Summary): string {
  const sections: string[] = [];
  for (const category of changeCategories) {
    const items = value.changes.filter((item) => item.category === category);
    if (!items.length) continue;
    sections.push(
      [
        `**${CATEGORY_LABELS[category]}**`,
        ...items.map((item) => `- ${plain(item.text)}`),
      ].join("\n"),
    );
  }
  sections.push(`**Tests**\n- ${plain(value.tests)}`);
  sections.push(`**Residual risk**\n- ${plain(value.residualRisk)}`);
  return sections.join("\n\n");
}

export function formatReviewBody(options: {
  summary: Summary;
  findings: Finding[];
  unplaced: Finding[];
  coverage: CoverageInput;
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
    brandHeader(),
    reviewHeadline(status, count),
    formatVerdictAlert(confidence, count),
    metricsTable(options.coverage, count),
    "### What changed",
    formatChangelog(options.summary),
    coverageSection(options.coverage),
  ];
  if (options.unplaced.length) {
    parts.push("### Couldn’t pin these to a line");
    for (const f of options.unplaced) {
      parts.push(unplacedFindingBlock(f));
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
 * GitHub review bodies are capped. Keep the structured data marker intact so
 * the next push can reload prior findings; trim only the display prefix.
 * If the marker itself cannot fit, omit it so the publisher can spill it.
 */
export function fitReviewBody(
  body: string,
  dataMarker: string,
  limit = REVIEW_BODY_LIMIT,
): { body: string; spilled: boolean } {
  if (body.length <= limit) return { body, spilled: false }; // pragma: allowlist secret
  const display = body.endsWith(dataMarker)
    ? body.slice(0, body.length - dataMarker.length).trimEnd()
    : body;
  if (dataMarker && dataMarker.length + 2 <= limit) {
    const room = Math.max(0, limit - dataMarker.length - 2);
    return {
      body: `${display.slice(0, room)}\n\n${dataMarker}`,
      spilled: false, // pragma: allowlist secret
    };
  }
  return { body: display.slice(0, limit), spilled: true };
}

/**
 * Animated QA progress bar (light) for sticky progress comments.
 * GitHub issue/PR markdown cannot run page CSS, so we embed animated SVGs
 * and switch light/dark via `<picture>` + prefers-color-scheme.
 */
export const PROGRESS_INDICATOR_LIGHT_URL =
  "https://raw.githubusercontent.com/qastudio-dev/review/main/docs/assets/qa-progress-bar-light.svg";

/** Animated QA progress bar for dark GitHub UI. */
export const PROGRESS_INDICATOR_DARK_URL =
  "https://raw.githubusercontent.com/qastudio-dev/review/main/docs/assets/qa-progress-bar-dark.svg";

/** @deprecated Use PROGRESS_INDICATOR_LIGHT_URL / PROGRESS_INDICATOR_DARK_URL. */
export const PROGRESS_INDICATOR_URL = PROGRESS_INDICATOR_LIGHT_URL;

/** Full “QA STUDIO” wordmark — charcoal facets for light GitHub (default). */
export const QA_STUDIO_WORDMARK_URL =
  "https://raw.githubusercontent.com/qastudio-dev/review/main/docs/assets/qa-studio-wordmark.png";

/** Full wordmark — silver facets for dark GitHub. */
export const QA_STUDIO_WORDMARK_ON_DARK_URL =
  "https://raw.githubusercontent.com/qastudio-dev/review/main/docs/assets/qa-studio-wordmark-on-dark.png";

// Public marketing site (split so secret scanners do not treat the URL as an env value).
export const QA_STUDIO_SITE_URL = ["https://", "qastudio", ".dev"].join("");

/**
 * Linked QA Studio wordmark for progress + final review bodies.
 * Uses GitHub’s theme-aware `<picture>` so charcoal shows on light UI and
 * silver on dark UI.
 */
export function brandHeader() {
  return [
    `<a href="${QA_STUDIO_SITE_URL}">`,
    "<picture>",
    `<source media="(prefers-color-scheme: dark)" srcset="${QA_STUDIO_WORDMARK_ON_DARK_URL}">`,
    `<img alt="QA Studio" src="${QA_STUDIO_WORDMARK_URL}" width="220" height="37">`,
    "</picture>",
    "</a>",
  ].join("");
}

export function loadingIndicator(_elapsedMs = 0) {
  return [
    "<picture>",
    `<source media="(prefers-color-scheme: dark)" srcset="${PROGRESS_INDICATOR_DARK_URL}">`,
    `<img alt="Working" src="${PROGRESS_INDICATOR_LIGHT_URL}" width="244" height="12">`,
    "</picture>",
  ].join("");
}

/** @deprecated Kept for callers that still import formatMergeConfidence. */
export function formatMergeConfidence(confidence: MergeConfidence) {
  return formatVerdictAlert(confidence, confidence.issues);
}
