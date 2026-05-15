import { describe, expect, it } from "vitest";
import { parseLabeledClauses, parseSignal } from "../src/signals/parser.js";

describe("parseSignal", () => {
  it("parses a JSON signal payload", () => {
    const signal = parseSignal(
      '{"type":"VERIFY_COMPLETE","outcome":"pass","summary":"verification_command: npm test; exit_code: 0; evidence: 12 passed"}'
    );

    expect(signal.type).toBe("VERIFY_COMPLETE");
    expect(signal.outcome).toBe("pass");
  });

  it("throws when required fields are missing", () => {
    expect(() => parseSignal('{"type":"VERIFY_COMPLETE"}')).toThrow("signal payload missing required fields");
  });
  
  it("repairs invalid escape characters in summary", () => {
    const signal = parseSignal('{"type":"REVIEW_COMPLETE","summary":"path \\q causes invalid escape","outcome":"approved"}');
    expect(signal.type).toBe("REVIEW_COMPLETE");
    expect(signal.summary).toContain("path \\q");
  });

  it("rejects placeholder-only summaries", () => {
    expect(() => parseSignal('{"type":"BLOCKED","summary":"..."}')).toThrow("signal payload contains placeholder summary");
  });

  it("parses labeled clauses while preserving embedded semicolons", () => {
    expect(parseLabeledClauses("root_cause: env var missing; fix: keep A; B behavior; verified_by: npm test (exit 0)")).toEqual({
      root_cause: "env var missing",
      fix: "keep A; B behavior",
      verified_by: "npm test (exit 0)",
    });
  });

  it("requires verified_by for development completion", () => {
    expect(() => parseSignal('{"type":"DEV_COMPLETE","summary":"added endpoint"}')).toThrow(
      "signal summary missing required clause: verified_by"
    );
  });

  it("rejects empty required clause values", () => {
    expect(() => parseSignal('{"type":"DEV_COMPLETE","summary":"added endpoint; verified_by: "}')).toThrow(
      "signal summary missing required clause: verified_by"
    );
  });

  it("requires root cause, fix, and verification for fix completion", () => {
    expect(() => parseSignal('{"type":"FIX_COMPLETE","summary":"fix: added guard; verified_by: npm test (exit 0)"}')).toThrow(
      "signal summary missing required clause: root_cause"
    );
  });

  it("accepts structured fix completion summaries", () => {
    const signal = parseSignal(
      '{"type":"FIX_COMPLETE","summary":"root_cause: missing null guard; fix: added regression test and guard; verified_by: npm test (exit 0)"}'
    );

    expect(signal.type).toBe("FIX_COMPLETE");
  });

  it("accepts not_applicable as a fix root cause", () => {
    const signal = parseSignal(
      '{"type":"FIX_COMPLETE","summary":"root_cause: not_applicable; fix: applied review-only refactor; verified_by: npm test (exit 0)"}'
    );

    expect(signal.type).toBe("FIX_COMPLETE");
  });

  it("requires verification evidence for verify completion", () => {
    expect(() => parseSignal('{"type":"VERIFY_COMPLETE","outcome":"pass","summary":"verification_command: npm test; exit_code: 0"}')).toThrow(
      "signal summary missing required clause: evidence"
    );
  });

  it("requires blockers for review needs_changes", () => {
    expect(() => parseSignal('{"type":"REVIEW_COMPLETE","outcome":"needs_changes","summary":"review found blocking issues"}')).toThrow(
      "signal summary missing required clause: blocker_<n>"
    );
  });

  it("accepts review needs_changes with numbered blockers", () => {
    const signal = parseSignal(
      '{"type":"REVIEW_COMPLETE","outcome":"needs_changes","summary":"blocker_1: missing regression test; blocker_2: unhandled null branch"}'
    );

    expect(signal.type).toBe("REVIEW_COMPLETE");
  });
});
