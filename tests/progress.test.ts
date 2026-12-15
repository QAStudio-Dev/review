import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ProgressHeartbeat,
  batchPercent,
  formatProgressBody,
  phasePercent,
  progressMarker,
} from "../src/github/progress.js";

const head = "a".repeat(40);

test("batch percent increases with index inside the model window", () => {
  assert.equal(batchPercent(1, 4, 0), 5);
  assert.equal(batchPercent(4, 4, 1), 90);
  assert.ok(batchPercent(2, 4, 0) > batchPercent(1, 4, 0));
  assert.ok(batchPercent(3, 4, 0) > batchPercent(2, 4, 0));
});

test("formats sticky progress bodies with marker and phases", () => {
  const loading = formatProgressBody({ head, phase: "loading", files: 3 });
  assert.match(loading, /Gathering the diff/);
  assert.match(loading, /█|░/);
  assert.match(loading, new RegExp(progressMarker(head)));
  const batch = formatProgressBody({
    head,
    phase: "batch",
    index: 2,
    total: 4,
    elapsedMs: 80000,
    files: 3,
    skippedHunks: 1,
  });
  assert.match(batch, /Reading batch 2 of 4/);
  assert.match(batch, /1m 20s/);
  assert.equal(phasePercent({ head, phase: "validate" }), 92);
  assert.equal(phasePercent({ head, phase: "publish" }), 97);
});

test("heartbeat invokes tick and can be stopped", async () => {
  let ticks = 0;
  const hb = new ProgressHeartbeat(async () => {
    ticks++;
  }, 20);
  hb.start();
  await new Promise((r) => setTimeout(r, 55));
  hb.stop();
  assert.ok(ticks >= 1);
  const after = ticks;
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(ticks, after);
});
