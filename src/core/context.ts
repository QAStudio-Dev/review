/** Caps for PR / issue context injected into the review prompt. */
export const MAX_CONTEXT_BYTES = 6000;
export const MAX_ISSUE_REFS = 3;
export const MAX_ISSUE_BODY_CHARS = 800;

export interface PullContextInput {
  title?: string | null;
  body?: string | null;
}

export interface IssueContextInput {
  number: number;
  title: string;
  body?: string | null;
  state?: string;
}

/** Parse same-repo `#123` issue references from PR title/body (order preserved). */
export function issueNumbersFromText(...parts: (string | null | undefined)[]) {
  const seen = new Set<number>();
  const numbers: number[] = [];
  for (const part of parts) {
    if (!part) continue;
    for (const match of part.matchAll(/(?:^|[^A-Za-z0-9_/])#(\d+)\b/g)) {
      const n = Number(match[1]);
      if (!Number.isSafeInteger(n) || n < 1 || seen.has(n)) continue;
      seen.add(n);
      numbers.push(n);
      if (numbers.length >= MAX_ISSUE_REFS) return numbers;
    }
  }
  return numbers;
}

function scrub(text: string) {
  return text.replace(/\r\n/g, "\n").replace(/\s+/g, " ").trim();
}

function clip(text: string, max: number) {
  if (text.length <= max) return text;
  return `${text.slice(0, Math.max(0, max - 1))}…`;
}

/**
 * Build labeled PR context for the prompt. Treat as untrusted data (user-authored).
 * Returns empty string when there is nothing useful to add.
 */
export function formatPullContext(
  pull: PullContextInput,
  issues: IssueContextInput[] = [],
): string {
  const lines: string[] = [];
  const title = scrub(pull.title ?? "");
  const body = scrub(pull.body ?? "");
  if (title) lines.push(`PR title: ${clip(title, 300)}`);
  if (body) lines.push(`PR description: ${clip(body, 2000)}`);
  for (const issue of issues.slice(0, MAX_ISSUE_REFS)) {
    const issueTitle = scrub(issue.title);
    const issueBody = scrub(issue.body ?? "");
    const state = issue.state ? ` (${issue.state})` : "";
    lines.push(
      `Linked issue #${issue.number}${state}: ${clip(issueTitle, 200)}`,
    );
    if (issueBody) {
      lines.push(
        `Issue #${issue.number} body: ${clip(issueBody, MAX_ISSUE_BODY_CHARS)}`,
      );
    }
  }
  if (!lines.length) return "";
  let text = lines.join("\n");
  while (
    Buffer.byteLength(text) > MAX_CONTEXT_BYTES &&
    lines.length > 1
  ) {
    lines.pop();
    text = lines.join("\n");
  }
  if (Buffer.byteLength(text) > MAX_CONTEXT_BYTES) {
    const buf = Buffer.from(text);
    text = `${buf.subarray(0, MAX_CONTEXT_BYTES - 3).toString()}...`;
  }
  return text;
}
