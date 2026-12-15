import { readFileSync } from "node:fs";
const { diff } = JSON.parse(readFileSync(0, "utf8"));
console.log(
  JSON.stringify({
    summary: `Demo only: received ${Buffer.byteLength(diff)} bytes. No model was called.`,
    findings: [],
  }),
);
