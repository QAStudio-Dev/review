#!/usr/bin/env node
/** Stdio MCP server exposing only the reviewer's read-only file tools. */
import { callBroker } from "./broker-client.mjs";

const tools = [
  {
    name: "read_file",
    description:
      "Read a UTF-8 text file from the reviewed repository at the pinned base or head revision.",
    inputSchema: {
      type: "object",
      additionalProperties: false, // pragma: allowlist secret
      properties: {
        path: { type: "string" },
        revision: { type: "string", enum: ["base", "head"] },
      },
      required: ["path", "revision"],
    },
  },
  {
    name: "list_dir",
    description:
      "List a directory in the reviewed repository at the pinned base or head revision.",
    inputSchema: {
      type: "object",
      additionalProperties: false, // pragma: allowlist secret
      properties: {
        path: { type: "string" },
        revision: { type: "string", enum: ["base", "head"] },
      },
      required: ["path", "revision"],
    },
  },
  {
    name: "search",
    description:
      "Search text files in the reviewed repository at the pinned base or head revision.",
    inputSchema: {
      type: "object",
      additionalProperties: false, // pragma: allowlist secret
      properties: {
        query: { type: "string" },
        revision: { type: "string", enum: ["base", "head"] },
        pathPrefix: { type: "string" },
      },
      required: ["query", "revision"],
    },
  },
];

function send(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

let buffer = "";
let queue = Promise.resolve();
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buffer += chunk;
  while (true) {
    const newline = buffer.indexOf("\n");
    if (newline < 0) return;
    const raw = buffer.slice(0, newline).replace(/\r$/, "");
    buffer = buffer.slice(newline + 1);
    if (!raw.trim()) continue;
    try {
      const message = JSON.parse(raw);
      queue = queue.then(
        () => handle(message),
        () => handle(message),
      );
    } catch {
      // Drop malformed lines; the parent still owns the review timeout.
    }
  }
});

async function handle(message) {
  if (!message || typeof message !== "object") return;
  if (message.method === "notifications/initialized") return;
  if (message.id == null) return;
  try {
    if (message.method === "initialize") {
      send({
        jsonrpc: "2.0",
        id: message.id,
        result: {
          protocolVersion: message.params?.protocolVersion ?? "2024-11-05",
          capabilities: { tools: {} },
          serverInfo: { name: "qa-review-file-tools", version: "1" },
        },
      });
      return;
    }
    if (message.method === "tools/list") {
      send({ jsonrpc: "2.0", id: message.id, result: { tools } });
      return;
    }
    if (message.method === "tools/call") {
      const name = message.params?.name;
      const allowed = tools.some((tool) => tool.name === name);
      const text = allowed
        ? await callBroker(name, message.params?.arguments ?? {})
        : "Unknown tool.";
      send({
        jsonrpc: "2.0",
        id: message.id,
        result: { content: [{ type: "text", text }] },
      });
      return;
    }
    send({
      jsonrpc: "2.0",
      id: message.id,
      error: { code: -32601, message: "Method not found" },
    });
  } catch (error) {
    send({
      jsonrpc: "2.0",
      id: message.id,
      error: {
        code: -32000,
        message: error instanceof Error ? error.message : "Tool failed",
      },
    });
  }
}
