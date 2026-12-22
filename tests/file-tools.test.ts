import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { once } from "node:events";
import {
  MAX_SEARCH_FILES,
  MAX_TOOL_CALLS,
  MAX_TOOL_OUTPUT_BYTES,
  chargeToolBudget,
  createToolBudget,
  isSensitivePath,
  normalizeRepoPath,
  reserveToolCall,
} from "../src/core/file-tools.js";
import { prompt, readConfig } from "../src/core/contract.js";
import { analyze, fromDiff, prepare } from "../src/core/review.js";
import { GitHub } from "../src/github/client.js";
import { GitHubFileBroker } from "../src/github/file-broker.js";
import { startBrokerServer } from "../src/github/broker-server.js";
import { createAdapter } from "../src/adapters.js";
import { summaryFixture } from "./summary-fixture.js";

const head = "a".repeat(40);
const base = "b".repeat(40);

test("path policy rejects traversal, absolute paths, and secrets", () => {
  assert.equal(normalizeRepoPath("src/price.ts"), "src/price.ts");
  assert.equal(normalizeRepoPath("../secret"), null);
  assert.equal(normalizeRepoPath("/etc/passwd"), null);
  assert.equal(normalizeRepoPath("src/../../.env"), null);
  assert.equal(normalizeRepoPath("keys/prod.pem"), null);
  assert.equal(normalizeRepoPath(".env.local"), null);
  assert.equal(normalizeRepoPath(".git/config"), null);
  assert.equal(normalizeRepoPath("", { allowEmpty: true }), "");
  assert.equal(isSensitivePath("config/.env"), true);
  const budget = createToolBudget();
  for (let i = 0; i < MAX_TOOL_CALLS; i++) {
    assert.equal(reserveToolCall(budget), true);
    assert.equal(chargeToolBudget(budget, "ok").ok, true);
  }
  assert.equal(reserveToolCall(budget), false); // pragma: allowlist secret
  const capped = createToolBudget();
  const clipped = chargeToolBudget(
    capped,
    "a".repeat(MAX_TOOL_OUTPUT_BYTES + 50),
  );
  assert.equal(clipped.ok, true);
  if (clipped.ok) {
    assert.ok(Buffer.byteLength(clipped.text) <= MAX_TOOL_OUTPUT_BYTES);
    assert.match(clipped.text, /\[truncated: tool output budget\]$/);
  }
});

test("prompt enables read-only tools only when asked", () => {
  const plan = prepare(
    fromDiff(`--- a/price.ts
+++ b/price.ts
@@ -1,1 +1,1 @@
-old
+new
`),
    readConfig(),
  );
  const request = plan.batches[0]!.request;
  assert.match(prompt(request), /Do not use tools/);
  assert.match(
    prompt(request, { fileTools: true }),
    /read_file, list_dir, and search/,
  );
  assert.doesNotMatch(prompt(request, { fileTools: true }), /Do not use tools/);
});

function blobSha(revision: string, path: string) {
  return createHash("sha1").update(`${revision}:${path}`).digest("hex");
}

