import { readConfig, type Finding, type Summary } from "../core/contract.js";
import {
  formatPullContext,
  issueNumbersFromText,
  type IssueContextInput,
} from "../core/context.js";
import {
  LEARNINGS_DIR,
  MAX_LEARNING_FILES,
  parseLearningFiles,
  type Learning,
} from "../core/learnings.js";
import {
  assembleJobReportParts,
  assembleReviewDataParts,
  COMMENT_PART_CHARS,
  extractReviewData,
  isJobReportPart,
  isReviewDataPart,
  jobReportPartMarker,
  newUploadId,
  openJobReport,
  parseReviewDataPayload,
  parseReviewDataSpill,
  priorFindingsFromData,
  reviewDataPartMarker,
  sealJobReport,
  type JobReportLocator,
  type ReviewData,
} from "../core/memory.js";
import { fromDiff, prepare, type Plan } from "../core/review.js";
import { describeNetworkFailure } from "../adapters.js";
import {
  formatProgressBody,
  isProgressCommentBody,
  progressMarker,
  type ProgressState,
} from "./progress.js";

type Ref = { sha: string; repo: { full_name: string } | null };
interface Pull {
  state: string;
  draft: boolean;
  merged?: boolean;
  title?: string;
  body?: string | null;
  head: Ref;
  base: Ref;
  changed_files: number;
  user: { login: string };
}
interface Event {
  repository: { full_name: string; default_branch: string };
  pull_request?: Pull;
  number?: number;
  inputs?: { pr_number?: string; head_sha?: string };
}
export interface Target {
  repository: string;
  number: number;
  head: string;
  manual: boolean;
}

export function target(
  eventName: string,
  event: Event,
  ref: string,
): Target | null {
  const repository = event.repository.full_name;
  const manual = eventName === "workflow_dispatch";
  if (manual) {
    if (ref !== `refs/heads/${event.repository.default_branch}`)
      throw Error("Dispatch from the default branch.");
  } else {
    const pr = event.pull_request;
    if (
      eventName !== "pull_request" ||
      !pr ||
      pr.draft ||
      pr.user.login === "dependabot[bot]" ||
      pr.head.repo?.full_name !== repository
    )
      return null;
  }
  const number = Number(manual ? event.inputs?.pr_number : event.number);
  const head =
    (manual ? event.inputs?.head_sha : event.pull_request?.head.sha) ?? "";
  if (
    !Number.isSafeInteger(number) ||
    number < 1 ||
    !/^[a-f0-9]{40}$/.test(head)
  ) {
    throw Error("Expected PR number and full lowercase head SHA.");
  }
  return { repository, number, head, manual };
}

/** Eligibility for post-merge learnings curation. */
export function learnTarget(
  eventName: string,
  event: Event & {
    action?: string;
    pull_request?: Pull & { merged?: boolean };
  },
): Target | null {
  const repository = event.repository.full_name;
  const pr = event.pull_request;
  if (
    eventName !== "pull_request" ||
    event.action !== "closed" ||
    !pr ||
    !pr.merged ||
    pr.draft ||
    pr.user.login === "dependabot[bot]" ||
    pr.head.repo?.full_name !== repository
  )
    return null;
  const number = Number(event.number);
  const head = pr.head.sha ?? "";
  if (
    !Number.isSafeInteger(number) ||
    number < 1 ||
    !/^[a-f0-9]{40}$/.test(head)
  )
    return null;
  return { repository, number, head, manual: false }; // pragma: allowlist secret
}

interface Change {
  filename: string;
  patch?: string;
  changes: number;
}
interface Previous {
  user: { login: string };
  commit_id: string;
  body: string | null;
}
interface ContentFile {
  type?: string;
  name?: string;
  path?: string;
  content?: string;
  encoding?: string;
  sha?: string;
  size?: number;
}
interface IssueComment {
  id: number;
  user: { login: string } | null;
  body: string;
}
const marker = (sha: string) => `<!-- qa-studio-review:${sha} -->`;
export const reviewDataMarker = (payload: string) =>
  `<!-- qa-studio-review-data:${payload} -->`;

const TRANSIENT_STATUS = new Set([429, 502, 503, 504]);

