import { describe, expect, it } from "vitest";
import { parseSignal } from "../src/signals/parser.js";
describe("parseSignal", () => {
    it("extracts a structured signal block", () => {
        const signal = parseSignal(`
hello
\`\`\`signal
{"type":"VERIFY_COMPLETE","outcome":"pass","summary":"verified"}
\`\`\`
`);
        expect(signal.type).toBe("VERIFY_COMPLETE");
        expect(signal.outcome).toBe("pass");
    });
});