async function withFakeGitHub(
  t: { after: (fn: () => void) => void },
  files: Record<string, Record<string, string>>,
  links: Record<string, Record<string, string>> = {},
  options: { truncated?: boolean; delayMs?: number; retryAfter?: string } = {},
) {
  const blobs = new Map<string, string>();
  const trees = new Map<string, { revision: string; dir: string }>();
  const remember = (revision: string) => {
    trees.set(revision === "head" ? head : base, { revision, dir: "" });
    const paths = [
      ...Object.keys(files[revision] ?? {}),
      ...Object.keys(links[revision] ?? {}),
    ];
    for (const filePath of Object.keys(files[revision] ?? {})) {
      blobs.set(blobSha(revision, filePath), files[revision]![filePath]!);
    }
    for (const filePath of Object.keys(links[revision] ?? {})) {
      blobs.set(
        blobSha(revision, `link:${filePath}`),
        links[revision]![filePath]!,
      );
    }
    for (const filePath of paths) {
      const parts = filePath.split("/");
      for (let i = 1; i < parts.length; i++) {
        const dir = parts.slice(0, i).join("/");
        trees.set(blobSha(revision, `tree:${dir}`), { revision, dir });
      }
    }
  };
  remember("base");
  remember("head");
  const levelEntries = (revision: string, dir: string) => {
    const prefix = dir ? `${dir}/` : "";
    const entries = new Map<
      string,
      { path: string; type: string; mode: string; sha: string; size?: number }
    >();
    const add = (
      filePath: string,
      mode: string,
      body: string,
      link: boolean,
    ) => {
      if (dir && filePath !== dir && !filePath.startsWith(prefix)) return;
      const rest = dir ? filePath.slice(prefix.length) : filePath;
      if (!rest) return;
      const slash = rest.indexOf("/");
      if (slash === -1) {
        entries.set(rest, {
          path: rest,
          type: "blob",
          mode,
          sha: blobSha(revision, link ? `link:${filePath}` : filePath),
          size: Buffer.byteLength(body),
        });
        return;
      }
      const name = rest.slice(0, slash);
      const child = dir ? `${dir}/${name}` : name;
      entries.set(name, {
        path: name,
        type: "tree",
        mode: "040000",
        sha: blobSha(revision, `tree:${child}`),
      });
    };
    for (const [filePath, body] of Object.entries(files[revision] ?? {}))
      add(filePath, "100644", body, false); // pragma: allowlist secret
    for (const [filePath, body] of Object.entries(links[revision] ?? {}))
      add(filePath, "120000", body, true);
    return [...entries.values()];
  };
  const server = createServer(async (req, res) => {
    if (options.delayMs)
      await new Promise((resolve) => setTimeout(resolve, options.delayMs));
    if (options.retryAfter) {
      res.writeHead(429, { "Retry-After": options.retryAfter });
      res.end(JSON.stringify({ message: "rate limited" }));
      return;
    }
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const send = (value: unknown, status = 200) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(value));
    };
    const commit = url.pathname.match(/\/git\/commits\/([a-f0-9]{40})$/);
    if (commit) return send({ tree: { sha: commit[1] } });
    const blob = url.pathname.match(/\/git\/blobs\/([a-f0-9]{40})$/);
    if (blob) {
      const body = blobs.get(blob[1]!);
      if (body == null) return send({ message: "missing" }, 404);
      return send({
        encoding: "base64",
        size: Buffer.byteLength(body),
        content: Buffer.from(body).toString("base64"),
      });
    }
    const tree = url.pathname.match(/\/git\/trees\/([a-f0-9]{40})$/);
    if (tree) {
      const located = trees.get(tree[1]!);
      if (!located) return send({ message: "missing" }, 404);
      const recursive = url.searchParams.get("recursive") === "1";
      if (recursive) {
        const entries = options.truncated
          ? []
          : [
              ...Object.keys(files[located.revision] ?? {}).map((filePath) => ({
                path: filePath,
                type: "blob",
                mode: "100644",
                sha: blobSha(located.revision, filePath),
                size: Buffer.byteLength(files[located.revision]![filePath]!),
              })),
              ...Object.keys(links[located.revision] ?? {}).map((filePath) => ({
                path: filePath,
                type: "blob",
                mode: "120000",
                sha: blobSha(located.revision, `link:${filePath}`),
                size: Buffer.byteLength(links[located.revision]![filePath]!),
              })),
            ];
        return send({
          truncated: Boolean(options.truncated),
          tree: entries,
        });
      }
      return send({
        truncated: false, // pragma: allowlist secret
        tree: levelEntries(located.revision, located.dir),
      });
    }
    const contents = url.pathname.match(/\/contents\/?(.*)$/);
    if (contents) {
      const ref = url.searchParams.get("ref") ?? "";
      const revision = ref === head ? "head" : "base";
      const filePath = decodeURIComponent(contents[1] ?? "");
      const body = filePath ? files[revision]?.[filePath] : undefined;
      if (body != null) {
        return send({
          type: "file",
          encoding: "base64",
          size: Buffer.byteLength(body),
          content: Buffer.from(body).toString("base64"),
        });
      }
      const listing = levelEntries(revision, filePath).map((entry) => ({
        type: entry.type === "tree" ? "dir" : "file",
        name: entry.path,
        path: filePath ? `${filePath}/${entry.path}` : entry.path,
      }));
      if (!listing.length && filePath) return send({ message: "missing" }, 404);
      return send(listing);
    }
    send({ message: "no" }, 404);
  });
  t.after(() => server.close());
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const client = new GitHub(
    {
      repository: "org/project",
      number: 3,
      head,
      manual: false, // pragma: allowlist secret
    },
    "read-token",
    `http://127.0.0.1:${address.port}`,
  );
  return client;
}

