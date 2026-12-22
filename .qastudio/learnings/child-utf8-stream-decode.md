---
id: child-utf8-stream-decode
kind: invariant
status: active
confidence: medium
paths:
  - "src/core/file-tools.ts"
  - "runtimes/file-tools/broker-client.mjs"
  - "runtimes/file-tools/mcp.mjs"
  - "runtimes/grok/agent.mjs"
  - "tests/file-tools.test.ts"
source:
  pr: 41
  head: 9780726a11b94fea14e090ca6bd10a30932eceda
  merged_at: 2026-12-22T18:01:07Z
summary: "Child stdout and stderr must decode UTF-8 across chunk boundaries."
---

Child process output is streamed. Multi-byte UTF-8 characters can split across chunks, so decoding each chunk independently corrupts or drops characters. Keep a streaming decoder for stdout and stderr so split sequences are preserved.
