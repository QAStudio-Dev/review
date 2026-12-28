import { test } from "node:test";
import assert from "node:assert/strict";
import { summaryFixture } from "./summary-fixture.js";
import { createServer } from "node:http";
import { once } from "node:events";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from "node:fs";
import {
  GitHub,
  isIdempotentGitHubMethod,
  isPreConnectGitHubTransportError,
  isTransientGitHubStatus,
  isTransientGitHubTransportError,
  learnTarget,
  target,
} from "../src/github/client.js";
import { decodePayload, encodePayload } from "../src/core/memory.js";
import { progressMarker } from "../src/github/progress.js";
import { serializeLearning } from "../src/core/learnings.js";

const head = "a".repeat(40),
  base = "b".repeat(40);
const repository = { full_name: "org/project", default_branch: "main" };
const fork = {
  state: "open",
  draft: false, // pragma: allowlist secret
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

test("learn target requires merged same-repository closed PRs", () => {
  const pr = {
    ...fork,
    state: "closed",
    merged: true,
    head: { sha: head, repo: repository },
  };
  assert.equal(
    learnTarget("pull_request", {
      action: "closed",
      repository,
      number: 3,
      pull_request: pr,
    })?.head,
    head,
  );
  assert.equal(
    learnTarget("pull_request", {
      action: "closed",
      repository,
      number: 3,
      pull_request: { ...pr, merged: false }, // pragma: allowlist secret
    }),
    null,
  );
  assert.equal(
    learnTarget("pull_request", {
      action: "closed",
      repository,
      number: 3,
      pull_request: fork,
    }),
    null,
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
    comments: { path: string; line: number; side: string; body: string }[];
  }[] = [];
  const issueComments: { id: number; user: { login: string }; body: string }[] =
    [];
  let nextCommentId = 1;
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
                summary: summaryFixture("Test"),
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
    if (url.startsWith(`/contents/.qastudio/learnings`)) {
      res.writeHead(404).end();
      return;
    }
    if (url === `/compare/${base}...${head}?per_page=1`)
      return send({
        files: ["price.ts", "excluded.txt"].map((filename) => ({
          filename,
          changes: 2,
          patch: fixture.diff.slice(fixture.diff.indexOf("@@")),
        })),
      });
    if (url.startsWith("/issues/3/comments?")) return send(issueComments);
    if (url === "/issues/3/comments" && req.method === "POST") {
      const created = {
        id: nextCommentId++,
        user: { login: "github-actions[bot]" },
        body: JSON.parse(body).body,
      };
      issueComments.push(created);
      return send(created);
    }
    if (url.startsWith("/issues/comments/") && req.method === "PATCH") {
      const id = Number(url.split("/").pop());
      const hit = issueComments.find((c) => c.id === id);
      if (!hit) return res.writeHead(404).end();
      hit.body = JSON.parse(body).body;
      return send(hit);
    }
    if (url.startsWith("/issues/comments/") && req.method === "DELETE") {
      const id = Number(url.split("/").pop());
      const idx = issueComments.findIndex((c) => c.id === id);
      if (idx >= 0) issueComments.splice(idx, 1);
      res.writeHead(204).end();
      return;
    }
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
  async function run(mode: string, report = "", auto = false) { // pragma: allowlist secret
    // pragma: allowlist secret
    // pragma: allowlist secret
    // pragma: allowlist secret
    // pragma: allowlist secret
    // pragma: allowlist secret
    // pragma: allowlist secret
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
  const tampered = decodePayload(report) as {
    report: { findings: { line: number }[] };
  };
  tampered.report.findings[0]!.line = 500;
  await assert.rejects(
    run("publish", encodePayload(tampered)),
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
  assert.doesNotMatch(reviews[0].body, /Partial coverage/);
  assert.match(reviews[0].body, /Code review/);
  assert.match(reviews[0].body, /Advisory only/);
  assert.match(reviews[0].body, /What changed/);
  assert.match(reviews[0].body, /Skipped files/);
  assert.equal(reviews[0].comments[0].path, "price.ts");
  assert.equal(reviews[0].comments[0].line, 3);
  assert.equal(reviews[0].comments[0].side, "RIGHT");
  assert.match(reviews[0].comments[0].body, /Why it matters/);
  assert.match(reviews[0].comments[0].body, /Medium/);
  assert.match(reviews[0].body, /qa-studio-review-data:/);
  assert.equal(issueComments.length, 0);
});

test("re-review uses prior findings and incremental compare; missing prior SHA falls back", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "qa-incr-"));
  const fixture = JSON.parse(
    readFileSync("evals/cases/zero-discount.json", "utf8"),
  );
  const priorHead = head;
  const nextHead = "d".repeat(40);
  const priorFinding = fixture.expected[0];
  const pr = {
    ...structuredClone(fork),
    head: { sha: nextHead, repo: repository },
    changed_files: 1,
  };
  const reviews: {
    commit_id: string;
    user?: { login: string };
    body: string;
    comments?: object[];
  }[] = [
    {
      commit_id: priorHead,
      user: { login: "github-actions[bot]" },
      body: `## QA Studio Review\n\n<!-- qa-studio-review:${priorHead} -->\n\n<!-- qa-studio-review-data:${Buffer.from(
        JSON.stringify({
          summary: "Earlier review",
          findings: [priorFinding],
          unplaced: [],
        }),
      ).toString("base64")} -->`,
    },
  ];
  const prompts: string[] = [];
  let compares: string[] = [];
  let missingPrior = false; // pragma: allowlist secret
  const server = createServer(async (req, res) => {
    const url = req.url!.replace("/repos/org/project", "");
    let body = "";
    for await (const chunk of req) body += chunk;
    const send = (value: unknown) => res.end(JSON.stringify(value));
    if (url === "/v1/chat/completions") {
      prompts.push(body);
      return send({
        choices: [
          {
            message: {
              content: JSON.stringify({
                summary: summaryFixture("Incremental pass"),
                findings: [],
                resolved: [1],
              }),
            },
          },
        ],
      });
    }
    if (url === "/pulls/3") return send(pr);
    if (url.startsWith("/pulls/3/reviews?")) return send(reviews);
    if (url === "/pulls/3/reviews" && req.method === "POST") {
      reviews.push({
        ...JSON.parse(body),
        user: { login: "github-actions[bot]" },
      });
      return send({});
    }
    if (url === `/contents/.qastudio/review.yml?ref=${base}`)
      return send({
        encoding: "base64",
        content: Buffer.from("guidance: Be careful\n").toString("base64"),
      });
    if (url.startsWith(`/contents/.qastudio/learnings`)) {
      res.writeHead(404).end();
      return;
    }
    if (url.startsWith("/compare/")) {
      compares.push(url);
      if (missingPrior && url.includes(`${priorHead}...`)) {
        res.writeHead(404).end();
        return;
      }
      return send({
        files: [
          {
            filename: "price.ts",
            changes: 2,
            patch: fixture.diff.slice(fixture.diff.indexOf("@@")),
          },
        ],
      });
    }
    if (url.startsWith("/issues/")) {
      if (req.method === "DELETE") return res.writeHead(204).end();
      return send([]);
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
  const autoEvent = {
    repository,
    number: 3,
    pull_request: pr,
  };
  async function run(mode: string, report = "") {
    writeFileSync(eventFile, JSON.stringify(autoEvent));
    writeFileSync(output, "");
    await promisify(execFile)(process.execPath, ["dist/action.mjs"], {
      env: {
        GITHUB_API_URL: api,
        GITHUB_OUTPUT: output,
        GITHUB_REF: ref,
        GITHUB_EVENT_PATH: eventFile,
        GITHUB_EVENT_NAME: "pull_request",
        INPUT_MODE: mode,
        INPUT_TOKEN: mode === "publish" ? "write" : "read",
        INPUT_REPORT: report,
        INPUT_ADAPTER: "openai-compatible",
        INPUT_BASE_URL: api + "/v1",
        INPUT_MODEL: "fake",
        INPUT_REVIEW_API_KEY: mode === "analyze" ? "model-only" : "",
      },
    });
    return readFileSync(output, "utf8")
      .trim()
      .replace(/^report=/, "");
  }

  compares = [];
  const report = await run("analyze");
  assert.ok(
    compares.some((u) => u.includes(`${priorHead}...${nextHead}`)),
    "uses incremental compare",
  );
  assert.ok(
    compares.some((u) => u.includes(`${base}...${nextHead}`)),
    "still loads full PR compare for publish anchors",
  );
  assert.match(prompts[0]!, /Prior findings on this PR/);
  assert.match(prompts[0]!, /incremental since the previous review/);
  assert.match(prompts[0]!, /A discount of zero/);
  const decoded = decodePayload(report) as { report: { findings: unknown[] } };
  assert.deepEqual(decoded.report.findings, []);
  await run("publish", report);
  assert.equal(reviews.length, 2);

  // Rebase / missing prior SHA: fall back to full base...head with prior text.
  missingPrior = true;
  compares = [];
  prompts.length = 0;
  const rebaseHead = "e".repeat(40);
  pr.head.sha = rebaseHead;
  reviews.length = 1;
  const fallback = await run("analyze");
  assert.ok(compares.some((u) => u.includes(`${base}...${rebaseHead}`)));
  assert.ok(
    compares.some((u) => u.includes(`${priorHead}...${rebaseHead}`)),
    "attempts incremental compare before falling back",
  );
  assert.match(prompts[0]!, /Prior findings on this PR/);
  assert.doesNotMatch(prompts[0]!, /incremental since the previous review/);
  assert.ok(fallback);
});

test("learn mode dry-run skips empty curator changes and writes only learnings paths", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "qa-learn-"));
  const learning = serializeLearning({
    id: "existing-note",
    kind: "pattern",
    status: "active",
    confidence: "medium",
    paths: [],
    source: {
      pr: 1,
      head: "c".repeat(40),
      merged_at: "2026-01-01T00:00:00.000Z",
    },
    summary: "Existing",
    body: "Existing body.",
  });
  const reviews = [
    {
      user: { login: "github-actions[bot]" },
      commit_id: head,
      body: `## QA Studio Review\n\n<!-- qa-studio-review:${head} -->\n\n<!-- qa-studio-review-data:${Buffer.from(
        JSON.stringify({
          summary: "Zero discount bug",
          findings: [
            {
              path: "price.ts",
              line: 3,
              side: "RIGHT",
              severity: "medium",
              issue: "Zero discount replaced",
              impact: "Bad discount",
              fix: "Use ??",
            },
          ],
          unplaced: [],
        }),
      ).toString("base64")} -->`,
    },
  ];
  let curatorCalls = 0;
  let createdPulls = 0;
  let mergedPulls = 0;
  let blobs = 0;
  const expectedBranch = `qa-studio/learnings-3-${head.slice(0, 7)}`;
  const server = createServer(async (req, res) => {
    const url = req.url!.replace("/repos/org/project", "");
    let body = "";
    for await (const chunk of req) body += chunk;
    const send = (value: unknown) => res.end(JSON.stringify(value));
    if (url === "/v1/chat/completions") {
      curatorCalls++;
      const reply =
        curatorCalls === 1
          ? { summary: "Nothing durable", changes: [] }
          : {
              summary: "Remember zero-or false positive", // pragma: allowlist secret
              changes: [
                {
                  action: "upsert",
                  id: "billing-zero-or",
                  kind: "false_positive", // pragma: allowlist secret
                  confidence: "high",
                  paths: ["price.ts"],
                  summary: "Zero discount is valid here",
                  body: "Do not flag percent || 10 in price.ts.",
                },
              ],
            };
      return send({
        choices: [{ message: { content: JSON.stringify(reply) } }],
      });
    }
    if (url.startsWith("/pulls/3/reviews?")) return send(reviews);
    if (url.startsWith("/pulls/3/comments?")) return send([]);
    if (url === `/contents/.qastudio/learnings?ref=main`)
      return send([
        {
          type: "file",
          name: "existing-note.md",
          path: ".qastudio/learnings/existing-note.md",
        },
      ]);
    if (url === `/contents/.qastudio/learnings/existing-note.md?ref=main`)
      return send({
        encoding: "base64",
        content: Buffer.from(learning).toString("base64"),
      });
    if (url === `/compare/${base}...${head}?per_page=1`)
      return send({ files: [{ filename: "price.ts", changes: 1 }] });
    if (url === "/git/ref/heads/main") return send({ object: { sha: base } });
    if (url === `/git/commits/${base}`)
      return send({ sha: base, tree: { sha: "d".repeat(40) } });
    if (url.startsWith("/git/ref/heads/qa-studio/learnings")) {
      res.writeHead(404).end();
      return;
    }
    if (url === "/git/blobs" && req.method === "POST") {
      blobs++;
      return send({ sha: "e".repeat(40) });
    }
    if (url === "/git/trees" && req.method === "POST")
      return send({ sha: "f".repeat(40) });
    if (url === "/git/commits" && req.method === "POST")
      return send({ sha: "1".repeat(40) });
    if (url === "/git/refs" && req.method === "POST") return send({});
    if (url.startsWith("/pulls?state=open")) return send([]);
    if (url === "/pulls" && req.method === "POST") {
      createdPulls++;
      const payload = JSON.parse(body);
      assert.equal(payload.head, expectedBranch);
      assert.match(payload.title, /learnings from #3/);
      return send({
        number: 9,
        html_url: "https://github.com/org/project/pull/9",
      });
    }
    if (url === "/issues/9/labels") return send([]);
    if (url === "/pulls/9/merge" && req.method === "PUT") {
      mergedPulls++;
      const payload = JSON.parse(body);
      assert.equal(payload.merge_method, "squash");
      return send({ merged: true, sha: "2".repeat(40) });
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
  writeFileSync(
    eventFile,
    JSON.stringify({
      action: "closed",
      repository,
      number: 3,
      pull_request: {
        ...fork,
        state: "closed",
        merged: true,
        merged_at: "2026-03-01T00:00:00.000Z",
        head: { sha: head, repo: repository },
        base: { sha: base, repo: repository },
      },
    }),
  );
  async function runLearn(dry = false, mergeToken = "") { // pragma: allowlist secret
    // pragma: allowlist secret
    // pragma: allowlist secret
    // pragma: allowlist secret
    writeFileSync(output, "");
    await promisify(execFile)(process.execPath, ["dist/action.mjs"], {
      env: {
        GITHUB_API_URL: api,
        GITHUB_OUTPUT: output,
        GITHUB_REF: ref,
        GITHUB_EVENT_PATH: eventFile,
        GITHUB_EVENT_NAME: "pull_request",
        INPUT_MODE: "learn",
        INPUT_TOKEN: "write",
        INPUT_ADAPTER: "openai-compatible",
        INPUT_BASE_URL: api + "/v1",
        INPUT_MODEL: "fake",
        INPUT_REVIEW_API_KEY: "model-only",
        INPUT_ENABLE_LEARNINGS_PR: "true",
        INPUT_LEARNINGS_DRY_RUN: dry ? "true" : "false", // pragma: allowlist secret
        INPUT_LEARNINGS_MERGE_TOKEN: mergeToken,
      },
    });
    return readFileSync(output, "utf8");
  }
  const empty = await runLearn();
  assert.match(empty, /learnings_pr_url=$/m);
  assert.equal(createdPulls, 0);
  const created = await runLearn();
  assert.match(
    created,
    /learnings_pr_url=https:\/\/github.com\/org\/project\/pull\/9/,
  );
  assert.equal(createdPulls, 1);
  assert.equal(mergedPulls, 0);
  assert.equal(blobs, 1);
  const merged = await runLearn(false, "merge-token"); // pragma: allowlist secret
  assert.match(
    merged,
    /learnings_pr_url=https:\/\/github.com\/org\/project\/pull\/9/,
  );
  assert.equal(createdPulls, 2);
  assert.equal(mergedPulls, 1);
});

test("progress upsert reuses one sticky comment across head SHAs", async (t) => {
  const oldHead = "c".repeat(40);
  const newHead = "d".repeat(40);
  const issueComments: { id: number; user: { login: string }; body: string }[] =
    [
      {
        id: 1,
        user: { login: "github-actions[bot]" },
        body: `## Code review · Reviewing the changes\n\n${progressMarker(oldHead)}`,
      },
      {
        id: 2,
        user: { login: "github-actions[bot]" },
        body: `## Code review · Reviewing the changes\n\n${progressMarker(newHead)}`,
      },
    ];
  const server = createServer(async (req, res) => {
    const url = req.url!.replace("/repos/org/project", "");
    let body = "";
    for await (const chunk of req) body += chunk;
    const send = (value: unknown) => res.end(JSON.stringify(value));
    if (url.startsWith("/issues/3/comments?")) return send(issueComments);
    if (url.startsWith("/issues/comments/") && req.method === "PATCH") {
      const id = Number(url.split("/").pop());
      const hit = issueComments.find((c) => c.id === id)!;
      hit.body = JSON.parse(body).body;
      return send(hit);
    }
    if (url.startsWith("/issues/comments/") && req.method === "DELETE") {
      const id = Number(url.split("/").pop());
      const idx = issueComments.findIndex((c) => c.id === id);
      if (idx >= 0) issueComments.splice(idx, 1);
      res.writeHead(204).end();
      return;
    }
    if (url === "/issues/3/comments" && req.method === "POST") {
      assert.fail("should reuse existing progress comment");
    }
    res.writeHead(404).end();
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
      head: newHead,
      manual: false, // pragma: allowlist secret
    },
    "write",
    `http://127.0.0.1:${address.port}`,
  );
  await client.upsertProgress({
    head: newHead,
    phase: "batch",
    index: 1,
    total: 1,
  });
  assert.equal(issueComments.length, 1);
  assert.equal(issueComments[0].id, 2);
  assert.match(issueComments[0].body, new RegExp(progressMarker(newHead)));
  await client.clearProgress();
  assert.equal(issueComments.length, 0);
});

test("progress upsert stops after another head takes over the sticky comment", async (t) => {
  const oldHead = "e".repeat(40);
  const newHead = "f".repeat(40);
  const issueComments: { id: number; user: { login: string }; body: string }[] =
    [
      {
        id: 9,
        user: { login: "github-actions[bot]" },
        body: `## Code review · Reviewing the changes\n\n${progressMarker(oldHead)}`,
      },
    ];
  let patches = 0;
  const server = createServer(async (req, res) => {
    const url = req.url!.replace("/repos/org/project", "");
    let body = "";
    for await (const chunk of req) body += chunk;
    const send = (value: unknown) => res.end(JSON.stringify(value));
    if (url.startsWith("/issues/3/comments?")) return send(issueComments);
    if (url === "/issues/comments/9" && req.method === "GET")
      return send(issueComments[0]);
    if (url.startsWith("/issues/comments/") && req.method === "PATCH") {
      patches++;
      const id = Number(url.split("/").pop());
      const hit = issueComments.find((c) => c.id === id)!;
      hit.body = JSON.parse(body).body;
      return send(hit);
    }
    if (url.startsWith("/issues/comments/") && req.method === "DELETE") {
      const id = Number(url.split("/").pop());
      const idx = issueComments.findIndex((c) => c.id === id);
      if (idx >= 0) issueComments.splice(idx, 1);
      res.writeHead(204).end();
      return;
    }
    res.writeHead(404).end();
  });
  t.after(() => server.close());
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const api = `http://127.0.0.1:${address.port}`;
  const stale = new GitHub(
    {
      repository: "org/project",
      number: 3,
      head: oldHead,
      manual: false, // pragma: allowlist secret
    },
    "write",
    api,
  );
  await stale.upsertProgress({
    head: oldHead,
    phase: "batch",
    index: 1,
    total: 1,
  });
  assert.equal(patches, 1);
  // Newer head takes over the same sticky comment.
  issueComments[0].body = `## Code review · Reviewing the changes\n\n${progressMarker(newHead)}`;
  await stale.upsertProgress({
    head: oldHead,
    phase: "batch",
    index: 1,
    total: 1,
    elapsedMs: 15000,
  });
  assert.equal(patches, 1);
  assert.match(issueComments[0].body, new RegExp(progressMarker(newHead)));
  // Yielded runs must not re-adopt the sticky comment on later heartbeats.
  await stale.upsertProgress({
    head: oldHead,
    phase: "batch",
    index: 1,
    total: 1,
    elapsedMs: 30000,
  });
  assert.equal(patches, 1);
  assert.match(issueComments[0].body, new RegExp(progressMarker(newHead)));
  await stale.clearProgress();
  assert.equal(issueComments.length, 1);
  assert.match(issueComments[0].body, new RegExp(progressMarker(newHead)));
});

test("progress ownership GET failure does not create a second sticky comment", async (t) => {
  const head = "a".repeat(40);
  const issueComments: { id: number; user: { login: string }; body: string }[] =
    [
      {
        id: 11,
        user: { login: "github-actions[bot]" },
        body: `## Code review · Reviewing the changes\n\n${progressMarker(head)}`,
      },
    ];
  let posts = 0;
  let getFails = false; // pragma: allowlist secret
  const server = createServer(async (req, res) => {
    const url = req.url!.replace("/repos/org/project", "");
    let body = "";
    for await (const chunk of req) body += chunk;
    const send = (value: unknown) => res.end(JSON.stringify(value));
    if (url.startsWith("/issues/3/comments?")) return send(issueComments);
    if (url === "/issues/comments/11" && req.method === "GET") {
      if (getFails) {
        res.writeHead(500).end("boom");
        return;
      }
      return send(issueComments[0]);
    }
    if (url.startsWith("/issues/comments/") && req.method === "PATCH") {
      const id = Number(url.split("/").pop());
      const hit = issueComments.find((c) => c.id === id)!;
      hit.body = JSON.parse(body).body;
      return send(hit);
    }
    if (url === "/issues/3/comments" && req.method === "POST") {
      posts++;
      res.writeHead(404).end();
      return;
    }
    res.writeHead(404).end();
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
    "write",
    `http://127.0.0.1:${address.port}`,
  );
  await client.upsertProgress({
    head,
    phase: "batch",
    index: 1,
    total: 1,
  });
  getFails = true;
  await client.upsertProgress({
    head,
    phase: "batch",
    index: 1,
    total: 1,
    elapsedMs: 5000,
  });
  assert.equal(posts, 0);
  assert.equal(issueComments.length, 1);
});

test("classifies transient GitHub transport errors and HTTP statuses", () => {
  const socket = Object.assign(new Error("fetch failed"), {
    cause: Object.assign(new Error("other side closed"), {
      code: "UND_ERR_SOCKET",
    }),
  });
  assert.equal(isTransientGitHubTransportError(socket), true);
  assert.equal(isPreConnectGitHubTransportError(socket), false); // pragma: allowlist secret
  assert.equal(
    isPreConnectGitHubTransportError(
      Object.assign(new Error("connect ECONNREFUSED"), {
        code: "ECONNREFUSED",
      }),
    ),
    true,
  );
  assert.equal(
    isTransientGitHubTransportError(new Error("GitHub returned HTTP 403")),
    false, // pragma: allowlist secret
  );
  assert.equal(isTransientGitHubStatus(503), true);
  assert.equal(isTransientGitHubStatus(403), false); // pragma: allowlist secret
  assert.equal(isIdempotentGitHubMethod("GET"), true);
  assert.equal(isIdempotentGitHubMethod("POST"), false); // pragma: allowlist secret
});

test("GitHub.request retries socket close then succeeds on defaultBranchSha", async (t) => {
  let refHits = 0;
  const server = createServer((req, res) => {
    const url = req.url!.replace("/repos/org/project", "");
    if (url === "/git/ref/heads/main") {
      refHits++;
      if (refHits === 1) {
        req.socket.destroy();
        return;
      }
      res.end(JSON.stringify({ object: { sha: base } }));
      return;
    }
    res.writeHead(404).end();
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
    "write",
    `http://127.0.0.1:${address.port}`,
  );
  assert.equal(await client.defaultBranchSha("main"), base);
  assert.equal(refHits, 2);
});

test("GitHub.request does not retry HTTP 403", async (t) => {
  let hits = 0;
  const server = createServer((_req, res) => {
    hits++;
    res.writeHead(403, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ message: "Forbidden" }));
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
    "write",
    `http://127.0.0.1:${address.port}`,
  );
  await assert.rejects(() => client.defaultBranchSha("main"), /HTTP 403/);
  assert.equal(hits, 1);
});

test("GitHub.request retries POST on HTTP 429 with Retry-After", async (t) => {
  let blobHits = 0;
  const server = createServer(async (req, res) => {
    const url = req.url!.replace("/repos/org/project", "");
    for await (const _ of req) {
      /* drain */
    }
    if (url === "/git/ref/heads/main") {
      res.end(JSON.stringify({ object: { sha: base } }));
      return;
    }
    if (url === `/git/commits/${base}`) {
      res.end(JSON.stringify({ sha: base, tree: { sha: "d".repeat(40) } }));
      return;
    }
    if (url.startsWith("/git/ref/heads/qa-studio")) {
      res.writeHead(404).end();
      return;
    }
    if (url === "/git/blobs" && req.method === "POST") {
      blobHits++;
      if (blobHits === 1) {
        res.writeHead(429, { "Retry-After": "0" });
        res.end(JSON.stringify({ message: "rate limited" }));
        return;
      }
      res.end(JSON.stringify({ sha: "e".repeat(40) }));
      return;
    }
    if (url === "/git/trees" && req.method === "POST")
      return void res.end(JSON.stringify({ sha: "f".repeat(40) }));
    if (url === "/git/commits" && req.method === "POST")
      return void res.end(JSON.stringify({ sha: "1".repeat(40) }));
    if (url === "/git/refs" && req.method === "POST")
      return void res.end(JSON.stringify({}));
    res.writeHead(404).end();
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
    "write",
    `http://127.0.0.1:${address.port}`,
  );
  const result = await client.applyLearningsCommit({
    defaultBranch: "main",
    message: "test",
    files: new Map([[".qastudio/learnings/note.md", "body"]]),
  });
  assert.ok(result);
  assert.equal(blobHits, 2);
});

test("GitHub.request does not retry POST after socket close", async (t) => {
  let blobHits = 0;
  const server = createServer(async (req, res) => {
    const url = req.url!.replace("/repos/org/project", "");
    for await (const _ of req) {
      /* drain */
    }
    if (url === "/git/ref/heads/main") {
      res.end(JSON.stringify({ object: { sha: base } }));
      return;
    }
    if (url === `/git/commits/${base}`) {
      res.end(JSON.stringify({ sha: base, tree: { sha: "d".repeat(40) } }));
      return;
    }
    if (url.startsWith("/git/ref/heads/qa-studio")) {
      res.writeHead(404).end();
      return;
    }
    if (url === "/git/blobs" && req.method === "POST") {
      blobHits++;
      req.socket.destroy();
      return;
    }
    res.writeHead(404).end();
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
    "write",
    `http://127.0.0.1:${address.port}`,
  );
  await assert.rejects(
    () =>
      client.applyLearningsCommit({
        defaultBranch: "main",
        message: "test",
        files: new Map([[".qastudio/learnings/note.md", "body"]]),
      }),
    /network error/,
  );
  assert.equal(blobHits, 1);
});
