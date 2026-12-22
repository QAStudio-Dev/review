import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import {
  cliSpec,
  createAdapter,
  describeAgentFailure,
  describeNetworkFailure,
  formatActionError,
  parseTimeoutMs,
  sanitizeFailureDetail,
} from "../src/adapters.js";
import { summaryFixture } from "./summary-fixture.js";

const cases = ["zero-discount", "preserve-zero"].map((name) =>
  JSON.parse(readFileSync(`evals/cases/${name}.json`, "utf8")),
);
const request = {
  version: 1 as const,
  guidance: "",
  learnings: "",
  priorFindings: "",
  incremental: false, // pragma: allowlist secret
  context: "",
  diff: "patch",
};

test("timeout parsing and sanitized agent failure reasons", () => {
  assert.equal(parseTimeoutMs(""), 1800000);
  assert.equal(parseTimeoutMs("450000"), 450000);
  assert.equal(parseTimeoutMs("3600000"), 3600000);
  assert.throws(() => parseTimeoutMs("100"), /timeout_ms must be/);
  assert.throws(() => parseTimeoutMs("3600001"), /timeout_ms must be/);
  assert.throws(() => parseTimeoutMs("abc"), /timeout_ms must be/);
  assert.equal(
    describeAgentFailure(
      "grok",
      {
        error: Object.assign(new Error("spawn ETIMEDOUT"), {
          code: "ETIMEDOUT",
        }),
        status: null,
        signal: null,
        stderr: "",
      },
      120000,
    ),
    "grok timed out after 120000ms.",
  );
  assert.equal(
    describeAgentFailure(
      "grok",
      {
        error: undefined,
        status: 1,
        signal: null,
        stderr: "Custom system prompt is not enabled for this account.\nstack",
      },
      300000,
    ),
    "grok failed (Custom system prompt is not enabled for this account.).",
  );
  assert.match(
    sanitizeFailureDetail("Bearer sk_live_secretvalue Authorization"),
    /\[redacted\]/,
  );
  assert.match(
    describeAgentFailure(
      "grok",
      {
        error: undefined,
        status: 1,
        signal: null,
        stderr: "fetch failed\n",
      },
      300000,
    ),
    /provider network fetch failed/,
  );
  const nested = Object.assign(new Error("fetch failed"), {
    cause: Object.assign(new Error("getaddrinfo ENOTFOUND api.example"), {
      code: "ENOTFOUND",
    }),
  });
  assert.match(
    describeNetworkFailure(nested, "GitHub GET /pulls network error"),
    /ENOTFOUND/,
  );
  assert.match(
    formatActionError(nested),
    /connectivity|ENOTFOUND|fetch failed/,
  );
  const socket = Object.assign(new Error("fetch failed"), {
    cause: Object.assign(new Error("other side closed"), {
      code: "UND_ERR_SOCKET",
    }),
  });
  const socketMessage = describeNetworkFailure(
    socket,
    "GitHub GET /git/ref/heads/main network error",
  );
  assert.match(socketMessage, /UND_ERR_SOCKET|other side closed/);
  assert.doesNotMatch(socketMessage, /credentials/i);
  assert.match(socketMessage, /reachability|DNS/i);
});

test("openai-compatible tolerates trailing prose after model JSON", async (t) => {
  const reply = { summary: summaryFixture("Mock review"), findings: [], resolved: [] };
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      choices: [
        {
          message: {
            content: `${JSON.stringify(reply)}\nExtra model chatter.`,
          },
          finish_reason: "stop",
        },
      ],
      usage: { total_tokens: 9 },
    }),
  );
  assert.deepEqual(
    await createAdapter(
      "openai-compatible",
      "model",
      "https://model.test/v1/",
      "test",
    )(request),
    reply,
  );
});

