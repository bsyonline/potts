import type { AgentSignal } from "../types.js";

const REQUIRED_SUMMARY_CLAUSES: Partial<Record<AgentSignal["type"], string[]>> = {
  DEV_COMPLETE: ["verified_by"],
  FIX_COMPLETE: ["root_cause", "fix", "verified_by"],
  VERIFY_COMPLETE: ["verification_command", "exit_code", "evidence"],
};

export function parseLabeledClauses(summary: string): Record<string, string> {
  const clauses: Record<string, string> = {};
  const clausePattern = /(?:^|;\s*)([A-Za-z_][A-Za-z0-9_]*):\s*(.*?)(?=;\s*[A-Za-z_][A-Za-z0-9_]*:\s*|$)/g;
  let match: RegExpExecArray | null;

  while ((match = clausePattern.exec(summary)) != null) {
    const key = match[1]!.trim();
    const value = match[2]!.trim();
    clauses[key] = value;
  }

  return clauses;
}

export function parseSignal(output: string): AgentSignal {
  const payload = output.trim();
  let parsed: AgentSignal;

  try {
    parsed = JSON.parse(payload) as AgentSignal;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    // Some models emit lone backslashes inside JSON strings (e.g. Windows-like
    // paths), which makes strict JSON.parse fail with "Bad escaped character".
    // Repair only invalid escapes and retry once.
    if (!/Bad escaped character|Invalid Unicode escape|Unexpected token/.test(message)) {
      throw error;
    }
    const repaired = payload.replace(/\\(?!["\\/bfnrtu])/g, "\\\\");
    parsed = JSON.parse(repaired) as AgentSignal;
  }

  if (!parsed.type || !parsed.summary) {
    throw new Error("signal payload missing required fields");
  }

  // Some models echo the protocol example payload literally
  // (for example: {"type":"BLOCKED","summary":"..."}).
  // Treat placeholder-only summaries as invalid so the coordinator can fail fast.
  if (/^\s*(\.\.\.|\.{1,}|…+)\s*$/.test(parsed.summary)) {
    throw new Error("signal payload contains placeholder summary");
  }

  validateRequiredSummaryClauses(parsed);

  return parsed;
}

function validateRequiredSummaryClauses(signal: AgentSignal): void {
  const clauses = parseLabeledClauses(signal.summary);
  const requiredClauses = REQUIRED_SUMMARY_CLAUSES[signal.type] ?? [];
  for (const clause of requiredClauses) {
    if (!clauses[clause]) {
      throw new Error(`signal summary missing required clause: ${clause}`);
    }
  }

  if (signal.type === "REVIEW_COMPLETE" && signal.outcome === "needs_changes") {
    const hasBlocker = Object.entries(clauses).some(
      ([key, value]) => /^blocker_\d+$/.test(key) && value.length > 0
    );
    if (!hasBlocker) {
      throw new Error("signal summary missing required clause: blocker_<n>");
    }
  }
}
