import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from "node:fs";
import { target } from "../src/github/client.js";

const head = "a".repeat(40),
  base = "b".repeat(40);
const repository = { full_name: "org/project", default_branch: "main" };
const fork = {
  state: "open",
  draft: false,
  changed_files: 2,
  user: { login: "contributor" },
  head: { sha: head, repo: { full_name: "fork/project" } },
  base: { sha: base, repo: repository },
};
const event = { repository, number: 3, pull_request: fork };
const manual = { repository, inputs: { pr_number: "3", head_sha: head } };
const ref = "refs/heads/main";
test("only same-repository non-draft PRs and default-branch dispatches are eligible", () => {
  const pr = { ...fork, head: { sha: head, repo: repository } };
  assert.equal(target("pull_request", event, ref), null);
  assert.equal(target("pull_request_target", event, ref), null);
  assert.equal(
    target("pull_request", { ...event, pull_request: pr }, ref)?.head,
    head,
  );
  assert.equal(
    target(
      "pull_request",
      { ...event, pull_request: { ...pr, draft: true } },
      ref,
    ),
    null,
  );
  assert.equal(
    target(
      "pull_request",
      { ...event, pull_request: { ...pr, user: { login: "dependabot[bot]" } } },
      ref,
    ),
    null,
  );
  assert.throws(() =>
    target("workflow_dispatch", manual, "refs/heads/feature"),
  );
  assert.throws(() =>
    target(
      "workflow_dispatch",
      { ...manual, inputs: { ...manual.inputs, head_sha: "aaa" } },
      ref,
    ),
  );
});

test("bundled action: approval, immutable diff, isolated publish, stale heads and reruns", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "qa-action-"));
  const fixture = JSON.parse(
    readFileSync("evals/cases/zero-discount.json", "utf8"),
  );
  const pr = structuredClone(fork);
  const reviews: {
    commit_id: string;
    event: string;
    body: string;
    comments: { path: string; line: number; side: string }[];
  }[] = [];
  let calls = 0;
  const server = createServer(async (req, res) => {
    const url = req.url!.replace("/repos/org/project", "");
    let body = "";
    for await (const chunk of req) body += chunk;
    const send = (value: unknown) => res.end(JSON.stringify(value));
    if (url === "/v1/chat/completions") {
      calls++;
      assert.equal(req.headers.authorization, "Bearer model-only");
      assert.match(body, /Use concise wording/);
      assert.doesNotMatch(body, /excluded.txt/);
      return send({
        choices: [
          {
            message: {
              content: JSON.stringify({
                summary: "Test",
                findings: fixture.expected,
              }),
            },
          },
        ],
      });
    }
    if (url === "/pulls/3") return send(pr);
    if (url.startsWith("/pulls/3/reviews?"))
      return send(
        reviews.map((r) => ({ ...r, user: { login: "github-actions[bot]" } })),
      );
    if (url === `/contents/.qastudio/review.yml?ref=${base}`)
      return send({
        encoding: "base64",
        content: Buffer.from(
          "guidance: Use concise wording\nignore: [excluded.txt]",
        ).toString("base64"),
      });
    if (url === `/compare/${base}...${head}?per_page=1`)
      return send({
        files: ["price.ts", "excluded.txt"].map((filename) => ({
          filename,
          changes: 2,
          patch: fixture.diff.slice(fixture.diff.indexOf("@@")),
        })),
      });
    if (url === "/pulls/3/reviews" && req.method === "POST") {
      assert.equal(req.headers.authorization, "Bearer write");
      reviews.push(JSON.parse(body));
      return send({});
    }
    res.writeHead(404).end();
  });
  t.after(() => {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const api = `http://127.0.0.1:${address.port}`;
  const output = join(dir, "output");
  const eventFile = join(dir, "event.json");
  async function run(mode: string, report = "", auto = false) {
    writeFileSync(eventFile, JSON.stringify(auto ? event : manual));
    writeFileSync(output, "");
    const { stdout } = await promisify(execFile)(
      process.execPath,
      ["dist/action.mjs"],
      {
        env: {
          GITHUB_API_URL: api,
          GITHUB_OUTPUT: output,
          GITHUB_REF: ref,
          GITHUB_EVENT_PATH: eventFile,
          GITHUB_EVENT_NAME: auto ? "pull_request" : "workflow_dispatch",
          INPUT_MODE: mode,
          INPUT_TOKEN: mode === "publish" ? "write" : "read",
          INPUT_REPORT: report,
          INPUT_ADAPTER: "openai-compatible",
          INPUT_BASE_URL: api + "/v1",
          INPUT_MODEL: "fake",
          INPUT_REVIEW_API_KEY: mode === "analyze" ? "model-only" : "",
        },
      },
    );
    assert.doesNotMatch(stdout, /model-only|price.ts/);
    return readFileSync(output, "utf8")
      .trim()
      .replace(/^report=/, "");
  }
  await run("analyze", "", true);
  pr.head.sha = "c".repeat(40);
  await assert.rejects(run("analyze"), /changed/);
  assert.equal(calls, 0);
  pr.head.sha = head;
  const report = await run("analyze");
  assert.equal(calls, 1);
  pr.head.sha = "c".repeat(40);
  await assert.rejects(run("publish", report), /changed/);
  pr.head.sha = head;
  const tampered = JSON.parse(Buffer.from(report, "base64").toString());
  tampered.report.findings[0].line = 500;
  await assert.rejects(
    run("publish", Buffer.from(JSON.stringify(tampered)).toString("base64")),
    /no longer matches/,
  );
  assert.equal(reviews.length, 0);
  await run("publish", report);
  await run("publish", report);
  await run("analyze");
  assert.equal(calls, 1);
  assert.equal(reviews.length, 1);
  assert.equal(reviews[0].commit_id, head);
  assert.equal(reviews[0].event, "COMMENT");
  assert.match(reviews[0].body, /Partial review/);
  assert.equal(reviews[0].comments[0].path, "price.ts");
  assert.equal(reviews[0].comments[0].line, 3);
  assert.equal(reviews[0].comments[0].side, "RIGHT");
});