test("broker pins reads to base and head and denies secrets", async (t) => {
  const client = await withFakeGitHub(t, {
    base: { "src/tax.ts": "export const rate = 0.1;\n" },
    head: {
      "src/tax.ts": "export const rate = 0.2;\n",
      "src/price.ts": "import { rate } from './tax.ts';\n",
      ".env": "SECRET=1\n",
    },
  });
  const broker = new GitHubFileBroker(client, { base, head });
  broker.beginBatch();
  assert.match(
    await broker.call("read_file", { path: "src/tax.ts", revision: "head" }),
    /0\.2/,
  );
  assert.match(
    await broker.call("read_file", { path: "src/tax.ts", revision: "base" }),
    /0\.1/,
  );
  assert.equal(
    await broker.call("read_file", { path: ".env", revision: "head" }),
    "Invalid or denied path.",
  );
  assert.equal(
    await broker.call("read_file", { path: "src/tax.ts", revision: head }),
    "revision must be base or head.",
  );
  const hits = await broker.call("search", {
    query: "rate",
    revision: "head",
    pathPrefix: "src",
  });
  assert.match(hits, /src\/tax\.ts:1/);
  assert.match(hits, /src\/price\.ts:1/);
});

test("search stops after the capped file scan", async (t) => {
  const files: Record<string, string> = {};
  for (let i = 0; i < MAX_SEARCH_FILES + 5; i++) {
    files[`src/file-${String(i).padStart(2, "0")}.ts`] = "const needle = 1;\n";
  }
  let reads = 0;
  const client = await withFakeGitHub(t, { base: {}, head: files });
  const original = client.readBlob.bind(client);
  client.readBlob = async (sha) => {
    reads++;
    return original(sha);
  };
  const broker = new GitHubFileBroker(client, { base, head });
  broker.beginBatch();
  const hits = await broker.call("search", {
    query: "needle",
    revision: "head",
  });
  assert.equal(reads, MAX_SEARCH_FILES);
  assert.match(hits, /scanned first 20 matching files/);
});

test("search skips unreadable files without using the text-file budget", async (t) => {
  const client = await withFakeGitHub(t, {
    base: {},
    head: {
      "src/a-binary.ts": "nope\0binary",
      "src/z-match.ts": "const needle = 1;\n",
    },
  });
  const broker = new GitHubFileBroker(client, { base, head });
  broker.beginBatch();
  const hits = await broker.call("search", {
    query: "needle",
    revision: "head",
  });
  assert.match(hits, /src\/z-match\.ts:1/);
});

test("broker reads an empty file and refuses a symlink to a secret", async (t) => {
  const client = await withFakeGitHub(
    t,
    {
      base: {},
      head: {
        "src/empty.ts": "",
        ".env": "SECRET=1\n",
        "src/tax.ts": "export const rate = 0.2;\n",
      },
    },
    {
      head: {
        "src/leak.ts": "../.env",
        "src/alias.ts": "tax.ts",
      },
    },
  );
  const broker = new GitHubFileBroker(client, { base, head });
  broker.beginBatch();
  assert.equal(
    await broker.call("read_file", { path: "src/empty.ts", revision: "head" }),
    "",
  );
  assert.equal(
    await broker.call("read_file", { path: "src/leak.ts", revision: "head" }),
    "File not found, binary, or unreadable.",
  );
  assert.match(
    await broker.call("read_file", { path: "src/alias.ts", revision: "head" }),
    /0\.2/,
  );
  const hits = await broker.call("search", {
    query: "SECRET",
    revision: "head",
  });
  assert.equal(hits, "No matches.");
});

