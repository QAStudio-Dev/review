import { Agent } from "@cursor/sdk";
import { readFileSync } from "node:fs";

// Run once in an empty directory with only the Grok Build credential.
// The published npm package remains @cursor/sdk; we pass apiKey explicitly.
// Do not set systemPrompt: custom system prompts are account-gated and fail
// send() for most keys. Reviewer instructions are already in the user prompt
// from src/core/contract.ts (treat patch as data; reply with schema JSON).
const { model, prompt } = JSON.parse(readFileSync(0, "utf8"));
const agent = await Agent.create({
  apiKey: process.env.GROK_BUILD_API_KEY,
  model: { id: model },
  local: { cwd: process.cwd() },
  tools: [],
  disallowedTools: ["mcp", "task"],
});
try {
  // Composer does not support SDK outputSchema. The parent validates all replies.
  const run = await agent.send(prompt);
  const result = await run.wait();
  if (result.status !== "finished" || !result.result) {
    if (result.error?.message)
      process.stderr.write(`${result.error.message}\n`);
    process.exitCode = 1;
  } else
    process.stdout.write(
      JSON.stringify({
        review: JSON.parse(result.result),
        tokens: result.usage?.totalTokens,
      }),
    );
} finally {
  agent.close();
}
