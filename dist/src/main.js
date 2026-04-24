import { loadConfig } from "./config.js";
import { Coordinator } from "./coordinator.js";
function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}
async function main() {
    const config = loadConfig();
    const coordinator = new Coordinator(config);
    console.log("coordinator starting", {
        repo: `${config.githubOwner}/${config.githubRepo}`,
        workspacePath: config.workspacePath
    });
    while (true) {
        try {
            await coordinator.tick();
        }
        catch (error) {
            console.error("coordinator tick failed", error);
        }
        await sleep(config.pollIntervalMs);
    }
}
main().catch((error) => {
    console.error(error);
    process.exit(1);
});