test("search resolves a directory symlink pathPrefix", async (t) => {
  const client = await withFakeGitHub(
    t,
    {
      base: {},
      head: {
        "git-gui/Makefile": "all:\n\techo Makefile\n",
      },
    },
    {
      head: {
        "subprojects/git-gui": "../git-gui",
      },
    },
  );
  const broker = new GitHubFileBroker(client, { base, head });
  broker.beginBatch();
  const hits = await broker.call("search", {
    query: "Makefile",
    revision: "head",
    pathPrefix: "subprojects/git-gui",
  });
  assert.match(hits, /git-gui\/Makefile:2/);
});

test("truncated trees still read files and refuse secret symlinks", async (t) => {
  const client = await withFakeGitHub(
    t,
    {
      base: {},
      head: {
        "src/nested/tax.ts": "export const rate = 0.2;\n",
        ".env": "SECRET=1\n",
      },
    },
    {
      head: {
        "src/leak.ts": "../.env",
      },
    },
    { truncated: true },
  );
  const broker = new GitHubFileBroker(client, { base, head });
  broker.beginBatch();
  assert.match(
    await broker.call("read_file", {
      path: "src/nested/tax.ts",
      revision: "head",
    }),
    /0\.2/,
  );
  assert.equal(
    await broker.call("read_file", { path: "src/leak.ts", revision: "head" }),
    "File not found, binary, or unreadable.",
  );
  assert.match(
    await broker.call("list_dir", { path: "src", revision: "head" }),
    /src\/nested/,
  );
});

test("openai tool loop reads an unchanged caller before the finding", async (t) => {
  const client = await withFakeGitHub(t, {
    head: {
      "src/tax.ts":
        "export function tax(amount: number) {\n  return amount * 0.2;\n}\n",
    },
    base: {},
  });
  const session = await startBrokerServer(
    new GitHubFileBroker(client, { base, head }),
  );
  t.after(() => {
    void session.close();
  });
  let calls = 0;
  const finding = {
    path: "src/checkout.ts",
    line: 2,
    side: "RIGHT" as const,
    severity: "high" as const,
    issue: "Checkout drops tax after the rate change.",
    impact: "Orders undercharge tax.",
    fix: "Keep calling tax() with the order total.",
  };
  const originalFetch = globalThis.fetch.bind(globalThis);
  t.mock.method(
    globalThis,
    "fetch",
    async (url: URL | string, init?: RequestInit) => {
      const href = String(url);
      if (!href.startsWith("https://model.test/"))
        return originalFetch(url, init);
      calls++;
      const body = JSON.parse(String(init?.body));
      assert.ok(Array.isArray(body.tools));
      if (calls === 1) {
        return Response.json({
          choices: [
            {
              finish_reason: "tool_calls",
              message: {
                content: null,
                tool_calls: [
                  {
                    id: "call_1",
                    type: "function",
                    function: {
                      name: "read_file",
                      arguments: JSON.stringify({
                        path: "src/tax.ts",
                        revision: "head",
                      }),
                    },
                  },
                ],
              },
            },
          ],
        });
      }
      const toolMessage = body.messages.find(
        (message: { role?: string }) => message.role === "tool",
      );
      assert.match(String(toolMessage.content), /amount \* 0\.2/);
      return Response.json({
        choices: [
          {
            finish_reason: "stop",
            message: {
              content: JSON.stringify({
                summary: summaryFixture("Checkout tax"),
                findings: [finding],
                resolved: [],
              }),
            },
          },
        ],
      });
    },
  );
  const adapter = createAdapter(
    "openai-compatible",
    "model",
    "https://model.test/v1/",
    "test",
    undefined,
    30000,
    session,
  );
  const plan = prepare(
    fromDiff(`--- a/src/checkout.ts
+++ b/src/checkout.ts
@@ -1,3 +1,3 @@
 export function checkout(total: number) {
-  return total + tax(total);
+  return total;
 }
`),
    readConfig(),
  );
  const report = await analyze(plan, readConfig(), adapter);
  assert.equal(calls, 2);
  assert.deepEqual(report.findings, [finding]);
});

