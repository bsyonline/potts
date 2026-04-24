import { spawn } from "node:child_process";
function commandForRole(config, role) {
    switch (role) {
        case "dev":
            return config.devCommand;
        case "review":
            return config.reviewCommand;
        case "fix":
            return config.fixCommand;
        case "verify":
            return config.verifyCommand;
    }
}
export async function runAgent(config, role, prompt) {
    const command = commandForRole(config, role);
    const shell = process.env.SHELL || "/bin/zsh";
    return await new Promise((resolve, reject) => {
        const child = spawn(command, {
            cwd: config.workspacePath,
            shell,
            stdio: ["ignore", "pipe", "pipe"],
            env: {
                ...process.env,
                AGENT_PROMPT: prompt
            }
        });
        let stdout = "";
        let stderr = "";
        let hardTimedOut = false;
        let idleTimedOut = false;
        const hardTimeout = config.agentTimeoutMs > 0
            ? setTimeout(() => {
                hardTimedOut = true;
                child.kill("SIGTERM");
            }, config.agentTimeoutMs)
            : null;
        let idleTimeout = null;
        const resetIdleTimeout = () => {
            if (config.agentIdleTimeoutMs <= 0) {
                return;
            }
            if (idleTimeout) {
                clearTimeout(idleTimeout);
            }
            idleTimeout = setTimeout(() => {
                idleTimedOut = true;
                child.kill("SIGTERM");
            }, config.agentIdleTimeoutMs);
        };
        resetIdleTimeout();
        child.stdout.on("data", (chunk) => {
            stdout += chunk.toString();
            resetIdleTimeout();
        });
        child.stderr.on("data", (chunk) => {
            stderr += chunk.toString();
            resetIdleTimeout();
        });
        child.on("error", (error) => {
            if (hardTimeout) {
                clearTimeout(hardTimeout);
            }
            if (idleTimeout) {
                clearTimeout(idleTimeout);
            }
            reject(new Error(`agent process could not start with shell ${shell}: ${error.message}`));
        });
        child.on("exit", (code) => {
            if (hardTimeout) {
                clearTimeout(hardTimeout);
            }
            if (idleTimeout) {
                clearTimeout(idleTimeout);
            }
            if (hardTimedOut) {
                const excerpt = [stderr, stdout].find(Boolean)?.slice(-1500) ?? "";
                reject(new Error(`agent process timed out after ${config.agentTimeoutMs}ms` +
                    (excerpt ? `; recent output:\n${excerpt}` : "")));
                return;
            }
            if (idleTimedOut) {
                const excerpt = [stderr, stdout].find(Boolean)?.slice(-1500) ?? "";
                reject(new Error(`agent process idle timed out after ${config.agentIdleTimeoutMs}ms` +
                    (excerpt ? `; recent output:\n${excerpt}` : "")));
                return;
            }
            if (code === 0) {
                resolve(stdout);
                return;
            }
            const output = stderr || stdout;
            const excerpt = output.slice(-1500);
            reject(new Error(`agent process failed: ${excerpt}`));
        });
    });
}
