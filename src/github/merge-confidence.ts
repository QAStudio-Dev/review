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

/** True coverage gaps only — intentional ignores do not mark incomplete. */
export function isIncompleteCoverage(coverage: {
  requests: number;
  skippedFiles: number;
  skippedHunks: number;
}) {
  return (
    coverage.requests === 0 ||
    coverage.skippedFiles > 0 ||
    coverage.skippedHunks > 0
  );
}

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
  const incomplete = isIncompleteCoverage(options.coverage);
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
  clear: "looks merge-ready",
  resolve_before_merge: "resolve findings before merging",
  incomplete: "coverage incomplete",
};

/** GitHub alert tag for colored verdict callouts. */
export function verdictAlertKind(confidence: MergeConfidence) {
  if (confidence.risk === "high") return "CAUTION" as const;
  if (confidence.incomplete) return "IMPORTANT" as const;
  if (
    confidence.readiness === "resolve_before_merge" ||
    confidence.risk === "medium"
  )
    return "WARNING" as const;
  return "TIP" as const;
}

export function formatVerdictAlert(
  confidence: MergeConfidence,
  findingCount: number,
) {
  const kind = verdictAlertKind(confidence);
  const findings =
    findingCount === 0
      ? "**0 findings**"
      : `**${findingCount} finding${findingCount === 1 ? "" : "s"}**`;
  return [
    `> [!${kind}]`,
    `> ${riskLabel[confidence.risk]} · ${readinessLine[confidence.readiness]} · ${findings}`,
  ].join("\n");
}