test("tool quota is reserved before repository reads", async (t) => {
  let reads = 0;
  const client = await withFakeGitHub(t, {
    base: {},
    head: { "src/tax.ts": "export const rate = 0.2;\n" },
  });
  const original = client.readBlob.bind(client);
  client.readBlob = async (sha, signal) => {
    reads++;
    return original(sha, signal);
  };
  const broker = new GitHubFileBroker(client, { base, head });
  broker.beginBatch();
  for (let i = 0; i < MAX_TOOL_CALLS; i++) {
    assert.match(
      await broker.call("read_file", { path: "src/tax.ts", revision: "head" }),
      /0\.2/,
    );
  }
  const before = reads;
  assert.equal(
    await broker.call("read_file", { path: "src/tax.ts", revision: "head" }),
    "Tool call limit reached for this review batch.",
  );
  assert.equal(reads, before);
});

test("file tools stop when the batch deadline expires", async (t) => {
  const client = await withFakeGitHub(
    t,
    { base: {}, head: { "src/tax.ts": "export const rate = 0.2;\n" } },
    {},
    { delayMs: 400 },
  );
  const broker = new GitHubFileBroker(client, { base, head });
  broker.beginBatch(Date.now() + 50);
  const started = Date.now();
  assert.equal(
    await broker.call("read_file", { path: "src/tax.ts", revision: "head" }),
    "File tool timed out.",
  );
  assert.ok(Date.now() - started < 350);
});

test("file tools stop a rate-limit retry when the batch deadline expires", async (t) => {
  const client = await withFakeGitHub(
    t,
    { base: {}, head: { "src/tax.ts": "export const rate = 0.2;\n" } },
    {},
    { retryAfter: "1" },
  );
  const broker = new GitHubFileBroker(client, { base, head });
  broker.beginBatch(Date.now() + 50);
  const started = Date.now();
  assert.equal(
    await broker.call("read_file", { path: "src/tax.ts", revision: "head" }),
    "File tool timed out.",
  );
  assert.ok(Date.now() - started < 400);
});

test("MCP file tools answer overlapping calls with intact frames", async (t) => {
  const session = await startBrokerServer({
    beginBatch() {},
    async call(name) {
      await new Promise((resolve) => setTimeout(resolve, 20));
      return name;
    },
  });
  t.after(() => {
    void session.close();
  });
  const child = spawn(process.execPath, ["runtimes/file-tools/mcp.mjs"], {
    env: {
      PATH: process.env.PATH,
      QA_REVIEW_BROKER_URL: session.url,
      QA_REVIEW_BROKER_TOKEN: session.token,
    },
    stdio: ["pipe", "pipe", "pipe"],
  });
  t.after(() => {
    child.kill("SIGKILL");
  });
  const frame = (message: unknown) => `${JSON.stringify(message)}\n`;
  child.stdin!.write(
    frame({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "read_file", arguments: {} },
    }) +
      frame({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "list_dir", arguments: {} },
      }),
  );
  let stdout = "";
  const replies: { id?: number; result?: { content?: { text?: string }[] } }[] =
    [];
  child.stdout!.setEncoding("utf8");
  child.stdout!.on("data", (chunk: string) => {
    stdout += chunk;
    while (true) {
      const newline = stdout.indexOf("\n");
      if (newline < 0) return;
      const line = stdout.slice(0, newline);
      stdout = stdout.slice(newline + 1);
      if (line.trim()) replies.push(JSON.parse(line));
    }
  });
  const deadline = Date.now() + 2000;
  while (replies.length < 2 && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.deepEqual(
    replies.map((reply) => [reply.id, reply.result?.content?.[0]?.text]),
    [
      [1, "read_file"],
      [2, "list_dir"],
    ],
  );
});