function errorChainText(error: unknown) {
  const parts: string[] = [];
  let current: unknown = error;
  for (let depth = 0; current != null && depth < 4; depth++) {
    if (current instanceof Error) {
      parts.push(current.message);
      const code = (current as NodeJS.ErrnoException).code;
      if (code) parts.push(code);
      current = current.cause;
      continue;
    }
    parts.push(String(current));
    break;
  }
  return parts.join(" ");
}

/** Safe to replay after an ambiguous response (no side effects). */
export function isIdempotentGitHubMethod(method: string) {
  return method === "GET" || method === "HEAD";
}

/**
 * Failures that likely never reached GitHub — safe to retry for any method.
 * Socket resets after send are ambiguous and are not included.
 */
export function isPreConnectGitHubTransportError(error: unknown) {
  return /ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ENETUNREACH/i.test(
    errorChainText(error),
  );
}

/** Transport failures worth retrying on idempotent requests (idle keep-alive drops). */
export function isTransientGitHubTransportError(error: unknown) {
  return /UND_ERR_SOCKET|ECONNRESET|EPIPE|ETIMEDOUT|other side closed|socket hang up|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ENETUNREACH/i.test(
    errorChainText(error),
  );
}

export function isTransientGitHubStatus(status: number) {
  return TRANSIENT_STATUS.has(status);
}

function retryDelayMs(attempt: number) {
  const base = 200 * 4 ** (attempt - 1);
  return base + Math.floor(Math.random() * 100);
}

/** Honor Retry-After when present; cap so Actions jobs do not hang. */
function statusRetryDelayMs(res: Response, attempt: number) {
  if (res.status === 429) {
    const header = res.headers.get("retry-after");
    if (header) {
      const seconds = Number(header);
      if (Number.isFinite(seconds) && seconds >= 0)
        return Math.min(seconds * 1000, 60_000);
      const when = Date.parse(header);
      if (!Number.isNaN(when))
        return Math.min(Math.max(when - Date.now(), 0), 60_000);
    }
  }
  return retryDelayMs(attempt);
}

function sleep(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? Error("The operation was aborted."));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    function onAbort() {
      clearTimeout(timer);
      reject(signal?.reason ?? Error("The operation was aborted."));
    }
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function shouldRetryTransport(method: string, error: unknown) {
  if (isIdempotentGitHubMethod(method))
    return isTransientGitHubTransportError(error);
  return isPreConnectGitHubTransportError(error);
}

export class GitHub {
  readonly path: string;
  readonly marker: string;
  private progressId: number | undefined;
  /** True after this process successfully wrote a progress body for target.head. */
  private progressOwned = 0;
  /** Once another head takes over, stop adopting/patching sticky progress. */
  private progressYielded = 0;
  constructor(
    readonly target: Target,
    private token: string,
    private api = "https://api.github.com",
  ) {
    if (!token) throw Error("Missing GitHub token.");
    this.path = `/pulls/${target.number}`;
    this.marker = marker(target.head);
  }