test("missing keys, unavailable models and broken JSON never produce clean reports", async (t) => {
  assert.throws(() => createAdapter("grok", "model", "", ""), /No key/);
  assert.throws(() => createAdapter("unknown", "model"));
  const adapter = createAdapter("openai-compatible", "missing", "", "key");
  t.mock.method(
    globalThis,
    "fetch",
    async () => new Response("private output", { status: 404 }),
  );
  await assert.rejects(adapter(request), /HTTP 404/);
  t.mock.method(
    globalThis,
    "fetch",
    async () => new Response("private output"),
  );
  await assert.rejects(adapter(request), /malformed output/);
});

for (const item of cases) {
  const reply = { summary: summaryFixture("Mock review"), findings: item.expected };
  test(`Chat Completions contract: ${item.reason}`, async (t) => {
    t.mock.method(globalThis, "fetch", async (url: URL, init: RequestInit) => {
      assert.equal(url.href, "https://model.test/v1/chat/completions");
      assert.equal(
        new Headers(init.headers).get("authorization"),
        "Bearer test",
      );
      assert.ok(
        JSON.parse(String(init.body)).messages[0].content.includes(item.diff),
      );
      return Response.json({
        choices: [{ message: { content: JSON.stringify(reply) } }],
      });
    });
    assert.deepEqual(
      await createAdapter(
        "openai-compatible",
        "model",
        "https://model.test/v1/",
        "test",
      )({ ...request, diff: item.diff }),
      reply,
    );
  });

  test(`bundled agent isolation and contract: ${item.reason}`, (t) => {
    const dir = mkdtempSync(join(tmpdir(), "qa-mock-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    cpSync("dist", join(dir, "dist"), { recursive: true });
    const sdk = join(dir, "runtimes/grok/node_modules/@cursor/sdk");
    const bin = join(dir, "runtimes/claude-code/node_modules/.bin");
    mkdirSync(sdk, { recursive: true });
    mkdirSync(bin, { recursive: true });
    cpSync("runtimes/grok/agent.mjs", join(dir, "runtimes/grok/agent.mjs"));
    mkdirSync(join(dir, "runtimes/file-tools"), { recursive: true });
    cpSync(
      "runtimes/file-tools/broker-client.mjs",
      join(dir, "runtimes/file-tools/broker-client.mjs"),
    );
    const common = `const assert = require("node:assert/strict");
      assert.equal(process.env.GITHUB_TOKEN,undefined);
      assert.equal(process.cwd(),process.env.HOME);
      const review=${JSON.stringify(reply)};`;
    writeFileSync(
      join(sdk, "index.js"),
      `${common}
      exports.Agent={create: async opts=>{
        assert.equal(opts.apiKey,"grok-key");
        assert.equal(opts.systemPrompt,undefined);
        assert.equal(process.env.ANTHROPIC_API_KEY,undefined);
        assert.equal(process.env.QA_REVIEW_BROKER_TOKEN,undefined);
        assert.deepEqual(opts.tools,[]);
        assert.deepEqual(opts.disallowedTools,["mcp","task"]);
        assert.equal(opts.local.customTools,undefined);
        return {send: async (prompt,options)=>{
          assert.ok(prompt.includes("price.ts"));
          assert.equal(options,undefined);
          assert.ok(prompt.includes('"findings"'));
          return {wait:async()=>({status:"finished",result:JSON.stringify(review)})};
        },close(){}};
      }};`,
    );
    writeFileSync(
      join(bin, "claude"),
      `#!/usr/bin/env node
      ${common}
      assert.equal(process.env.ANTHROPIC_API_KEY,"claude-key");
      assert.equal(process.env.GROK_BUILD_API_KEY,undefined);
      assert.equal(process.argv[process.argv.indexOf("--tools")+1],"");
      assert.equal(process.env.QA_REVIEW_BROKER_TOKEN,undefined);
      for(const arg of ["--bare","--strict-mcp-config","--no-session-persistence","--json-schema","--disallowedTools"]) assert.ok(process.argv.includes(arg));
      assert.ok(require("node:fs").readFileSync(0,"utf8").includes("price.ts"));
      console.log(JSON.stringify({structured_output:review}));
    `,
      { mode: 0o755 },
    );
    for (const adapter of ["grok", "claude-code"]) {
      const raw = execFileSync(
        process.execPath,
        [join(dir, "dist/cli.mjs"), "--adapter", adapter, "--model", "test"],
        {
          input: item.diff,
          encoding: "utf8",
          env: {
            PATH: process.env.PATH,
            GROK_BUILD_API_KEY: "grok-key",
            ANTHROPIC_API_KEY: "claude-key",
            GITHUB_TOKEN: "private",
          },
        },
      );
      assert.deepEqual(JSON.parse(raw).findings, item.expected);
    }
  });
}

test("Claude file-tool CLI allows only the review MCP tools", () => {
  const spec = cliSpec("claude-code", "sonnet", "review", undefined, {
    mcpConfigPath: "/tmp/mcp.json",
  });
  assert.equal(spec.args[spec.args.indexOf("--tools") + 1], "");
  assert.ok(spec.args.includes("--mcp-config"));
  assert.equal(
    spec.args[spec.args.indexOf("--allowedTools") + 1],
    "mcp__qa_review__read_file,mcp__qa_review__list_dir,mcp__qa_review__search",
  );
  assert.equal(spec.args.includes("--disallowedTools"), false); // pragma: allowlist secret
});

test("Claude analyze child gets the broker secret and not the GitHub token", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "qa-claude-tools-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const bin = join(dir, "claude");
  const previousBin = process.env.QA_REVIEW_CLAUDE_BIN;
  process.env.QA_REVIEW_CLAUDE_BIN = bin;
  t.after(() => {
    if (previousBin === undefined) delete process.env.QA_REVIEW_CLAUDE_BIN;
    else process.env.QA_REVIEW_CLAUDE_BIN = previousBin;
  });
  writeFileSync(
    bin,
    `#!/usr/bin/env node
    const assert = require("node:assert/strict");
    const fs = require("node:fs");
    assert.equal(process.env.GITHUB_TOKEN, undefined);
    assert.equal(process.env.ANTHROPIC_API_KEY, "claude-key");
    assert.ok(process.env.QA_REVIEW_BROKER_TOKEN);
    assert.match(process.env.QA_REVIEW_BROKER_URL, /^http:\\/\\/127\\.0\\.0\\.1:\\d+$/);
    assert.equal(process.argv[process.argv.indexOf("--tools") + 1], "");
    assert.equal(
      process.argv[process.argv.indexOf("--allowedTools") + 1],
      "mcp__qa_review__read_file,mcp__qa_review__list_dir,mcp__qa_review__search",
    );
    const config = JSON.parse(fs.readFileSync(process.argv[process.argv.indexOf("--mcp-config") + 1], "utf8"));
    assert.deepEqual(Object.keys(config.mcpServers), ["qa_review"]);
    assert.equal(config.mcpServers.qa_review.env.QA_REVIEW_BROKER_TOKEN, process.env.QA_REVIEW_BROKER_TOKEN);
    assert.ok(fs.readFileSync(0, "utf8").includes("read_file"));
    console.log(JSON.stringify({ structured_output: { summary: { changes: [{ category: "other", text: "ok" }], tests: "n", residualRisk: "n" }, findings: [], resolved: [] } }));
  `,
    { mode: 0o755 },
  );
  const { startBrokerServer } = await import("../src/github/broker-server.js");
  const session = await startBrokerServer({
    beginBatch() {},
    async call() {
      return "unused";
    },
  });
  t.after(() => {
    void session.close();
  });
  const previousToken = process.env.GITHUB_TOKEN;
  process.env.GITHUB_TOKEN = "private";
  t.after(() => {
    if (previousToken === undefined) delete process.env.GITHUB_TOKEN;
    else process.env.GITHUB_TOKEN = previousToken;
  });
  const reply = await createAdapter(
    "claude-code",
    "sonnet",
    "",
    "claude-key",
    undefined,
    30000,
    session,
  )(request);
  assert.deepEqual(reply, {
    summary: {
      changes: [{ category: "other", text: "ok" }],
      tests: "n",
      residualRisk: "n",
    },
    findings: [],
    resolved: [],
  });
});

test("Claude child output keeps a UTF-8 character split across chunks", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "qa-claude-utf8-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const bin = join(dir, "claude");
  const previousBin = process.env.QA_REVIEW_CLAUDE_BIN;
  process.env.QA_REVIEW_CLAUDE_BIN = bin;
  t.after(() => {
    if (previousBin === undefined) delete process.env.QA_REVIEW_CLAUDE_BIN;
    else process.env.QA_REVIEW_CLAUDE_BIN = previousBin;
  });
  writeFileSync(
    bin,
    `#!/usr/bin/env node
    const payload = Buffer.from(JSON.stringify({ structured_output: { summary: { changes: [{ category: "other", text: "Tax café dropped" }], tests: "n", residualRisk: "n" }, findings: [], resolved: [] } }));
    const split = payload.indexOf(Buffer.from("é")) + 1;
    if (split < 1) process.exit(2);
    process.stdout.write(payload.subarray(0, split));
    setTimeout(() => process.stdout.end(payload.subarray(split)), 30);
  `,
    { mode: 0o755 },
  );
  const reply = await createAdapter(
    "claude-code",
    "sonnet",
    "",
    "claude-key",
    undefined,
    30000,
  )(request);
  assert.deepEqual(reply, {
    summary: {
      changes: [{ category: "other", text: "Tax café dropped" }],
      tests: "n",
      residualRisk: "n",
    },
    findings: [],
    resolved: [],
  });
});

