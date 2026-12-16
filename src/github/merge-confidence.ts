import { priorities, type Finding } from "../core/contract.js";

export const mergeRisks = ["low", "medium", "high"] as const;
export type MergeRisk = (typeof mergeRisks)[number];
export const mergeReadiness = [
  "clear",
  "resolve_before_merge",
  "incomplete",
] as const;
export type MergeReadiness = (typeof mergeReadiness)[number];

export interface MergeConfidence {
  risk: MergeRisk;
  readiness: MergeReadiness;
  blockers: number;
  issues: number;
  incomplete: boolean;
}

const rank = (severity: Finding["severity"]) => priorities.indexOf(severity);

/** Derive merge confidence from published findings and review coverage. */
export function assessMergeConfidence(options: {
  findings: Finding[];
  unplaced: Finding[];
  coverage: {
    requests: number;
    skippedFiles: number;
    skippedHunks: number;
  };
}): MergeConfidence {
  const all = [...options.findings, ...options.unplaced];
  const incomplete =
    options.coverage.requests === 0 ||
    options.coverage.skippedFiles > 0 ||
    options.coverage.skippedHunks > 0;
  const blockers = all.filter((f) => f.severity === "high").length;

  let risk: MergeRisk = "low";
  for (const f of all) {
    if (rank(f.severity) > rank(risk)) risk = f.severity;
  }
  // Incomplete coverage is never a clean low-risk clear.
  if (incomplete && risk === "low") risk = "medium";

  const readiness: MergeReadiness = incomplete
    ? "incomplete"
    : all.length > 0
      ? "resolve_before_merge"
      : "clear";

  return {
    risk,
    readiness,
    blockers,
    issues: all.length,
    incomplete,
  };
}

const riskLabel: Record<MergeRisk, string> = {
  low: "🟢 Low risk",
  medium: "🟠 Medium risk",
  high: "🔴 High risk",
};

const readinessLine: Record<MergeReadiness, string> = {
  clear: "No findings on the reviewed diff — looking merge-ready.",
  resolve_before_merge: "Resolve the reported findings before merging.",
  incomplete:
    "Some files/hunks were skipped — incomplete coverage is not a code finding by itself.",
};

export function formatMergeConfidence(confidence: MergeConfidence) {
  const details: string[] = [];
  if (confidence.blockers) {
    details.push(
      `${confidence.blockers} high-severity finding${confidence.blockers === 1 ? "" : "s"} to resolve before merge`,
    );
  } else if (confidence.issues) {
    details.push(
      `${confidence.issues} finding${confidence.issues === 1 ? "" : "s"} reported`,
    );
  } else if (!confidence.incomplete) {
    details.push("no findings reported");
  }
  if (confidence.incomplete) {
    details.push("skipped paths/hunks listed under Coverage");
  }

  return [
    "### How to read this",
    `${riskLabel[confidence.risk]} · ${readinessLine[confidence.readiness]}`,
    details.length ? `_${details.join(" · ")}_` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}
