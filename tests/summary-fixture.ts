import type { Summary } from "../src/core/contract.js";

/** Minimal valid structured summary for tests. */
export function summaryFixture(
  text = "Change",
  extras: Partial<Summary> = {},
): Summary {
  return {
    changes: extras.changes ?? [{ category: "other", text }],
    tests: extras.tests ?? "No tests in this diff.",
    residualRisk: extras.residualRisk ?? "Limited residual risk.",
  };
}
