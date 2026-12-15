import { Agent } from "@cursor/sdk";
import { readFileSync } from "node:fs";

// Run once in an empty directory with only the Cursor credential.
const { model, prompt, schema } = JSON.parse(readFileSync(0, "utf8"));
const agent = await Agent.create({
  apiKey: process.env.CURSOR_API_KEY,
  model: { id: model },
  local: { cwd: process.cwd() },
  tools: [],
  disallowedTools: ["mcp", "task"],
});
try {
  const run = await agent.send(prompt, { outputSchema: schema });
  const result = await run.wait();
  if (result.status !== "finished" || !result.structuredOutput)
    process.exitCode = 1;
  else
    process.stdout.write(
      JSON.stringify({
        review: result.structuredOutput,
        tokens: result.usage?.totalTokens,
      }),
    );
} finally {
  agent.close();
}
