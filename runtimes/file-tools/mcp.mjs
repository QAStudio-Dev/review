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
  const payload = Buffer.from(JSON.stringify(message), "utf8");
  process.stdout.write(
    Buffer.concat([
      Buffer.from(`Content-Length: ${payload.length}\r\n\r\n`),
      payload,
    ]),
  );
}

let buffer = Buffer.alloc(0);
let queue = Promise.resolve();
process.stdin.on("data", (chunk) => {
  buffer = Buffer.concat([buffer, chunk]);
  while (true) {
    const headerEnd = buffer.indexOf("\r\n\r\n");
    if (headerEnd < 0) return;
    const header = buffer.subarray(0, headerEnd).toString("utf8");
    const match = header.match(/Content-Length:\s*(\d+)/i);
    if (!match) {
      buffer = buffer.subarray(headerEnd + 4);
      continue;
    }
    const length = Number(match[1]);
    const start = headerEnd + 4;
    if (buffer.length < start + length) return;
    const raw = buffer.subarray(start, start + length).toString("utf8");
    buffer = buffer.subarray(start + length);
    try {
      const message = JSON.parse(raw);
      queue = queue.then(() => handle(message), () => handle(message));
    } catch {
      // Drop malformed frames; the parent still owns the review timeout.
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
