async function resolveBaseBranch(client, config) {
    try {
        await client.repos.getBranch({
            owner: config.githubOwner,
            repo: config.githubRepo,
            branch: config.baseBranch
        });
        return config.baseBranch;
    }
    catch {
        const repo = await client.repos.get({
            owner: config.githubOwner,
            repo: config.githubRepo
        });
        return repo.data.default_branch;
    }
}
export async function findOpenPullRequest(client, config, headBranch) {
    const baseBranch = await resolveBaseBranch(client, config);
    const response = await client.pulls.list({
        owner: config.githubOwner,
        repo: config.githubRepo,
        state: "open",
        head: `${config.githubOwner}:${headBranch}`,
        base: baseBranch,
        per_page: 10
    });
    const pull = response.data[0];
    if (!pull) {
        return null;
    }
    return {
        number: pull.number,
        url: pull.html_url
    };
}
export async function ensurePullRequest(client, config, issue, headBranch) {
    const baseBranch = await resolveBaseBranch(client, config);
    const existing = await findOpenPullRequest(client, config, headBranch);
    if (existing) {
        return existing;
    }
    const created = await client.pulls.create({
        owner: config.githubOwner,
        repo: config.githubRepo,
        title: `Issue #${issue.number}: ${issue.title}`,
        head: headBranch,
        base: baseBranch,
        body: `Closes #${issue.number}`
    });
    return {
        number: created.data.number,
        url: created.data.html_url
    };
}
export async function mergePullRequest(client, config, prNumber) {
    await client.pulls.merge({
        owner: config.githubOwner,
        repo: config.githubRepo,
        pull_number: prNumber,
        merge_method: "squash"
    });
}
