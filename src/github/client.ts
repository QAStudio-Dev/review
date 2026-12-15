import { readConfig } from "../core/contract.js";
import { fromDiff, prepare } from "../core/review.js";

type Ref = { sha: string; repo: { full_name: string } | null };
interface Pull {
  state: string;
  draft: boolean;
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
const marker = (sha: string) => `<!-- qa-studio-review:${sha} -->`;

export class GitHub {
  readonly path: string;
  readonly marker: string;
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
    data?: object,
    optional = false,
  ): Promise<T> {
    const res = await fetch(
      `${this.api}/repos/${this.target.repository}${path}`,
      {
        method: data ? "POST" : "GET",
        headers: {
          Authorization: `Bearer ${this.token}`,
          Accept: "application/vnd.github+json",
          "Content-Type": "application/json",
        },
        body: data ? JSON.stringify(data) : undefined,
        redirect: "error",
        signal: AbortSignal.timeout(30000),
      },
    );
    if (optional && res.status === 404) return null as T;
    if (!res.ok)
      throw Error(
        `GitHub returned HTTP ${res.status}. Check permissions, revision and rate limits.`,
      );
    return (await res.json()) as T;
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
      if (reviews.length < 100) return false;
    }
  }

  async load() {
    const pr = await this.fresh();
    if (await this.reviewed()) return null;
    const base = pr.base.sha;
    const file = await this.request<{
      content: string;
      encoding: string;
    } | null>(`/contents/.qastudio/review.yml?ref=${base}`, undefined, true);
    if (file && file.encoding !== "base64")
      throw Error("Cannot read review configuration.");
    const config = readConfig(
      file ? Buffer.from(file.content, "base64").toString() : "",
    );
    // Unlike pulls/:id/files this comparison can't move to an unapproved head.
    const { files } = await this.request<{ files: Change[] }>(
      `/compare/${base}...${this.target.head}?per_page=1`,
    );
    if (!Array.isArray(files)) throw Error("Missing comparison data.");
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
    );
    plan.coverage.skippedFiles += Math.max(0, pr.changed_files - files.length);
    plan.coverage.files = pr.changed_files;
    return { plan, config, base, head: this.target.head };
  }

  async post(base: string, body: string, comments: object[]) {
    if (await this.reviewed()) return;
    await this.fresh(base);
    await this.request(`${this.path}/reviews`, {
      event: "COMMENT",
      commit_id: this.target.head,
      body: `${body}\n\n${this.marker}`,
      comments,
    });
  }
}
