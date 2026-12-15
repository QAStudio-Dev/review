// Pipe `qa-review` preview JSON here. Replace the demo with a trusted,
// pinned CLI accepting a Request on stdin and writing one Review on stdout.
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const { requests, base, head } = JSON.parse(readFileSync(0, "utf8"));
const script = fileURLToPath(new URL("./demo.mjs", import.meta.url));
const replies = requests.map((request) => {
  if (request.version !== 1) throw Error("Unsupported request version.");
  const cwd = mkdtempSync(join(tmpdir(), "custom-review-"));
  try {
    const child = spawnSync(process.execPath, [script], {
      cwd,
      input: JSON.stringify(request),
      encoding: "utf8",
      timeout: 120000,
      env: { HOME: cwd, CUSTOM_AGENT_KEY: process.env.CUSTOM_AGENT_KEY },
    });
    if (child.status !== 0) throw Error("Agent failed.");
    return JSON.parse(child.stdout);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
console.log(JSON.stringify(head ? { base, head, replies } : replies));
