import { spawn, spawnSync, type SpawnSyncReturns } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { prompt, schema, type Adapter } from "./core/contract.js";
import {
  FILE_TOOL_NAMES,
  MAX_TOOL_CALLS,
  fileToolDefinitions,
} from "./core/file-tools.js";
import { parseModelJson } from "./core/model-json.js";
import type { BrokerSession } from "./github/broker-server.js";

const runtimes = fileURLToPath(new URL("../runtimes/", import.meta.url));
const installTimeoutMs = 120000;
const maxBuffer = 1024 * 1024;
export const DEFAULT_AGENT_TIMEOUT_MS = 1800000;
export const MIN_AGENT_TIMEOUT_MS = 30000;
export const MAX_AGENT_TIMEOUT_MS = 3600000;
class AdapterError extends Error {}
const keyNames = new Map([
  ["grok", "GROK_BUILD_API_KEY"],
  ["claude-code", "ANTHROPIC_API_KEY"],
  ["openai-compatible", "OPENAI_API_KEY"],
]);

export function parseTimeoutMs(
  raw: string | undefined,
  fallback = DEFAULT_AGENT_TIMEOUT_MS,
) {
  if (raw == null || !String(raw).trim()) return fallback;
  const n = Number(raw);
  if (
    !Number.isInteger(n) ||
    n < MIN_AGENT_TIMEOUT_MS ||
    n > MAX_AGENT_TIMEOUT_MS
  ) {
    throw new AdapterError(
      `timeout_ms must be an integer between ${MIN_AGENT_TIMEOUT_MS} and ${MAX_AGENT_TIMEOUT_MS}.`,
    );
  }
  return n;
}

/** One-line failure detail safe for CI logs (no prompts, secrets, or stack dumps). */
export function sanitizeFailureDetail(text: string) {
  let line = text
    .replace(/\r?\n/g, " ")
    .replace(/Bearer\s+\S+/gi, "Bearer [redacted]")
    .replace(
      /\b(?:api[_-]?key|token|secret|password)\s*[=:]\s*\S+/gi,
      "[redacted]",
    )
    .replace(/\b(?:sk|key|tok)_[A-Za-z0-9_-]{8,}\b/g, "[redacted]")
    .replace(/\/home\/\S+/g, "[path]")
    .replace(/\/tmp\/\S+/g, "[path]")
    .trim();
  if (line.length > 200) line = `${line.slice(0, 200)}…`;
  return line;
}

function errnoDetail(error: Error) {
  const code = (error as NodeJS.ErrnoException).code;
  const base = sanitizeFailureDetail(error.message);
  if (code && !base.includes(code)) return `${base} [${code}]`;
  return base;
}

/**
 * Expand opaque Node/undici "fetch failed" errors with cause codes when present.
 * Safe for CI logs — no prompts, tokens, or stacks.
 */
export function describeNetworkFailure(error: unknown, context: string) {
  const parts = [sanitizeFailureDetail(context)].filter(Boolean);
  let current: unknown = error;
  for (let depth = 0; current instanceof Error && depth < 4; depth++) {
    const detail = errnoDetail(current);
    if (detail && !parts.some((p) => p.includes(detail) || detail.includes(p)))
      parts.push(detail);
    current = current.cause;
  }
  let message = parts.join(": ");
  if (/fetch failed/i.test(message)) {
    // Socket resets / peer closes are reachability, not missing credentials.
    if (
      /connectivity|DNS|ECONN|ENOTFOUND|EPIPE|ETIMEDOUT|UND_ERR_SOCKET|other side closed|socket hang up|socket/i.test(
        message,
      )
    ) {
      if (!/reachability|DNS|connectivity/i.test(message))
        message += " — check provider/GitHub reachability and DNS";
    } else {
      message +=
        " — check provider/GitHub reachability, DNS, and credentials";
    }
  }
  return message;
}

/** Top-level action/cli failure line with optional cause chain. */
export function formatActionError(error: unknown) {
  if (error instanceof SyntaxError) return "Invalid JSON data.";
  if (!(error instanceof Error)) return String(error);
  return describeNetworkFailure(error, error.message);
}

