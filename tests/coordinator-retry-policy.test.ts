import { describe, expect, it } from "vitest";
import { isNonRetryableAgentFailure } from "../src/coordinator.js";

describe("isNonRetryableAgentFailure", () => {
  it("returns true for placeholder-summary parse failures", () => {
    expect(isNonRetryableAgentFailure("signal payload contains placeholder summary")).toBe(true);
  });

  it("returns true for placeholder parse failures with payload context", () => {
    expect(
      isNonRetryableAgentFailure(
        'signal payload contains placeholder summary; signal_payload={"type":"BLOCKED","summary":"..."}'
      )
    ).toBe(true);
  });

  it("returns true for protocol-violation failures", () => {
    expect(isNonRetryableAgentFailure("signal protocol violation: missing envelope begin marker")).toBe(true);
  });

  it("returns false for ordinary process errors", () => {
    expect(isNonRetryableAgentFailure("agent process failed with exit code 1")).toBe(false);
  });
});