  private async request<T>(
    path: string,
    options: {
      method?: string;
      data?: object | null;
      optional?: boolean;
      raw?: boolean;
      signal?: AbortSignal;
    } = {},
  ): Promise<T> {
    const method =
      options.method ?? (options.data !== undefined ? "POST" : "GET");
    const url = path.startsWith("http")
      ? path
      : `${this.api}/repos/${this.target.repository}${path}`;
    const maxAttempts = 3;
    let lastError: unknown;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      let res: Response;
      try {
        res = await fetch(url, {
          method,
          headers: {
            Authorization: `Bearer ${this.token}`,
            Accept: "application/vnd.github+json",
            "Content-Type": "application/json",
            "X-GitHub-Api-Version": "2022-11-28",
          },
          body:
            options.data === undefined || options.data === null
              ? undefined
              : JSON.stringify(options.data),
          redirect: "error",
          signal: options.signal
            ? AbortSignal.any([AbortSignal.timeout(30000), options.signal])
            : AbortSignal.timeout(30000),
        });
      } catch (error) {
        lastError = error;
        if (options.signal?.aborted) throw error;
        if (attempt < maxAttempts && shouldRetryTransport(method, error)) {
          await sleep(retryDelayMs(attempt), options.signal);
          continue;
        }
        throw Error(
          describeNetworkFailure(
            error,
            `GitHub ${method} ${path} network error`,
          ),
        );
      }
      if (options.optional && (res.status === 404 || res.status === 410))
        return null as T;
      // 429 means GitHub refused the call — safe to replay for any method.
      // 502/503/504 are ambiguous after a write may have landed — GET/HEAD only.
      if (
        attempt < maxAttempts &&
        (res.status === 429 ||
          (isIdempotentGitHubMethod(method) &&
            isTransientGitHubStatus(res.status)))
      ) {
        await sleep(statusRetryDelayMs(res, attempt), options.signal);
        continue;
      }
      if (!res.ok)
        throw Error(
          `GitHub returned HTTP ${res.status}. Check permissions, revision and rate limits.`,
        );
      if (res.status === 204 || options.raw) return undefined as T;
      const text = await res.text();
      if (!text) return undefined as T;
      return JSON.parse(text) as T;
    }
    throw Error(
      describeNetworkFailure(
        lastError ?? Error("exhausted retries"),
        `GitHub ${method} ${path} network error`,
      ),
    );
  }

  async fresh(base?: string) {
    const pr = await this.request<Pull>(this.path);
    if (
      pr.state !== "open" ||
      pr.draft ||
      pr.head.sha !== this.target.head ||
      (!this.target.manual &&
        pr.head.repo?.full_name !== this.target.repository) ||
      (base && pr.base.sha !== base)
    )
      throw Error(
        "PR is closed, draft or changed. Review the latest revision separately.",
      );
    return pr;
  }

  async reviewed() {
    for (let page = 1; ; page++) {
      const reviews = await this.request<Previous[]>(
        `${this.path}/reviews?per_page=100&page=${page}`,
      );
      if (
        reviews.some(
          (r) =>
            r.user?.login === "github-actions[bot]" &&
            r.commit_id === this.target.head &&
            r.body?.includes(this.marker),
        )
      )
        return true;
      if (reviews.length < 100) return false; // pragma: allowlist secret
    }
  }

  async loadLearnings(ref: string): Promise<Learning[]> {
    const listing = await this.request<ContentFile[] | ContentFile | null>(
      `/contents/${LEARNINGS_DIR}?ref=${ref}`,
      { optional: true },
    );
    if (!listing || !Array.isArray(listing)) return [];
    const files = listing
      .filter(
        (f) =>
          f.type === "file" &&
          typeof f.name === "string" &&
          f.name.endsWith(".md"),
      )
      .slice(0, MAX_LEARNING_FILES);
    const entries: { name: string; text: string }[] = [];
    for (const file of files) {
      const detail = await this.request<ContentFile | null>(
        `/contents/${LEARNINGS_DIR}/${file.name}?ref=${ref}`,
        { optional: true },
      );
      if (!detail?.content || detail.encoding !== "base64") continue;
      entries.push({
        name: file.name!,
        text: Buffer.from(detail.content, "base64").toString(),
      });
    }
    return parseLearningFiles(entries);
  }

  /** Latest prior QA Studio review on this PR (not the current head). */
  async priorReview(): Promise<{
    sha: string;
    findings: Finding[];
    summary?: Summary;
    incomplete: boolean;
  } | null> {
    let latest: Previous | null = null;
    for (let page = 1; ; page++) {
      const reviews = await this.request<Previous[]>(
        `${this.path}/reviews?per_page=100&page=${page}`,
      );
      for (const review of reviews) {
        if (
          review.user?.login === "github-actions[bot]" &&
          /^[a-f0-9]{40}$/.test(review.commit_id) &&
          review.commit_id !== this.target.head &&
          review.body?.includes(`<!-- qa-studio-review:${review.commit_id} -->`)
        ) {
          latest = review;
        }
      }
      if (reviews.length < 100) break;
    }
    if (!latest) return null;
    const data = await this.loadReviewData(latest.body, latest.commit_id);
    return {
      sha: latest.commit_id,
      findings: priorFindingsFromData(data),
      summary: data?.summary,
      // A prior review whose structured marker was truncated cannot prove it
      // covered the whole diff. Re-read the full comparison on the next push.
      incomplete: data ? data.incomplete : true,
    };
  }

  private actorLogin: Promise<string> | undefined;

  /** Login that posted this token's comments. Installation tokens fall back to the Actions bot. */
  private commentAuthor() {
    this.actorLogin ??= this.resolveCommentAuthor();
    return this.actorLogin;
  }

  private async resolveCommentAuthor() {
    try {
      const user = await this.request<{ login?: string }>(`${this.api}/user`);
      if (user?.login) return user.login;
      throw Error("GitHub user lookup returned no login.");
    } catch (error) {
      // Installation tokens cannot call GET /user and receive HTTP 403.
      if (
        error instanceof Error &&
        error.message.startsWith("GitHub returned HTTP 403.")
      )
        return "github-actions[bot]";
      throw error;
    }
  }

  private async listIssueComments() {
    const comments: IssueComment[] = [];
    for (let page = 1; ; page++) {
      const batch = await this.request<IssueComment[]>(
        `/issues/${this.target.number}/comments?per_page=100&page=${page}`,
      );
      comments.push(...batch);
      if (batch.length < 100) break;
    }
    return comments;
  }

  async listIssueCommentBodies() {
    const author = await this.commentAuthor();
    const bodies: string[] = [];
    for (const comment of await this.listIssueComments()) {
      if (comment.user?.login === author && comment.body)
        bodies.push(comment.body);
    }
    return bodies;
  }

  async loadReviewData(
    body: string | null,
    sha: string,
  ): Promise<ReviewData | null> {
    const fromBody = extractReviewData(body);
    if (fromBody) return fromBody;
    const spill = parseReviewDataSpill(body);
    const payload = assembleReviewDataParts(
      sha,
      await this.listIssueCommentBodies(),
      spill && spill.sha === sha ? spill.upload : undefined,
    );
    return payload ? parseReviewDataPayload(payload) : null;
  }

  private async postCommentParts(
    payload: string,
    markerFor: (index: number, total: number, chunk: string) => string,
    note: string,
  ) {
    const total = Math.max(1, Math.ceil(payload.length / COMMENT_PART_CHARS));
    for (let i = 0; i < total; i++) {
      const chunk = payload.slice(
        i * COMMENT_PART_CHARS,
        (i + 1) * COMMENT_PART_CHARS,
      );
      await this.request(`/issues/${this.target.number}/comments`, {
        data: {
          body: [note, "", markerFor(i + 1, total, chunk)].join("\n"),
        },
      });
    }
  }

  async postReviewData(sha: string, payload: string) {
    const upload = newUploadId();
    await this.postCommentParts(
      payload,
      (index, total, chunk) =>
        reviewDataPartMarker(sha, upload, index, total, chunk),
      "QA Studio review data for the next incremental review. Do not edit.",
    );
    return upload;
  }

  async postJobReport(sha: string, payload: string) {
    const upload = newUploadId();
    const { sealed, key } = sealJobReport(payload);
    await this.postCommentParts(
      sealed,
      (index, total, chunk) =>
        jobReportPartMarker(sha, upload, index, total, chunk),
      "QA Studio job report for the publish step. Do not edit.",
    );
    return { upload, key };
  }

  async loadJobReport(locator: JobReportLocator) {
    const stored = assembleJobReportParts(
      locator.sha,
      await this.listIssueCommentBodies(),
      locator.upload ?? undefined,
    );
    if (!stored) return null;
    if (!locator.key) return stored;
    try {
      return openJobReport(stored, locator.key);
    } catch {
      throw Error("Stored review report could not be read.");
    }
  }

  async clearJobReport(locator: JobReportLocator) {
    const author = await this.commentAuthor();
    for (const comment of await this.listIssueComments()) {
      if (
        comment.user?.login !== author ||
        !isJobReportPart(comment.body, locator.sha, locator.upload)
      )
        continue;
      try {
        await this.request(`/issues/comments/${comment.id}`, {
          method: "DELETE",
          raw: true,
        });
      } catch {
        /* leftover parts are ignored after the head is reviewed */
      }
    }
  }

  /** PR title/body plus linked same-repo issue text (capped; untrusted). */
  async loadPullContext(pr: Pull): Promise<string> {
    const numbers = issueNumbersFromText([pr.title, pr.body], {
      repository: this.target.repository,
    });
    const issues: IssueContextInput[] = [];
    for (const number of numbers) {
      try {
        const issue = await this.request<{
          number: number;
          title: string;
          body: string | null;
          state: string;
          pull_request?: unknown;
        } | null>(`/issues/${number}`, { optional: true });
        if (!issue || issue.pull_request) continue;
        issues.push({
          number: issue.number,
          title: issue.title,
          body: issue.body,
          state: issue.state,
        });
      } catch {
        // Missing issues:read, deleted/forbidden issues, or transient failures
        // must not abort the review — context is best-effort.
        continue;
      }
    }
    return formatPullContext({ title: pr.title, body: pr.body }, issues);
  }

  private planFromCompare(
    files: Change[],
    config: ReturnType<typeof readConfig>,
    learnings: Learning[],
    memory: { prior: Finding[]; incremental: boolean },
    changedFiles: number,
    context = "",
  ): Plan {
    const plan = prepare(
      files.map((f) => {
        const chunks = fromDiff(f.patch ?? "")[0]?.chunks ?? [];
        const count = chunks.reduce(
          (n, c) =>
            n +
            c.changes.filter(
              (l) => l.type !== "normal" && !l.content.startsWith("\\"),
            ).length,
          0,
        );
        return { path: f.filename, chunks: count === f.changes ? chunks : [] };
      }),
      config,
      learnings,
      memory,
      context,
    );
    if (!memory.incremental) {
      const truncated = Math.max(0, changedFiles - files.length);
      if (truncated) {
        plan.coverage.skippedFiles += truncated;
        // One list entry so Coverage can explain the missing compare page.
        if (plan.coverage.skipped.length < 12) {
          plan.coverage.skipped.push({
            path: `(${truncated} more file${truncated === 1 ? "" : "s"} not returned by GitHub compare)`,
            reason: "truncated",
            count: truncated,
          });
        }
      }
      plan.coverage.files = changedFiles;
    }
    return plan;
  }

  async load(options: { enableLearnings?: boolean } = {}) {
    const pr = await this.fresh();
    if (await this.reviewed()) return null;
    const base = pr.base.sha;
    const file = await this.request<ContentFile | null>(
      `/contents/.qastudio/review.yml?ref=${base}`,
      { optional: true },
    );
    if (file && file.encoding !== "base64")
      throw Error("Cannot read review configuration.");
    const config = readConfig(
      file?.content ? Buffer.from(file.content, "base64").toString() : "",
    );
    const learnings = options.enableLearnings
      ? await this.loadLearnings(base)
      : [];
    const prior = await this.priorReview();
    const context = await this.loadPullContext(pr);
    // Unlike pulls/:id/files this comparison can't move to an unapproved head.
    const full = await this.request<{ files: Change[] }>(
      `/compare/${base}...${this.target.head}?per_page=1`,
    );
    if (!Array.isArray(full.files)) throw Error("Missing comparison data.");
    const publishPlan = this.planFromCompare(
      full.files,
      config,
      learnings,
      { prior: [], incremental: false }, // pragma: allowlist secret
      pr.changed_files,
      context,
    );

    let incremental = false; // pragma: allowlist secret
    let analyzeFiles = full.files;
    // A previous incomplete review may have skipped code that the new limits
    // can now cover. Re-read the full comparison instead of only the delta.
    if (prior && !prior.incomplete) {
      const delta = await this.request<{ files: Change[] } | null>(
        `/compare/${prior.sha}...${this.target.head}?per_page=1`,
        { optional: true },
      );
      if (Array.isArray(delta?.files)) {
        analyzeFiles = delta.files;
        incremental = true;
      }
    }

    const plan = this.planFromCompare(
      analyzeFiles,
      config,
      learnings,
      {
        prior: prior?.findings ?? [],
        incremental,
      },
      pr.changed_files,
      context,
    );

    return {
      plan,
      publishPlan,
      config,
      base,
      head: this.target.head,
      learnings,
      prior: prior?.findings ?? [],
      incremental,
      lastReviewedSha: prior?.sha ?? null,
    };
  }

  async post(base: string, body: string, comments: object[]) {
    if (await this.reviewed()) return;
    await this.fresh(base);
    await this.request(`${this.path}/reviews`, {
      data: {
        event: "COMMENT",
        commit_id: this.target.head,
        body: `${body}\n\n${this.marker}`,
        comments,
      },
    });
  }

  /**
   * All sticky progress comments on this PR (any head SHA). Cancelled runs leave
   * orphans keyed by the previous head; find by shared prefix so we can reuse or
   * delete them instead of posting duplicates.
   */
  private async findProgressComments() {
    const hits: IssueComment[] = [];
    for (let page = 1; page <= 5; page++) {
      const comments = await this.request<IssueComment[]>(
        `/issues/${this.target.number}/comments?per_page=100&page=${page}`,
      );
      for (const c of comments) {
        if (
          c.user?.login === "github-actions[bot]" &&
          isProgressCommentBody(c.body)
        )
          hits.push(c);
      }
      if (comments.length < 100) break;
    }
    return hits;
  }

  private async deleteProgressComment(id: number) {
    await this.request(`/issues/comments/${id}`, {
      method: "DELETE",
      raw: true,
    });
  }

  private progressOwnedByOtherHead(body: string, head: string) {
    if (!isProgressCommentBody(body)) return false; // pragma: allowlist secret
    return !body.includes(progressMarker(head));
  }

  async upsertProgress(state: ProgressState) {
    try {
      if (this.progressYielded) return;
      const body = formatProgressBody(state);
      if (!this.progressId) {
        const existing = await this.findProgressComments();
        const mine = existing.find((c) =>
          c.body.includes(progressMarker(state.head)),
        );
        // Prefer this head's comment; otherwise take over the oldest sticky one.
        this.progressId = mine?.id ?? existing[0]?.id;
        for (const extra of existing) {
          if (extra.id === this.progressId) continue;
          try {
            await this.deleteProgressComment(extra.id);
          } catch {
            /* best-effort orphan cleanup */
          }
        }
      } else if (this.progressOwned) {
        // Cancelled runs can keep heartbeating briefly; stop once another head
        // has taken over the sticky comment.
        try {
          const current = await this.request<IssueComment>(
            `/issues/comments/${this.progressId}`,
          );
          if (this.progressOwnedByOtherHead(current.body, state.head)) {
            this.progressId = undefined;
            this.progressOwned = 0;
            this.progressYielded = 1;
            return;
          }
        } catch {
          // Do not fall through to create — the original comment may still exist.
          this.progressId = undefined;
          this.progressOwned = 0;
          return;
        }
      }
      if (this.progressId) {
        await this.request(`/issues/comments/${this.progressId}`, {
          method: "PATCH",
          data: { body },
        });
        this.progressOwned = 1;
        return;
      }
      const created = await this.request<IssueComment>(
        `/issues/${this.target.number}/comments`,
        { data: { body } },
      );
      this.progressId = created.id;
      this.progressOwned = 1;
    } catch {
      /* progress must never fail the review */
    }
  }

  async clearProgress() {
    const ids = new Set<number>();
    let listed = 0;
    try {
      for (const c of await this.findProgressComments()) {
        // Only remove comments owned by this head.
        if (c.body.includes(progressMarker(this.target.head))) ids.add(c.id);
      }
      listed = 1;
    } catch {
      /* verify known id below */
    }
    if (this.progressId && !ids.has(this.progressId)) {
      try {
        const current = await this.request<IssueComment>(
          `/issues/comments/${this.progressId}`,
        );
        if (!this.progressOwnedByOtherHead(current.body, this.target.head)) {
          ids.add(this.progressId);
        }
      } catch {
        // Only delete blindly when listing also failed (comment may be ours).
        if (!listed) ids.add(this.progressId);
      }
    }
    for (const id of ids) {
      try {
        await this.deleteProgressComment(id);
      } catch {
        /* best-effort */
      }
    }
    this.progressId = undefined;
    this.progressOwned = 0;
    this.progressYielded = 0;
  }

  async findReviewForHead() {
    for (let page = 1; ; page++) {
      const reviews = await this.request<Previous[]>(
        `${this.path}/reviews?per_page=100&page=${page}`,
      );
      const hit = reviews.find(
        (r) =>
          r.user?.login === "github-actions[bot]" &&
          r.commit_id === this.target.head &&
          r.body?.includes(this.marker),
      );
      if (hit) return hit;
      if (reviews.length < 100) return null;
    }
  }

  async listReviewComments() {
    const out: {
      path: string;
      line: number | null;
      body: string;
      commit_id: string;
    }[] = [];
    for (let page = 1; page <= 5; page++) {
      const comments = await this.request<
        {
          path: string;
          line: number | null;
          body: string;
          commit_id: string;
        }[]
      >(`${this.path}/comments?per_page=100&page=${page}`);
      out.push(...comments.filter((c) => c.commit_id === this.target.head));
      if (comments.length < 100) break;
    }
    return out;
  }

  async defaultBranchSha(defaultBranch: string) {
    const ref = await this.request<{ object: { sha: string } }>(
      `/git/ref/heads/${defaultBranch}`,
    );
    return ref.object.sha;
  }

  /** Unique branch per learnings run so concurrent merges do not clash. */
  learningsBranch(pr = this.target.number, head = this.target.head) {
    return `qa-studio/learnings-${pr}-${head.slice(0, 7)}`;
  }

  async findOpenLearningsPull(branch: string) {
    const pulls = await this.request<
      { number: number; html_url: string; head: { ref: string } }[]
    >(
      `/pulls?state=open&head=${encodeURIComponent(`${this.target.repository.split("/")[0]}:${branch}`)}&per_page=10`,
    );
    return pulls.find((p) => p.head.ref === branch) ?? null;
  }

  async applyLearningsCommit(options: {
    defaultBranch: string;
    branch?: string;
    message: string;
    files: Map<string, string | null>;
  }) {
    const branch = options.branch ?? this.learningsBranch();
    if (!options.files.size) return null;
    const baseSha = await this.defaultBranchSha(options.defaultBranch);
    const baseCommit = await this.request<{
      sha: string;
      tree: { sha: string };
    }>(`/git/commits/${baseSha}`);
    // Always parent onto the default branch tip so each unique learnings
    // branch is a clean one-commit PR (retries force-update that tip).
    const baseTreeSha = baseCommit.tree.sha;
    const parents = [baseSha];
    const branchRef = await this.request<{ object: { sha: string } } | null>(
      `/git/ref/heads/${branch}`,
      { optional: true },
    );
    const treeItems: {
      path: string;
      mode: "100644";
      type: "blob";
      sha?: string | null;
    }[] = [];
    for (const [path, content] of options.files) {
      if (content == null) {
        treeItems.push({ path, mode: "100644", type: "blob", sha: null });
        continue;
      }
      const blob = await this.request<{ sha: string }>("/git/blobs", {
        data: {
          content: Buffer.from(content).toString("base64"),
          encoding: "base64",
        },
      });
      treeItems.push({
        path,
        mode: "100644",
        type: "blob",
        sha: blob.sha,
      });
    }
    const tree = await this.request<{ sha: string }>("/git/trees", {
      data: { base_tree: baseTreeSha, tree: treeItems },
    });
    const commit = await this.request<{ sha: string }>("/git/commits", {
      data: {
        message: options.message,
        tree: tree.sha,
        parents,
      },
    });
    if (branchRef) {
      await this.request(`/git/refs/heads/${branch}`, {
        method: "PATCH",
        data: { sha: commit.sha, force: true }, // pragma: allowlist secret
      });
    } else {
      await this.request("/git/refs", {
        data: { ref: `refs/heads/${branch}`, sha: commit.sha },
      });
    }
    return { branch, sha: commit.sha, baseSha };
  }

  async upsertLearningsPull(options: {
    branch: string;
    title: string;
    body: string;
    defaultBranch: string;
  }): Promise<{ number: number; url: string }> {
    const existing = await this.findOpenLearningsPull(options.branch);
    if (existing) {
      try {
        await this.request(`/issues/${existing.number}/labels`, {
          data: { labels: ["qa-studio-learnings"] },
        });
      } catch {
        /* label optional */
      }
      return { number: existing.number, url: existing.html_url };
    }
    const pull = await this.request<{ number: number; html_url: string }>(
      "/pulls",
      {
        data: {
          title: options.title,
          head: options.branch,
          base: options.defaultBranch,
          body: options.body,
        },
      },
    );
    try {
      await this.request(`/issues/${pull.number}/labels`, {
        data: { labels: ["qa-studio-learnings"] },
      });
    } catch {
      /* label optional */
    }
    return { number: pull.number, url: pull.html_url };
  }

  /**
   * Squash-merge a learnings PR. Call with a token whose identity differs from
   * the PR author when branch protection requires a non-author merge.
   */
  async mergeLearningsPull(
    number: number,
    options: { title?: string; message?: string } = {},
  ) {
    await this.request(`/pulls/${number}/merge`, {
      method: "PUT",
      data: {
        merge_method: "squash",
        commit_title: options.title,
        commit_message: options.message ?? "",
      },
    });
  }

  async comparePaths(base: string, head: string) {
    const { files } = await this.request<{ files: Change[] }>(
      `/compare/${base}...${head}?per_page=1`,
    );
    return (files ?? []).map((f) => f.filename);
  }

  /** List a directory at a pinned commit. Empty path is the repository root. */
  async listContents(path: string, ref: string, signal?: AbortSignal) {
    const encoded = path
      .split("/")
      .filter(Boolean)
      .map((part) => encodeURIComponent(part))
      .join("/");
    const listing = await this.request<ContentFile[] | ContentFile | null>(
      encoded ? `/contents/${encoded}?ref=${ref}` : `/contents?ref=${ref}`,
      { optional: true, signal },
    );
    if (!listing || !Array.isArray(listing)) return null;
    return listing;
  }

  /** Read one file at a pinned commit. Directories and missing files return null. */
  async readFile(path: string, ref: string) {
    const encoded = path
      .split("/")
      .filter(Boolean)
      .map((part) => encodeURIComponent(part))
      .join("/");
    if (!encoded) return null;
    const file = await this.request<ContentFile | null>(
      `/contents/${encoded}?ref=${ref}`,
      { optional: true },
    );
    if (!file || file.type === "dir" || Array.isArray(file)) return null;
    if (typeof file.size === "number" && file.size > 512 * 1024) return null;
    if (file.content == null || file.encoding !== "base64") return null;
    return {
      bytes: Buffer.from(file.content.replace(/\n/g, ""), "base64"),
      size: file.size ?? 0,
    };
  }

  /** Read one git blob. Symlink blobs contain the target path, not the followed file. */
  async readBlob(sha: string, signal?: AbortSignal) {
    if (!/^[a-f0-9]{40}$/.test(sha)) return null;
    const blob = await this.request<{
      content?: string;
      encoding?: string;
      size?: number;
    } | null>(`/git/blobs/${sha}`, { optional: true, signal });
    if (!blob || blob.content == null || blob.encoding !== "base64")
      return null;
    if (typeof blob.size === "number" && blob.size > 512 * 1024) return null;
    return {
      bytes: Buffer.from(blob.content.replace(/\n/g, ""), "base64"),
      size: blob.size ?? 0,
    };
  }

  /** Recursive blob listing for a pinned commit. */
  async readTree(sha: string, signal?: AbortSignal) {
    const commit = await this.request<{ tree: { sha: string } }>(
      `/git/commits/${sha}`,
      { signal },
    );
    const tree = await this.request<{
      tree?: {
        path?: string;
        type?: string;
        mode?: string;
        sha?: string;
        size?: number;
      }[];
      truncated?: boolean;
    }>(`/git/trees/${commit.tree.sha}?recursive=1`, { signal });
    return {
      root: commit.tree.sha,
      entries: Array.isArray(tree.tree) ? tree.tree : [],
      truncated: Boolean(tree.truncated),
    };
  }

  /** One directory level. Used when the recursive listing was truncated. */
  async listTree(treeSha: string, signal?: AbortSignal) {
    if (!/^[a-f0-9]{40}$/.test(treeSha)) return null;
    const tree = await this.request<{
      tree?: {
        path?: string;
        type?: string;
        mode?: string;
        sha?: string;
        size?: number;
      }[];
      truncated?: boolean;
    } | null>(`/git/trees/${treeSha}`, { optional: true, signal });
    if (!tree) return null;
    return {
      entries: Array.isArray(tree.tree) ? tree.tree : [],
      truncated: Boolean(tree.truncated),
    };
  }
}
