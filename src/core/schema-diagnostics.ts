import type { z } from "zod";

const REVIEW_KEYS = new Set(["summary", "findings", "resolved"]);
const FINDING_KEYS = new Set([
  "path",
  "line",
  "side",
  "severity",
  "issue",
  "impact",
  "fix",
]);

/** Structural type label only — never include string contents. */
export function valueKind(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return `array(len=${value.length})`;
  const t = typeof value;
  if (t === "string") return `string(len=${(value as string).length})`;
  if (t === "number") {
    if (!Number.isFinite(value)) return "number(nonfinite)";
    return Number.isInteger(value) ? "number(int)" : "number(float)";
  }
  if (t === "boolean") return "boolean";
  if (t === "object") {
    const keys = Object.keys(value as object).sort();
    return `object(keys=${keys.length ? keys.join(",") : "∅"})`;
  }
  return t;
}

/** Shape summary safe for CI logs (no model text, paths, or finding bodies). */
export function describeResponseShape(raw: unknown): string {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw))
    return `top=${valueKind(raw)}`;
  const obj = raw as Record<string, unknown>;
  const parts = [`top=${valueKind(raw)}`];
  for (const key of ["summary", "findings", "resolved"]) {
    if (!(key in obj)) {
      parts.push(`${key}=missing`);
      continue;
    }
    const v = obj[key];
    if (key === "findings" && Array.isArray(v)) {
      const sample = v.slice(0, 3).map((item, i) => {
        if (item === null || typeof item !== "object" || Array.isArray(item))
          return `[${i}]=${valueKind(item)}`;
        const f = item as Record<string, unknown>;
        const fields = ["line", "side", "severity"]
          .map((k) => `${k}=${k in f ? valueKind(f[k]) : "missing"}`)
          .join(" ");
        const extra = Object.keys(f).filter((k) => !FINDING_KEYS.has(k));
        return `[${i}]={${fields}${extra.length ? ` extra=${extra.join(",")}` : ""}}`;
      });
      parts.push(
        `findings=array(len=${v.length}${sample.length ? `; ${sample.join("; ")}` : ""})`,
      );
      continue;
    }
    parts.push(`${key}=${valueKind(v)}`);
  }
  const extra = Object.keys(obj).filter((k) => !REVIEW_KEYS.has(k));
  if (extra.length) parts.push(`extraKeys=${extra.sort().join(",")}`);
  return parts.join("; ");
}

/** Zod issue lines without embedding rejected string values. */
export function formatZodIssues(
  error: z.ZodError,
  limit = 8,
): { lines: string[]; truncated: number } {
  const lines: string[] = [];
  for (const issue of error.issues.slice(0, limit)) {
    const path = issue.path.length ? issue.path.join(".") : "(root)";
    // Prefer Zod's message: for type/enum/key errors it names expected kinds,
    // not the rejected model text.
    lines.push(`${path}: ${issue.code} — ${issue.message}`);
  }
  return {
    lines,
    truncated: Math.max(0, error.issues.length - lines.length),
  };
}

export function formatSchemaFailure(
  label: string,
  raw: unknown,
  error: z.ZodError,
): { message: string; detail: string } {
  const { lines, truncated } = formatZodIssues(error);
  const shape = describeResponseShape(raw);
  const issueSummary = lines.join("; ");
  const more = truncated ? ` (+${truncated} more)` : "";
  const message = `${label} (${issueSummary}${more}; shape: ${shape})`;
  const detail = [
    label,
    `Shape: ${shape}`,
    "Issues:",
    ...lines.map((line) => `  - ${line}`),
    ...(truncated ? [`  - …and ${truncated} more`] : []),
  ].join("\n");
  return { message, detail };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    return null;
  return value as Record<string, unknown>;
}

const SCHEMA_META_KEYS = new Set([
  "$schema",
  "type",
  "properties",
  "required",
  "additionalProperties",
  "items",
  "definitions",
  "$defs",
]);

/**
 * True when the model echoed a JSON Schema document instead of a filled
 * review/curator instance (common failure with schema-in-prompt adapters).
 */
export function looksLikeJsonSchemaEcho(raw: unknown): boolean {
  const obj = asRecord(raw);
  if (!obj) return false; // pragma: allowlist secret
  const keys = Object.keys(obj);
  if (!keys.length) return false; // pragma: allowlist secret
  const meta = keys.filter((k) => SCHEMA_META_KEYS.has(k));
  if (meta.length < 2) return false; // pragma: allowlist secret
  const hasInstance =
    typeof obj.summary === "string" ||
    (obj.summary !== null &&
      typeof obj.summary === "object" &&
      !Array.isArray(obj.summary)) ||
    Array.isArray(obj.findings) ||
    Array.isArray(obj.changes);
  return !hasInstance;
}

function coerceLine(value: unknown): unknown {
  if (typeof value === "number" && Number.isInteger(value)) return value;
  if (typeof value === "string" && /^\d+$/.test(value.trim()))
    return Number(value.trim());
  return value;
}

