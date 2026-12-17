import { readFileSync } from "node:fs";
const { diff } = JSON.parse(readFileSync(0, "utf8"));
console.log(
  JSON.stringify({
    summary: {
      changes: [
        {
          category: "other",
          text: `Demo only: received ${Buffer.byteLength(diff)} bytes. No model was called.`,
        },
      ],
      tests: "No tests in this demo reply.",
      residualRisk: "Demo agent only; not a real review.",
    },
    findings: [],
  }),
);
