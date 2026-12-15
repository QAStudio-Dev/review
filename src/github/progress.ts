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
  const coverage =
    state.files != null
      ? `${state.files} file(s) in plan · ${state.skippedHunks ?? 0} skipped hunk(s)`
      : "";
  let detail = "";
  if (state.phase === "loading") {
    detail = `Preparing diff and review plan for \`${short}\` (~${pct}%)`;
  } else if (state.phase === "batch") {
    const i = state.index ?? 1;
    const n = state.total ?? 1;
    const running =
      state.elapsedMs != null
        ? `Batch ${i} running for ${formatElapsed(state.elapsedMs)} · `
        : "";
    detail =
      `Reviewing \`${short}\` — **batch ${i} of ${n}** (~${pct}%)\n${running}${coverage}`.trim();
  } else if (state.phase === "validate") {
    detail = `Validating findings for \`${short}\` (~${pct}%)\nHanding off to publish`;
  } else if (state.phase === "publish") {
    detail = `Publishing advisory review for \`${short}\` (~${pct}%)`;
  } else {
    detail = `Review failed for \`${short}\``;
  }
  return `## QA Studio Review · in progress\n${detail}\n${progressMarker(state.head)}`;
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