export function describeAgentFailure(
  name: string,
  child: Pick<
    SpawnSyncReturns<string>,
    "error" | "status" | "signal" | "stderr"
  >,
  budgetMs: number,
) {
  const err = child.error as NodeJS.ErrnoException | undefined;
  if (err) {
    if (err.code === "ETIMEDOUT" || /ETIMEDOUT/i.test(err.message))
      return `${name} timed out after ${budgetMs}ms.`;
    if (err.code === "ENOBUFS")
      return `${name} failed (output exceeded the review limit).`;
    return `${name} failed to start (${errnoDetail(err)}).`;
  }
  if (child.signal === "SIGKILL")
    return `${name} timed out after ${budgetMs}ms.`;
  const stderrLine = (child.stderr ?? "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean);
  if (stderrLine) {
    const detail = sanitizeFailureDetail(stderrLine);
    if (/^fetch failed$/i.test(detail))
      return `${name} failed (provider network fetch failed — check connectivity, DNS, and key).`;
    return `${name} failed (${detail}).`;
  }
  return `${name} failed (exit ${child.status ?? "unknown"}). Check runtime installation, key, model access and timeout.`;
}

export function installRuntime(name: string) {
  if (!keyNames.has(name)) throw Error("Unknown adapter.");
  if (name === "openai-compatible") return;
  const result = spawnSync("npm", ["ci", "--no-audit", "--no-fund"], {
    cwd: join(runtimes, name),
    stdio: "inherit",
    timeout: installTimeoutMs,
  });
  if (result.status !== 0) throw Error(`Unable to install ${name} runtime.`);
}

const CLAUDE_FILE_TOOLS = FILE_TOOL_NAMES.map(
  (name) => `mcp__qa_review__${name}`,
).join(",");

export function cliSpec(
  name: string,
  model: string,
  text: string,
  outputSchema: object = schema,
  options: { mcpConfigPath?: string } = {},
) {
  if (name === "grok")
    return {
      command: process.execPath,
      args: [join(runtimes, "grok/agent.mjs")],
      input: JSON.stringify({ model, prompt: text }),
    };
  const args = [
    "--bare",
    "-p",
    "--model",
    model,
    "--no-session-persistence",
    "--tools",
    "",
    "--strict-mcp-config",
  ];
  if (options.mcpConfigPath) {
    args.push(
      "--mcp-config",
      options.mcpConfigPath,
      "--allowedTools",
      CLAUDE_FILE_TOOLS,
    );
  } else {
    args.push("--disallowedTools", "mcp__*");
  }
  args.push(
    "--output-format",
    "json",
    "--json-schema",
    JSON.stringify(outputSchema),
  );
  return {
    command:
      process.env.QA_REVIEW_CLAUDE_BIN ||
      join(runtimes, "claude-code/node_modules/.bin/claude"),
    args,
    input: text,
  };
}

async function runChild(
  command: string,
  args: string[],
  options: {
    cwd: string;
    input: string;
    env: NodeJS.ProcessEnv;
    timeout: number;
  },
) {
  return await new Promise<{
    error?: NodeJS.ErrnoException;
    status: number | null;
    signal: NodeJS.Signals | null;
    stdout: string;
    stderr: string;
  }>((resolve) => {
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: options.env,
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    let settled = false; // pragma: allowlist secret
    let timedOut = false; // pragma: allowlist secret
    let overflow = false; // pragma: allowlist secret
    const finish = (result: {
      error?: NodeJS.ErrnoException;
      status: number | null;
      signal: NodeJS.Signals | null;
      stdout: string;
      stderr: string;
    }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, options.timeout);
    let stdoutBytes = 0;
    let stderrBytes = 0;
    child.stdout?.setEncoding("utf8");
    child.stdout?.on("data", (chunk: string) => {
      stdoutBytes += Buffer.byteLength(chunk);
      stdout += chunk;
      if (stdoutBytes > maxBuffer) {
        overflow = true;
        child.kill("SIGKILL");
      }
    });
    child.stderr?.setEncoding("utf8");
    child.stderr?.on("data", (chunk: string) => {
      stderrBytes += Buffer.byteLength(chunk);
      stderr += chunk;
      if (stderrBytes > maxBuffer) {
        overflow = true;
        child.kill("SIGKILL");
      }
    });
    child.stdin?.on("error", () => {});
    child.on("error", (error) => {
      finish({
        error,
        status: null,
        signal: null,
        stdout,
        stderr,
      });
    });
    child.on("close", (status, signal) => {
      finish({
        error: timedOut
          ? Object.assign(new Error("timed out"), { code: "ETIMEDOUT" })
          : overflow
            ? Object.assign(new Error("output exceeded limit"), {
                code: "ENOBUFS",
              })
            : undefined,
        status,
        signal,
        stdout,
        stderr,
      });
    });
    child.stdin?.end(options.input);
  });
}

async function agent(
  name: string,
  model: string,
  text: string,
  key: string,
  budgetMs: number,
  outputSchema: object = schema,
  broker?: BrokerSession,
) {
  const dir = mkdtempSync(join(tmpdir(), "qa-review-"));
  try {
    let mcpConfigPath: string | undefined;
    if (broker && name === "claude-code") {
      mcpConfigPath = join(dir, "mcp.json");
      writeFileSync(
        mcpConfigPath,
        JSON.stringify({
          mcpServers: {
            qa_review: {
              command: process.execPath,
              args: [join(runtimes, "file-tools/mcp.mjs")],
              env: {
                QA_REVIEW_BROKER_URL: broker.url,
                QA_REVIEW_BROKER_TOKEN: broker.token,
              },
            },
          },
        }),
        { mode: 0o600 },
      );
    }
    const { command, args, input } = cliSpec(name, model, text, outputSchema, {
      mcpConfigPath,
    });
    const child = await runChild(command, args, {
      cwd: dir,
      input,
      timeout: budgetMs,
      env: {
        PATH: process.env.PATH,
        HOME: dir,
        TMPDIR: dir,
        CI: "true",
        DISABLE_AUTOUPDATER: "1",
        CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
        [keyNames.get(name)!]: key,
        ...(broker
          ? {
              QA_REVIEW_BROKER_URL: broker.url,
              QA_REVIEW_BROKER_TOKEN: broker.token,
            }
          : {}),
      },
    });
    if (child.error || child.status !== 0)
      throw new AdapterError(describeAgentFailure(name, child, budgetMs));
    const result = JSON.parse(child.stdout);
    if (name === "grok") {
      try {
        const review =
          typeof result.review === "string"
            ? parseModelJson(result.review)
            : result.review;
        return { review, tokens: result.tokens };
      } catch (error) {
        throw new AdapterError(
          `${name} failed (model JSON: ${sanitizeFailureDetail(
            error instanceof Error ? error.message : String(error),
          )}).`,
        );
      }
    }
    if (result.is_error) throw Error("Claude Code did not complete.");
    return {
      review: result.structured_output,
      tokens: result.usage?.input_tokens + result.usage?.output_tokens,
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function completionUrl(base: string) {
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
  return url;
}

async function readCompletion(res: Response) {
  if (!res.ok)
    throw new AdapterError(`Model endpoint returned HTTP ${res.status}.`);
  const buffers: Uint8Array[] = [];
  let size = 0;
  for await (const part of res.body!) {
    size += part.byteLength;
    if (size > maxBuffer) throw Error("Oversized model response.");
    buffers.push(part);
  }
  return JSON.parse(Buffer.concat(buffers).toString());
}

async function completion(
  base: string,
  model: string,
  text: string,
  key: string,
  budgetMs: number,
  broker?: BrokerSession,
) {
  const url = completionUrl(base);
  const messages: Record<string, unknown>[] = [{ role: "user", content: text }];
  const tools = broker
    ? fileToolDefinitions.map((tool) => ({
        type: "function",
        function: {
          name: tool.name,
          description: tool.description,
          parameters: tool.inputSchema,
        },
      }))
    : undefined;
  let tokens = 0;
  const deadline = Date.now() + budgetMs;
  for (let round = 0; round <= MAX_TOOL_CALLS; round++) {
    const remaining = deadline - Date.now();
    if (remaining <= 0)
      throw new AdapterError(
        `openai-compatible timed out after ${budgetMs}ms.`,
      );
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        model,
        messages,
        ...(tools ? { tools } : {}),
      }),
      redirect: "error",
      signal: AbortSignal.timeout(remaining),
    });
    const result = await readCompletion(res);
    if (Number.isFinite(result.usage?.total_tokens))
      tokens += result.usage.total_tokens;
    const choice = result.choices[0];
    const toolCalls = choice?.message?.tool_calls;
    if (broker && Array.isArray(toolCalls) && toolCalls.length) {
      messages.push({
        role: "assistant",
        content: choice.message.content ?? null,
        tool_calls: toolCalls,
      });
      for (const call of toolCalls) {
        const name = call?.function?.name;
        let args: unknown = {};
        try {
          args = call?.function?.arguments
            ? JSON.parse(call.function.arguments)
            : {};
        } catch {
          args = {};
        }
        const output =
          typeof name === "string"
            ? await broker.broker.call(name, args)
            : "Unknown tool.";
        if (Date.now() >= deadline)
          throw new AdapterError(
            `openai-compatible timed out after ${budgetMs}ms.`,
          );
        messages.push({
          role: "tool",
          tool_call_id: call?.id ?? "",
          content: output,
        });
      }
      continue;
    }
    if (choice.finish_reason && choice.finish_reason !== "stop")
      throw Error("Incomplete review.");
    try {
      return {
        review: parseModelJson(choice.message.content),
        tokens: tokens || result.usage?.total_tokens,
      };
    } catch (error) {
      throw new AdapterError(
        `openai-compatible failed (model JSON: ${sanitizeFailureDetail(
          error instanceof Error ? error.message : String(error),
        )}).`,
      );
    }
  }
  throw new AdapterError("openai-compatible failed (tool call limit).");
}

