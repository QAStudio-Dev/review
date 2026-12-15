import { progressBar } from "./presentation.js";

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

export const progressMarker = (sha: string) =>
  `<!-- qa-studio-progress:${sha} -->`;

export function batchPercent(index: number, total: number, within = 0) {
  if (total <= 0) return 5;
  const start = 5;
  const end = 90;
  const span = end - start;
  const base = start + ((index - 1) / total) * span;
  const next = start + (index / total) * span;
  return Math.round(base + (next - base) * Math.min(1, Math.max(0, within)));
}

export function phasePercent(state: ProgressState) {
  switch (state.phase) {
    case "loading":
      return 3;
    case "batch":
      return batchPercent(
        state.index ?? 1,
        state.total ?? 1,
        state.elapsedMs ? 0.4 : 0,
      );
    case "validate":
      return 92;
    case "publish":
      return 97;
    case "failed":
      return state.index && state.total
        ? batchPercent(state.index, state.total, 0.5)
        : 50;
  }
}

function formatElapsed(ms: number) {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m ? `${m}m ${s}s` : `${s}s`;
}

export function formatProgressBody(state: ProgressState) {
  const short = state.head.slice(0, 7);
  const pct = phasePercent(state);
  const bar = progressBar(pct);
  const coverage =
    state.files != null
      ? `📁 ${state.files} file(s) in plan · ${state.skippedHunks ?? 0} skipped hunk(s)`
      : "";
  let title = "Warming up";
  let detail = "";
  if (state.phase === "loading") {
    title = "Gathering the diff";
    detail = `Building a review plan for \`${short}\``;
  } else if (state.phase === "batch") {
    const i = state.index ?? 1;
    const n = state.total ?? 1;
    title = `Reading batch ${i} of ${n}`;
    const running =
      state.elapsedMs != null
        ? `\n⏳ Still thinking… ${formatElapsed(state.elapsedMs)} on this batch`
        : "";
    detail = `Head \`${short}\`${running}${coverage ? `\n${coverage}` : ""}`;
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
  return [
    `## QA Studio Review · ${title}`,
    bar,
    detail,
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
    private readonly intervalMs = 30000,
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
