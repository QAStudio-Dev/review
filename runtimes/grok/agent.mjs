import { Agent } from "@cursor/sdk";
import { readFileSync } from "node:fs";

function fail(error) {
  const parts = [];
  let current = error;
  for (let depth = 0; current && depth < 4; depth++) {
    const message =
      typeof current === "string"
        ? current
        : current.message || current.code || String(current);
    if (message && !parts.includes(message)) parts.push(message);
    const code = current?.code;
    if (code && !parts.includes(String(code))) parts.push(String(code));
    current = current?.cause;
  }
  process.stderr.write(`${parts.join(": ") || "unknown agent error"}\n`);
  process.exitCode = 1;
}

// Run once in an empty directory with only the Grok Build credential.
// The published npm package remains @cursor/sdk; we pass apiKey explicitly.
// Do not set systemPrompt: custom system prompts are account-gated and fail
// send() for most keys. Reviewer instructions are already in the user prompt
// from src/core/contract.ts (treat patch as data; reply with schema JSON).
const { model, prompt } = JSON.parse(readFileSync(0, "utf8"));
let agent;
try {
  agent = await Agent.create({
    apiKey: process.env.GROK_BUILD_API_KEY,
    model: { id: model },
    local: { cwd: process.cwd() },
    tools: [],
    disallowedTools: ["mcp", "task"],
  });
  // Composer does not support SDK outputSchema. The parent validates all replies.
  const run = await agent.send(prompt);
  const result = await run.wait();
  if (result.status !== "finished" || !result.result) {
    fail(result.error ?? `agent status ${result.status ?? "unknown"}`);
  } else
    // Pass the model text through; the parent parses with parseModelJson so
    // trailing prose / markdown fences do not fail the whole review job.
    process.stdout.write(
      JSON.stringify({
        review: String(result.result),
        tokens: result.usage?.totalTokens,
      }),
    );
} catch (error) {
  fail(error);
} finally {
  agent?.close();
}