function resolveAdapter(
  name: string,
  model: string,
  base: string,
  apiKey: string | undefined,
  timeoutMs: number,
) {
  const keyName = keyNames.get(name);
  if (!keyName) throw Error("Choose grok, claude-code or openai-compatible.");
  const key = apiKey ?? process.env[keyName];
  if (!key?.trim()) throw Error(`No key supplied for ${name}.`);
  if (!model.trim() || model.startsWith("-")) throw Error("Specify a model.");
  if (base && name !== "openai-compatible")
    throw Error("Base URL only applies to openai-compatible.");
  const budgetMs = parseTimeoutMs(String(timeoutMs), DEFAULT_AGENT_TIMEOUT_MS);
  return { name, model, base, key, budgetMs };
}

export function createAdapter(
  name: string,
  model: string,
  base = "",
  apiKey?: string,
  onUsage?: (tokens: number) => void,
  timeoutMs = DEFAULT_AGENT_TIMEOUT_MS,
  broker?: BrokerSession,
): Adapter {
  const resolved = resolveAdapter(name, model, base, apiKey, timeoutMs);
  return async (request) => {
    try {
      broker?.broker.beginBatch(Date.now() + resolved.budgetMs);
      const text = prompt(request, { fileTools: Boolean(broker) });
      const result =
        resolved.name === "openai-compatible"
          ? await completion(
              resolved.base,
              resolved.model,
              text,
              resolved.key,
              resolved.budgetMs,
              broker,
            )
          : await agent(
              resolved.name,
              resolved.model,
              text,
              resolved.key,
              resolved.budgetMs,
              schema,
              broker,
            );
      if (Number.isFinite(result.tokens)) onUsage?.(result.tokens);
      return result.review;
    } catch (e) {
      // AdapterError may include a sanitized one-line reason (timeout / stderr).
      // Do not leak prompts, secrets, or raw model payloads.
      if (e instanceof AdapterError) throw e;
      throw Error(`${resolved.name} failed or returned malformed output.`);
    }
  };
}

/** Run a one-shot JSON completion with an arbitrary schema (e.g. learnings curator). */
export function createJsonAdapter(
  name: string,
  model: string,
  base = "",
  apiKey?: string,
  timeoutMs = DEFAULT_AGENT_TIMEOUT_MS,
  outputSchema: object = schema,
): (text: string) => Promise<unknown> {
  const resolved = resolveAdapter(name, model, base, apiKey, timeoutMs);
  return async (text) => {
    try {
      const result =
        resolved.name === "openai-compatible"
          ? await completion(
              resolved.base,
              resolved.model,
              text,
              resolved.key,
              resolved.budgetMs,
            )
          : await agent(
              resolved.name,
              resolved.model,
              text,
              resolved.key,
              resolved.budgetMs,
              outputSchema,
            );
      return result.review;
    } catch (e) {
      if (e instanceof AdapterError) throw e;
      throw Error(`${resolved.name} failed or returned malformed output.`);
    }
  };
}