test("Grok file tools stay limited to the parent broker", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "qa-grok-tools-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const sdk = join(dir, "runtimes/grok/node_modules/@cursor/sdk");
  mkdirSync(sdk, { recursive: true });
  mkdirSync(join(dir, "runtimes/file-tools"), { recursive: true });
  cpSync("runtimes/grok/agent.mjs", join(dir, "runtimes/grok/agent.mjs"));
  cpSync(
    "runtimes/file-tools/broker-client.mjs",
    join(dir, "runtimes/file-tools/broker-client.mjs"),
  );
  writeFileSync(
    join(sdk, "index.js"),
    `const assert = require("node:assert/strict");
    exports.Agent={create: async opts=>{
      assert.equal(process.env.QA_REVIEW_BROKER_TOKEN,"broker-secret");
      assert.equal(process.env.GITHUB_TOKEN,undefined);
      assert.deepEqual(opts.tools,["mcp"]);
      assert.deepEqual(opts.disallowedTools,["task"]);
      assert.deepEqual(Object.keys(opts.local.customTools).sort(),["list_dir","read_file","search"]);
      return {send: async ()=>({wait:async()=>({status:"finished",result:JSON.stringify({summary:{changes:[{category:"other",text:"ok"}],tests:"n",residualRisk:"n"},findings:[]})})}),close(){}};
    }};`,
  );
  const raw = execFileSync(
    process.execPath,
    [join(dir, "runtimes/grok/agent.mjs")],
    {
      input: JSON.stringify({ model: "test", prompt: "review" }),
      encoding: "utf8",
      env: {
        PATH: process.env.PATH,
        GROK_BUILD_API_KEY: "grok-key",
        QA_REVIEW_BROKER_URL: "http://127.0.0.1:9",
        QA_REVIEW_BROKER_TOKEN: "broker-secret",
      },
    },
  );
  assert.match(raw, /"review"/);
});

test("custom agent wrapper produces replayable results", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "qa-custom-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "replies.json");
  const preview = execFileSync(process.execPath, ["dist/cli.mjs"], {
    input: cases[0].diff,
  });
  writeFileSync(
    path,
    execFileSync(process.execPath, ["examples/custom-agent/wrap.mjs"], {
      input: preview,
    }),
  );
  const replay = execFileSync(
    process.execPath,
    ["dist/cli.mjs", "--results", path],
    { input: cases[0].diff, encoding: "utf8" },
  );
  assert.match(JSON.parse(replay).summary.changes[0].text, /Demo only/);
});
