import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { prompt, schema, type Adapter } from "./core/contract.js";

const runtimes = fileURLToPath(new URL("../runtimes/", import.meta.url));
const timeout = 120000;
const maxBuffer = 1024 * 1024;
class AdapterError extends Error {}
const keyNames = new Map([
  ["cursor", "CURSOR_API_KEY"],
  ["claude-code", "ANTHROPIC_API_KEY"],
  ["openai-compatible", "OPENAI_API_KEY"],
]);

export function installRuntime(name: string) {
  if (!keyNames.has(name)) throw Error("Unknown adapter.");
  if (name === "openai-compatible") return;
  const result = spawnSync("npm", ["ci", "--no-audit", "--no-fund"], {
    cwd: join(runtimes, name),
    stdio: "inherit",
    timeout,
  });
  if (result.status !== 0) throw Error(`Unable to install ${name} runtime.`);
}

export function cliSpec(name: string, model: string, text: string) {
  if (name === "cursor")
    return {
      command: process.execPath,
      args: [join(runtimes, "cursor/agent.mjs")],
      input: JSON.stringify({ model, prompt: text, schema }),
    };
  return {
    command: join(runtimes, "claude-code/node_modules/.bin/claude"),
    args: [
      "--bare",
      "-p",
      "--model",
      model,
      "--no-session-persistence",
      "--tools",
      "",
      "--strict-mcp-config",
      "--disallowedTools",
      "mcp__*",
      "--output-format",
      "json",
      "--json-schema",
      JSON.stringify(schema),
    ],
    input: text,
  };
}

function agent(name: string, model: string, text: string, key: string) {
  const dir = mkdtempSync(join(tmpdir(), "qa-review-"));
  try {
    const { command, args, input } = cliSpec(name, model, text);
    const child = spawnSync(command, args, {
      cwd: dir,
      input,
      encoding: "utf8",
      timeout,
      killSignal: "SIGKILL",
      maxBuffer,
      env: {
        PATH: process.env.PATH,
        HOME: dir,
        TMPDIR: dir,
        CI: "true",
        DISABLE_AUTOUPDATER: "1",
        CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
        [keyNames.get(name)!]: key,
      },
    });
    if (child.error || child.status !== 0) {
      throw new AdapterError(
        `${name} failed. Check runtime installation, key, model access and timeout.`,
      );
    }
    const result = JSON.parse(child.stdout);
    if (name === "cursor") return result;
    if (result.is_error) throw Error("Claude Code did not complete.");
    return {
      review: result.structured_output,
      tokens: result.usage?.input_tokens + result.usage?.output_tokens,
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function completion(
  base: string,
  model: string,
  text: string,
  key: string,
) {
  const url = new URL(base || "https://api.openai.com/v1");
  if (
    url.protocol !== "https:" &&
    !(
      url.protocol === "http:" &&
      ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
    )
  ) {
    throw new AdapterError("Use HTTPS or a loopback endpoint.");
  }
  url.pathname = url.pathname.replace(/\/+$/, "") + "/chat/completions";
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${key}`,
    },
    body: JSON.stringify({
      model,
      messages: [{ role: "user", content: text }],
    }),
    redirect: "error",
    signal: AbortSignal.timeout(timeout),
  });
  if (!res.ok)
    throw new AdapterError(`Model endpoint returned HTTP ${res.status}.`);
  const buffers: Uint8Array[] = [];
  let size = 0;
  for await (const part of res.body!) {
    size += part.byteLength;
    if (size > maxBuffer) throw Error("Oversized model response.");
    buffers.push(part);
  }
  const result = JSON.parse(Buffer.concat(buffers).toString());
  const choice = result.choices[0];
  if (choice.finish_reason && choice.finish_reason !== "stop")
    throw Error("Incomplete review.");
  return {
    review: JSON.parse(choice.message.content),
    tokens: result.usage?.total_tokens,
  };
}

export function createAdapter(
  name: string,
  model: string,
  base = "",
  apiKey?: string,
  onUsage?: (tokens: number) => void,
): Adapter {
  const keyName = keyNames.get(name);
  if (!keyName) throw Error("Choose cursor, claude-code or openai-compatible.");
  const key = apiKey ?? process.env[keyName];
  if (!key?.trim()) throw Error(`No key supplied for ${name}.`);
  if (!model.trim() || model.startsWith("-")) throw Error("Specify a model.");
  if (base && name !== "openai-compatible")
    throw Error("Base URL only applies to openai-compatible.");
  return async (request) => {
    try {
      const text = prompt(request);
      const result =
        name === "openai-compatible"
          ? await completion(base, model, text, key)
          : agent(name, model, text, key);
      if (Number.isFinite(result.tokens)) onUsage?.(result.tokens);
      return result.review;
    } catch (e) {
      // Don't expose model responses, prompts, environment, or SDK stderr in CI.
      if (e instanceof AdapterError) throw e;
      throw Error(`${name} failed or returned malformed output.`);
    }
  };
}
