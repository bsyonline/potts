import type { AgentSignal } from "../types.js";

const SIGNAL_BLOCK = /```signal\s*([\s\S]*?)```/m;

export function parseSignal(output: string): AgentSignal {
  const match = output.match(SIGNAL_BLOCK);
  if (!match) {
    throw new Error("agent output did not contain a structured signal block");
  }

  const parsed = JSON.parse(match[1].trim()) as AgentSignal;
  if (!parsed.type || !parsed.summary) {
    throw new Error("signal block missing required fields");
  }

  return parsed;
}
