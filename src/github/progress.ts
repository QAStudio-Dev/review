import { brandHeader, loadingIndicator } from "./presentation.js";

export type ProgressPhase =
  "loading" | "batch" | "validate" | "publish" | "failed";

export interface ProgressState {
  head: string;
  phase: ProgressPhase;
  index?: number;
  total?: number;
  elapsedMs?: number;
  files?: number;
  skippedHunks?: number;
}

/** Shared prefix so find/clear can collapse orphans across head SHAs. */
export const progressMarkerPrefix = "<!-- qa-studio-progress:";

export const progressMarker = (sha: string) =>
  `${progressMarkerPrefix}${sha} -->`;

export function isProgressCommentBody(body: string) {
  return body.includes(progressMarkerPrefix);
}

function formatElapsed(ms: number) {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m ? `${m}m ${s}s` : `${s}s`;
}

export function formatProgressBody(state: ProgressState) {
  const short = state.head.slice(0, 7);
  const bar = loadingIndicator(state.elapsedMs ?? 0);
  const coverageBits: string[] = [];
  if (state.files != null) {
    coverageBits.push(
      `Reviewing ${state.files} file${state.files === 1 ? "" : "s"}`,
    );
  }
  if (state.skippedHunks) {
    coverageBits.push(
      `${state.skippedHunks} large section${state.skippedHunks === 1 ? "" : "s"} skipped`,
    );
  }
  const coverage = coverageBits.join(" · ");
  let title = "Warming up";
  let detail = "";
  if (state.phase === "loading") {
    title = "Gathering the diff";
    detail = `Building a review plan for \`${short}\``;
  } else if (state.phase === "batch") {
    const i = state.index ?? 1;
    const n = state.total ?? 1;
    title =
      n > 1 ? `Reviewing changes · ${i} of ${n}` : "Reviewing the changes";
    const running =
      state.elapsedMs != null
        ? `\n>\n> ⏳ Still reviewing… ${formatElapsed(state.elapsedMs)}`
        : "";
    detail = `Head \`${short}\`${running}${coverage ? `\n>\n> ${coverage}` : ""}`;
  } else if (state.phase === "validate") {
    title = "Checking the findings";
    detail = `Almost there — validating anchors for \`${short}\``;
  } else if (state.phase === "publish") {
    title = "Posting the review";
    detail = `Writing the advisory comments for \`${short}\``;
  } else {
    title = "Hit a snag";
    detail = `Something went wrong while reviewing \`${short}\`. Check the Actions log for details.`;
  }
  const media = state.phase === "failed" ? "" : bar;
  const alertKind = state.phase === "failed" ? "CAUTION" : "NOTE";
  const callout = [`> [!${alertKind}]`, `> ${detail}`].join("\n");
  return [
    brandHeader(),
    `## Code review · ${title}`,
    media,
    callout,
    progressMarker(state.head),
  ]
    .filter(Boolean)
    .join("\n\n");
}

export class ProgressHeartbeat {
  private timer: ReturnType<typeof setInterval> | undefined;
  private started = 0;
  constructor(
    private readonly tick: (elapsedMs: number) => void | Promise<void>,
    private readonly intervalMs = 15000,
  ) {}
  start() {
    this.stop();
    this.started = Date.now();
    this.timer = setInterval(() => {
      void this.tick(Date.now() - this.started);
    }, this.intervalMs);
    if (typeof this.timer === "object" && "unref" in this.timer)
      this.timer.unref();
  }
  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }
}
