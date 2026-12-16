import { test } from "node:test";
import assert from "node:assert/strict";
import { extractLeadingJson, parseModelJson } from "../src/core/model-json.js";

const sample = {
  summary: "Touches pin scripts.",
  findings: [],
  resolved: [],
};

test("parses clean JSON objects", () => {
  assert.deepEqual(parseModelJson(JSON.stringify(sample)), sample);
});

test("strips markdown fences", () => {
  const fenced = `\`\`\`json\n${JSON.stringify(sample)}\n\`\`\``;
  assert.deepEqual(parseModelJson(fenced), sample);
});

test("accepts trailing prose after a complete object", () => {
  const noisy = `${JSON.stringify(sample)}\nThanks!`;
  assert.deepEqual(parseModelJson(noisy), sample);
  assert.equal(
    extractLeadingJson(`${JSON.stringify(sample)}\n{"extra":true}`),
    JSON.stringify(sample),
  );
});

test("accepts a second JSON value after the first", () => {
  const doubled = `${JSON.stringify(sample)}\n{"summary":"ignore","findings":[]}`;
  assert.deepEqual(parseModelJson(doubled), sample);
});

test("respects braces inside JSON strings", () => {
  const nested = {
    summary: "Says } then continues",
    findings: [],
    resolved: [],
  };
  const noisy = `${JSON.stringify(nested)}\nnote`;
  assert.deepEqual(parseModelJson(noisy), nested);
});

test("rejects empty or non-JSON payloads", () => {
  assert.throws(() => parseModelJson(""), /Empty model JSON/);
  assert.throws(() => parseModelJson("not json"), SyntaxError);
});