function coerceSide(value: unknown): unknown {
  if (typeof value !== "string") return value;
  const upper = value.trim().toUpperCase();
  return upper === "LEFT" || upper === "RIGHT" ? upper : value;
}

function coerceSeverity(value: unknown): unknown {
  if (typeof value !== "string") return value;
  const lower = value.trim().toLowerCase();
  return lower === "low" || lower === "medium" || lower === "high"
    ? lower
    : value;
}

function clipString(value: unknown, max: number): unknown {
  return typeof value === "string" && value.length > max
    ? value.slice(0, max)
    : value;
}

export type NormalizeRepair = {
  strippedKeys: string[];
  coercedFields: string[];
};

/**
 * Best-effort repair of common model drift before re-validating.
 * Returns a new object plus what changed (for logs); does not mutate input.
 */
export function normalizeReviewResponse(raw: unknown): {
  value: unknown;
  repairs: NormalizeRepair;
} {
  const repairs: NormalizeRepair = { strippedKeys: [], coercedFields: [] };
  const obj = asRecord(raw);
  if (!obj) return { value: raw, repairs };

  const next: Record<string, unknown> = {};
  for (const key of REVIEW_KEYS) {
    if (key in obj) next[key] = obj[key];
  }
  for (const key of Object.keys(obj)) {
    if (!REVIEW_KEYS.has(key)) repairs.strippedKeys.push(key);
  }

  // Do not coerce findings: null → [] — that would turn a broken agent reply
  // into a clean empty review. Keep null/non-array and let safeParse fail.
  if ("findings" in next && Array.isArray(next.findings)) {
    next.findings = next.findings.map((item, index) => {
      const finding = asRecord(item);
      if (!finding) return item;
      const cleaned: Record<string, unknown> = {};
      for (const key of FINDING_KEYS) {
        if (key in finding) cleaned[key] = finding[key];
      }
      const extras = Object.keys(finding).filter((k) => !FINDING_KEYS.has(k));
      if (extras.length)
        repairs.strippedKeys.push(
          ...extras.map((k) => `findings[${index}].${k}`),
        );

      const beforeLine = cleaned.line;
      cleaned.line = coerceLine(cleaned.line);
      if (cleaned.line !== beforeLine)
        repairs.coercedFields.push(`findings[${index}].line`);

      const beforeSide = cleaned.side;
      cleaned.side = coerceSide(cleaned.side);
      if (cleaned.side !== beforeSide)
        repairs.coercedFields.push(`findings[${index}].side`);

      const beforeSeverity = cleaned.severity;
      cleaned.severity = coerceSeverity(cleaned.severity);
      if (cleaned.severity !== beforeSeverity)
        repairs.coercedFields.push(`findings[${index}].severity`);

      cleaned.path = clipString(cleaned.path, 1024);
      cleaned.issue = clipString(cleaned.issue, 300);
      cleaned.impact = clipString(cleaned.impact, 500);
      cleaned.fix = clipString(cleaned.fix, 500);
      return cleaned;
    });
  }

  if ("resolved" in next && next.resolved == null) {
    next.resolved = [];
    repairs.coercedFields.push("resolved:null→[]");
  } else if (Array.isArray(next.resolved)) {
    next.resolved = next.resolved.map((item, index) => {
      const coerced = coerceLine(item);
      if (coerced !== item) repairs.coercedFields.push(`resolved[${index}]`);
      return coerced;
    });
  }

  if ("summary" in next) {
    const summaryObj = asRecord(next.summary);
    if (summaryObj) {
      const cleaned: Record<string, unknown> = {};
      if ("changes" in summaryObj) {
        if (Array.isArray(summaryObj.changes)) {
          cleaned.changes = summaryObj.changes.map((item) => {
            const change = asRecord(item);
            if (!change) return item;
            return {
              ...change,
              text: clipString(change.text, 200),
            };
          });
        } else {
          cleaned.changes = summaryObj.changes;
        }
      }
      if ("tests" in summaryObj)
        cleaned.tests = clipString(summaryObj.tests, 200);
      if ("residualRisk" in summaryObj)
        cleaned.residualRisk = clipString(summaryObj.residualRisk, 300);
      const extras = Object.keys(summaryObj).filter(
        (k) => !["changes", "tests", "residualRisk"].includes(k),
      );
      if (extras.length)
        repairs.strippedKeys.push(...extras.map((k) => `summary.${k}`));
      next.summary = cleaned;
    } else if (typeof next.summary === "string") {
      // Leave legacy strings alone; safeParse will fail and surface the shape.
      next.summary = clipString(next.summary, 600);
    }
  }

  return { value: next, repairs };
}

export function describeRepairs(repairs: NormalizeRepair): string {
  const bits: string[] = [];
  if (repairs.strippedKeys.length)
    bits.push(`stripped=${repairs.strippedKeys.slice(0, 12).join(",")}`);
  if (repairs.coercedFields.length)
    bits.push(`coerced=${repairs.coercedFields.slice(0, 12).join(",")}`);
  return bits.join("; ") || "none";
}
