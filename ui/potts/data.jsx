// Mock data + simulation state for Orchestra
// Project: fetchwave — an open-source typed HTTP client

const SEED_PROJECT = {
  name: "fetchwave",
  org: "fetchwave-labs",
  description: "Typed, retry-aware HTTP client for TypeScript with first-class observability.",
  defaultBranch: "main",
  language: "TypeScript",
  stars: 2841,
  contributors: 38,
  openIssues: 14,
  openPRs: 3,
  ciStatus: "passing",
  repo: "fetchwave-labs/fetchwave",
};

const SEED_AGENTS = [
  {
    id: "scheduler",
    name: "Maestro",
    role: "Scheduler",
    avatar: "M",
    color: "oklch(72% 0.13 230)",
    persona: "Picks the next issue, assigns work, watches the queue.",
    model: "claude-haiku-4.5",
    busy: false,
    workedOn: 0,
  },
  {
    id: "pm-1",
    name: "PM · Maven",
    short: "Maven",
    role: "PM",
    avatar: "P",
    color: "oklch(66% 0.15 60)",
    persona: "Talks through fuzzy ideas with you. Asks the questions a senior PM would.",
    model: "claude-sonnet-4.5",
    busy: false,
    workedOn: 0,
  },
  {
    id: "arch-1",
    name: "Arch · Bauer",
    short: "Bauer",
    role: "Architect",
    avatar: "A",
    color: "oklch(60% 0.14 320)",
    persona: "Turns a refined brief into a step-by-step technical plan.",
    model: "claude-sonnet-4.5",
    busy: false,
    workedOn: 0,
  },
  {
    id: "dev-1",
    name: "Dev-1 · Hopper",
    short: "Hopper",
    role: "Developer",
    avatar: "H",
    color: "oklch(62% 0.16 265)",
    persona: "Methodical. Writes tests first. Likes small commits.",
    model: "claude-sonnet-4.5",
    busy: false,
    workedOn: 0,
  },
  {
    id: "dev-2",
    name: "Dev-2 · Turing",
    short: "Turing",
    role: "Developer",
    avatar: "T",
    color: "oklch(64% 0.15 295)",
    persona: "Fast. Pragmatic. Will ship behind a flag.",
    model: "claude-sonnet-4.5",
    busy: false,
    workedOn: 0,
  },
  {
    id: "rev-1",
    name: "Rev-A · Lovelace",
    short: "Lovelace",
    role: "Reviewer",
    avatar: "L",
    color: "oklch(64% 0.14 25)",
    persona: "Architecture-first. Catches abstraction leaks.",
    model: "claude-sonnet-4.5",
    busy: false,
    workedOn: 0,
  },
  {
    id: "rev-2",
    name: "Rev-B · Knuth",
    short: "Knuth",
    role: "Reviewer",
    avatar: "K",
    color: "oklch(66% 0.13 145)",
    persona: "Detail-oriented. Cares about edge cases and naming.",
    model: "claude-sonnet-4.5",
    busy: false,
    workedOn: 0,
  },
];

const SEED_ISSUES = [
  {
    number: 425,
    title: "Idea: per-route circuit breaker",
    labels: ["idea", "p2"],
    author: "you",
    body: "Half-formed thought — when an upstream is hot, we keep hammering it. Could we trip a per-route breaker after N consecutive failures and short-circuit until a probe succeeds?",
    status: "brainstorm",
    assignee: "pm-1",
    reviewer: null,
    pr: null,
    createdAt: "8 minutes ago",
  },
  {
    number: 423,
    title: "Allow streaming requests with backpressure",
    labels: ["feature", "p2"],
    author: "marco-de-vries",
    body: "Users want to upload large bodies as streams without buffering the whole thing. Need a clean API and to figure out backpressure semantics across runtimes.",
    status: "plan",
    assignee: "arch-1",
    reviewer: null,
    pr: null,
    createdAt: "yesterday",
  },
  {
    number: 412,
    title: "Retry policy ignores Retry-After header on 429",
    labels: ["bug", "retry", "p1"],
    author: "anya-wu",
    body: "When the server responds with 429 and a Retry-After header, our exponential backoff still uses its own jitter instead of honoring the header value. Spec says we should respect Retry-After when present.",
    status: "in-review", // queued | dev | review | fixing | merged
    assignee: "dev-1",
    reviewer: "rev-1",
    pr: 588,
    branch: "fix/retry-after-honor",
    filesChanged: 4,
    additions: 87,
    deletions: 12,
    createdAt: "2 days ago",
  },
  {
    number: 415,
    title: "Add fetch() timeout option with AbortController",
    labels: ["feature", "api", "p2"],
    author: "marco-de-vries",
    body: "Currently there's no clean way to set per-request timeouts. Proposing a `timeoutMs` option on the request config that wires through AbortController under the hood.",
    status: "dev",
    assignee: "dev-2",
    reviewer: null,
    pr: 589,
    branch: "feat/request-timeout",
    filesChanged: 3,
    additions: 42,
    deletions: 4,
    createdAt: "1 day ago",
  },
  {
    number: 418,
    title: "Document streaming response handling",
    labels: ["docs", "p3"],
    author: "priya-shah",
    body: "Add a docs section covering ReadableStream responses, with examples for NDJSON and Server-Sent Events.",
    status: "queued",
    assignee: null,
    reviewer: null,
    pr: null,
    createdAt: "6 hours ago",
  },
  {
    number: 419,
    title: "Type inference breaks for generic interceptors",
    labels: ["bug", "types", "p2"],
    author: "kenji-osaka",
    body: "When chaining .use(interceptor) with a generic interceptor, response types collapse to `unknown`. Likely a variance issue in the Interceptor<T> definition.",
    status: "queued",
    assignee: null,
    reviewer: null,
    pr: null,
    createdAt: "4 hours ago",
  },
  {
    number: 421,
    title: "Reduce bundle size — tree-shake error classes",
    labels: ["perf", "p3"],
    author: "lin-tao",
    body: "Our error class hierarchy is forcing the whole module into every bundle. Splitting into per-error files would let Rollup drop unused ones.",
    status: "queued",
    assignee: null,
    reviewer: null,
    pr: null,
    createdAt: "2 hours ago",
  },
  {
    number: 408,
    title: "Support custom serializer for query params",
    labels: ["feature", "api"],
    author: "sara-melo",
    body: "Allow users to plug in a custom serializer for arrays/objects in query strings (e.g. brackets vs. comma-separated).",
    status: "merged",
    assignee: "dev-1",
    reviewer: "rev-2",
    pr: 584,
    branch: "feat/query-serializer",
    filesChanged: 5,
    additions: 134,
    deletions: 28,
    createdAt: "5 days ago",
    mergedAt: "yesterday",
  },
  {
    number: 405,
    title: "Drop Node 16 from CI matrix",
    labels: ["chore", "ci"],
    author: "anya-wu",
    body: "Node 16 reached EOL. Time to remove it from the matrix and bump engines.node accordingly.",
    status: "merged",
    assignee: "dev-2",
    reviewer: "rev-1",
    pr: 581,
    branch: "chore/drop-node-16",
    filesChanged: 2,
    additions: 4,
    deletions: 11,
    createdAt: "6 days ago",
    mergedAt: "3 days ago",
  },
];

// Diff for issue 412 — the in-review one
const SEED_DIFF = {
  pr: 588,
  files: [
    {
      path: "src/retry/policy.ts",
      additions: 31,
      deletions: 8,
      hunks: [
        {
          header: "@@ -14,12 +14,28 @@ export class RetryPolicy {",
          lines: [
            { kind: "ctx", n: 14, text: "  constructor(opts: RetryOptions) {" },
            { kind: "ctx", n: 15, text: "    this.maxAttempts = opts.maxAttempts ?? 3;" },
            { kind: "ctx", n: 16, text: "    this.baseDelayMs = opts.baseDelayMs ?? 200;" },
            { kind: "ctx", n: 17, text: "  }" },
            { kind: "ctx", n: 18, text: "" },
            { kind: "del", n: 19, text: "  nextDelay(attempt: number): number {" },
            { kind: "del", n: 20, text: "    const exp = this.baseDelayMs * 2 ** attempt;" },
            { kind: "del", n: 21, text: "    return exp + Math.random() * 100;" },
            { kind: "del", n: 22, text: "  }" },
            { kind: "add", n: 19, text: "  nextDelay(attempt: number, response?: Response): number {" },
            { kind: "add", n: 20, text: "    const retryAfter = response?.headers.get('retry-after');" },
            { kind: "add", n: 21, text: "    if (retryAfter) {" },
            { kind: "add", n: 22, text: "      const seconds = Number(retryAfter);" },
            { kind: "add", n: 23, text: "      if (!Number.isNaN(seconds)) return seconds * 1000;" },
            { kind: "add", n: 24, text: "      const date = Date.parse(retryAfter);" },
            { kind: "add", n: 25, text: "      if (!Number.isNaN(date)) return Math.max(0, date - Date.now());" },
            { kind: "add", n: 26, text: "    }" },
            { kind: "add", n: 27, text: "    const exp = this.baseDelayMs * 2 ** attempt;" },
            { kind: "add", n: 28, text: "    return exp + Math.random() * 100;" },
            { kind: "add", n: 29, text: "  }" },
          ],
        },
      ],
    },
    {
      path: "src/retry/policy.test.ts",
      additions: 42,
      deletions: 0,
      hunks: [
        {
          header: "@@ -88,0 +89,42 @@ describe('RetryPolicy', () => {",
          lines: [
            { kind: "add", n: 89, text: "  describe('Retry-After header', () => {" },
            { kind: "add", n: 90, text: "    it('honors numeric seconds', () => {" },
            { kind: "add", n: 91, text: "      const r = new Response(null, { headers: { 'retry-after': '5' } });" },
            { kind: "add", n: 92, text: "      const policy = new RetryPolicy({ baseDelayMs: 100 });" },
            { kind: "add", n: 93, text: "      expect(policy.nextDelay(1, r)).toBe(5000);" },
            { kind: "add", n: 94, text: "    });" },
            { kind: "add", n: 95, text: "" },
            { kind: "add", n: 96, text: "    it('honors HTTP-date format', () => {" },
            { kind: "add", n: 97, text: "      const future = new Date(Date.now() + 3000).toUTCString();" },
            { kind: "add", n: 98, text: "      const r = new Response(null, { headers: { 'retry-after': future } });" },
            { kind: "add", n: 99, text: "      const policy = new RetryPolicy({ baseDelayMs: 100 });" },
            { kind: "add", n: 100, text: "      expect(policy.nextDelay(1, r)).toBeGreaterThan(2500);" },
            { kind: "add", n: 101, text: "    });" },
            { kind: "add", n: 102, text: "" },
            { kind: "add", n: 103, text: "    it('falls back to exponential when header absent', () => {" },
            { kind: "add", n: 104, text: "      const policy = new RetryPolicy({ baseDelayMs: 100 });" },
            { kind: "add", n: 105, text: "      expect(policy.nextDelay(2)).toBeGreaterThanOrEqual(400);" },
            { kind: "add", n: 106, text: "    });" },
            { kind: "add", n: 107, text: "  });" },
          ],
        },
      ],
    },
    {
      path: "src/client.ts",
      additions: 9,
      deletions: 3,
      hunks: [
        {
          header: "@@ -142,8 +142,14 @@ async request(config: RequestConfig) {",
          lines: [
            { kind: "ctx", n: 142, text: "  let attempt = 0;" },
            { kind: "ctx", n: 143, text: "  while (attempt < policy.maxAttempts) {" },
            { kind: "ctx", n: 144, text: "    const res = await fetch(url, init);" },
            { kind: "del", n: 145, text: "    if (!shouldRetry(res)) return res;" },
            { kind: "del", n: 146, text: "    await sleep(policy.nextDelay(attempt));" },
            { kind: "del", n: 147, text: "    attempt++;" },
            { kind: "add", n: 145, text: "    if (!shouldRetry(res)) return res;" },
            { kind: "add", n: 146, text: "    const delay = policy.nextDelay(attempt, res);" },
            { kind: "add", n: 147, text: "    this.events.emit('retry', { attempt, delay, status: res.status });" },
            { kind: "add", n: 148, text: "    await sleep(delay);" },
            { kind: "add", n: 149, text: "    attempt++;" },
            { kind: "ctx", n: 150, text: "  }" },
          ],
        },
      ],
    },
    {
      path: "CHANGELOG.md",
      additions: 5,
      deletions: 1,
      hunks: [
        {
          header: "@@ -1,4 +1,8 @@",
          lines: [
            { kind: "ctx", n: 1, text: "# Changelog" },
            { kind: "ctx", n: 2, text: "" },
            { kind: "add", n: 3, text: "## Unreleased" },
            { kind: "add", n: 4, text: "" },
            { kind: "add", n: 5, text: "- Retry policy now honors `Retry-After` header on 429/503 responses (#412)." },
            { kind: "add", n: 6, text: "- Emit `retry` event with attempt, delay, and status." },
            { kind: "add", n: 7, text: "" },
            { kind: "ctx", n: 8, text: "## 0.7.2" },
          ],
        },
      ],
    },
  ],
};

// Inline comments left by the reviewer
const SEED_INLINE_COMMENTS = [
  {
    file: "src/retry/policy.ts",
    line: 22,
    side: "add",
    author: "rev-1",
    body: "Nice — but `Number(retryAfter)` will accept `'  5  '` and other lenient inputs. Consider `parseInt(retryAfter, 10)` plus an explicit `/^\\d+$/` guard so we don't mis-parse HTTP-date strings that happen to start with digits.",
    status: "open",
  },
  {
    file: "src/retry/policy.ts",
    line: 25,
    side: "add",
    author: "rev-1",
    body: "If `Date.parse` returns a date in the past (e.g. clock skew), we get 0. Worth clamping to a minimum so the next attempt doesn't hammer immediately.",
    status: "resolved",
  },
  {
    file: "src/client.ts",
    line: 147,
    side: "add",
    author: "rev-1",
    body: "Let's also include the `retryAfterHeader` value in the event payload — useful for debugging and metrics.",
    status: "open",
  },
];

// Summary review comment posted on the PR
const SEED_REVIEW_SUMMARY = {
  author: "rev-1",
  state: "changes-requested",
  body: "Solid direction. Two small things before merge:\n\n1. **Tighten parsing** — strict integer check on the seconds form so we don't silently accept HTTP-date prefixes.\n2. **Event payload** — surface the actual `Retry-After` value through the `retry` event, not just the resolved delay.\n\nTests cover the happy paths nicely. Once the inline comments are addressed I'm happy to re-approve.",
  postedAt: "23 minutes ago",
};

// Brainstorm conversations — keyed by issue number. A list of turns.
const SEED_BRAINSTORMS = {
  425: {
    issue: 425,
    skill: "skill-sp-brainstorm",
    agent: "pm-1",
    status: "active",
    turns: [
      { role: "user", t: "8m ago", text: "Half-formed: when an upstream is hot, we keep hammering it. Should we add a per-route circuit breaker?" },
      { role: "agent", t: "8m ago", text: "Good instinct — let's pressure-test it before we write a line. Three things I want to nail down:\n\n1. **What's the failure mode you've actually seen?** Timeouts, 5xx, connection-refused, or all of the above?\n2. **Per-route — how do you key it?** URL path? Host? A user-supplied label?\n3. **Recovery** — half-open with a probe, or wait-and-retry on the next call?" },
      { role: "user", t: "6m ago", text: "Mostly 503s during deploys. Key by host + path template feels right. Half-open with a probe sounds nice but might be overkill for v1." },
      { role: "agent", t: "5m ago", text: "Then v1 is: count consecutive 5xx + connect errors per (host, path-template), trip after N (default 5) within a rolling window, reject for `cooldownMs`, then let one request through to test. That's a half-open by another name — but it's ~30 lines.\n\nTwo open questions:\n- **Observability** — do we emit a `circuitOpen` event so users can alarm on it?\n- **Interaction with retries** — does a tripped breaker bypass the retry policy entirely, or count as one failed attempt?" },
      { role: "user", t: "3m ago", text: "Yes to the event. Bypass retries — if the breaker is open, fail fast." },
      { role: "agent", t: "1m ago", text: "Got it. I'll write up the brief and hand it to Bauer for a plan. One last sanity check: should this be on by default, or opt-in via config? I'd lean opt-in for v1 — surprise-quiet failures are bad." },
    ],
    brief: null,
  },
};

// Implementation plans — produced by the architect agent.
const SEED_PLANS = {
  423: {
    issue: 423,
    skill: "skill-sp-planwriter",
    agent: "arch-1",
    status: "ready-for-dev",
    summary: "Add streaming request bodies with backpressure across Node, Bun, and the browser. Wraps the platform's native streams behind a single `RequestBody` adapter so the retry layer doesn't have to care.",
    steps: [
      { n: 1, title: "Define `RequestBody` union", detail: "Accept `string | ArrayBuffer | Blob | ReadableStream | AsyncIterable<Uint8Array>`. Normalise to a `ReadableStream` internally.", est: "S" },
      { n: 2, title: "Runtime adapters", detail: "Node 18+ `Readable.toWeb`, Bun pass-through, browser pass-through. Feature-detect in one place.", est: "M" },
      { n: 3, title: "Backpressure check", detail: "Pipe through a `TransformStream` that respects `desiredSize`. Add a 64KB high-water mark.", est: "M" },
      { n: 4, title: "Retry interaction", detail: "Streams are single-shot — if a stream body is consumed, the retry policy must skip retry and surface a clear error.", est: "S" },
      { n: 5, title: "Tests + docs", detail: "Cover NDJSON upload, slow consumer, and abort-mid-stream. Add docs page with two examples.", est: "M" },
    ],
    risks: [
      "Browser fetch lacks duplex streams in Safari < 16. Need feature gate + clear error.",
      "AsyncIterable consumers might not propagate cancel(). Wrap in a finalizer.",
    ],
    acceptance: [
      "Uploading a 500MB stream uses < 70MB peak memory.",
      "Aborting mid-stream cancels the underlying source.",
      "Retry policy refuses to retry a consumed stream and emits `streamRetryRefused`.",
    ],
    createdAt: "4 hours ago",
  },
};

// Activity log — chronological events that drive the timeline
const SEED_EVENTS = [
  { t: "5 days ago",    kind: "merge",    actor: "rev-2",     issue: 408, text: "merged PR #584 — query serializer" },
  { t: "3 days ago",    kind: "merge",    actor: "rev-1",     issue: 405, text: "merged PR #581 — drop Node 16" },
  { t: "2 days ago",    kind: "open",     actor: "anya-wu",   issue: 412, text: "opened issue #412" },
  { t: "2 days ago",    kind: "assign",   actor: "scheduler", issue: 412, text: "assigned #412 to Hopper" },
  { t: "1 day ago",     kind: "branch",   actor: "dev-1",     issue: 412, text: "created branch fix/retry-after-honor" },
  { t: "1 day ago",     kind: "commit",   actor: "dev-1",     issue: 412, text: "implement Retry-After parsing (3 commits)" },
  { t: "23 hours ago",  kind: "pr",       actor: "dev-1",     issue: 412, text: "opened PR #588" },
  { t: "22 hours ago",  kind: "ci",       actor: "ci",        issue: 412, text: "CI passed on PR #588 (1m 47s)" },
  { t: "22 hours ago",  kind: "assign",   actor: "scheduler", issue: 412, text: "assigned review to Lovelace" },
  { t: "23 minutes ago",kind: "review",   actor: "rev-1",     issue: 412, text: "requested changes on PR #588 (2 inline comments)" },
  { t: "1 day ago",     kind: "open",     actor: "marco",     issue: 415, text: "opened issue #415" },
  { t: "20 hours ago",  kind: "assign",   actor: "scheduler", issue: 415, text: "assigned #415 to Turing" },
  { t: "18 hours ago",  kind: "branch",   actor: "dev-2",     issue: 415, text: "created branch feat/request-timeout" },
  { t: "12 hours ago",  kind: "commit",   actor: "dev-2",     issue: 415, text: "wire AbortController through request config" },
];

const SEED_CONFIG = {
  github: {
    repo: "fetchwave-labs/fetchwave",
    token: "ghp_•••••••••••••••••••••••••••••",
    webhook: "https://orchestra.local/hook/gh",
  },
  policy: {
    maxConcurrentDevAgents: 2,
    maxConcurrentReviewAgents: 2,
    autoMergeOnApprove: true,
    requireGreenCI: true,
    requireTwoApprovals: false,
    branchPrefix: "agent/",
  },
  triggers: {
    onIssueLabel: ["agent-ready"],
    skipLabels: ["needs-design", "blocked"],
    workingHours: "Always (24/7)",
  },
  notifications: {
    slack: "#orchestra-feed",
    email: "off",
  },
};

const PIPELINE_STAGES = [
  { id: "brainstorm", label: "Brainstorm", hint: "Chat with PM to refine" },
  { id: "plan",       label: "Plan",       hint: "Architect drafts the spec" },
  { id: "queued",     label: "Queued",     hint: "Waiting for an agent" },
  { id: "dev",        label: "Dev",        hint: "Writing code" },
  { id: "review",     label: "Review",     hint: "Reading the PR" },
  { id: "fixing",     label: "Fixing",     hint: "Addressing comments" },
  { id: "merged",     label: "Merged",     hint: "Shipped to main" },
];

window.OrchestraData = {
  SEED_PROJECT,
  SEED_AGENTS,
  SEED_ISSUES,
  SEED_DIFF,
  SEED_INLINE_COMMENTS,
  SEED_REVIEW_SUMMARY,
  SEED_EVENTS,
  SEED_CONFIG,
  SEED_BRAINSTORMS,
  SEED_PLANS,
  PIPELINE_STAGES,
};

// ─────────────────────────────────────────────────────────────────
// Multi-project layer — each project has its own issues, agents
// config, pipeline state, and pull-request data.
// ─────────────────────────────────────────────────────────────────

const SEED_PROJECTS = [
  {
    id: "fetchwave",
    name: "fetchwave",
    org: "fetchwave-labs",
    repo: "fetchwave-labs/fetchwave",
    description: "Typed, retry-aware HTTP client for TypeScript with first-class observability.",
    language: "TypeScript",
    defaultBranch: "main",
    stars: 2841,
    contributors: 38,
    openIssues: 14,
    openPRs: 3,
    ciStatus: "passing",
    color: "oklch(58% 0.18 268)",
    glyph: "F",
    enabledAgents: ["scheduler", "pm-1", "arch-1", "dev-1", "dev-2", "rev-1", "rev-2"],
    issues: SEED_ISSUES,
    diff: SEED_DIFF,
    inlineComments: SEED_INLINE_COMMENTS,
    reviewSummary: SEED_REVIEW_SUMMARY,
    events: SEED_EVENTS,
    config: SEED_CONFIG,
    metrics: { mergedThisWeek: 7, avgCycleHours: 4.2, reviewIterations: 1.3 },
  },
  {
    id: "lumen-cli",
    name: "lumen-cli",
    org: "lumen-tools",
    repo: "lumen-tools/lumen-cli",
    description: "Fast, scriptable CLI for managing cloud workloads — written in Go.",
    language: "Go",
    defaultBranch: "main",
    stars: 1124,
    contributors: 19,
    openIssues: 8,
    openPRs: 2,
    ciStatus: "passing",
    color: "oklch(62% 0.16 145)",
    glyph: "L",
    enabledAgents: ["scheduler", "pm-1", "arch-1", "dev-1", "rev-2"],
    metrics: { mergedThisWeek: 4, avgCycleHours: 5.8, reviewIterations: 1.6 },
    issues: [
      { number: 233, title: "Support YAML output for `lumen ps`", labels: ["feature", "p2"], author: "kade-roy", body: "Add `--output yaml` flag mirroring the existing `--output json` support.", status: "dev", assignee: "dev-1", reviewer: null, pr: 401, branch: "feat/yaml-output", filesChanged: 2, additions: 56, deletions: 4, createdAt: "1 day ago" },
      { number: 235, title: "`lumen logs --follow` drops connection after 5min", labels: ["bug", "p1"], author: "ines-park", body: "Long-running follow streams disconnect at the 5-minute mark on AWS load balancers. Need keepalive frames.", status: "queued", assignee: null, reviewer: null, pr: null, createdAt: "9 hours ago" },
      { number: 237, title: "Cache resolved profile credentials per session", labels: ["perf", "p3"], author: "olu-bankole", body: "We re-resolve credentials on every command. Cache them per shell session for the duration of validity.", status: "queued", assignee: null, reviewer: null, pr: null, createdAt: "4 hours ago" },
      { number: 230, title: "Bump dependencies for Go 1.22", labels: ["chore"], author: "kade-roy", body: "Update go.mod and clean up deprecated stdlib calls.", status: "merged", assignee: "dev-1", reviewer: "rev-2", pr: 396, mergedAt: "yesterday", createdAt: "3 days ago", filesChanged: 8, additions: 22, deletions: 19 },
    ],
    diff: SEED_DIFF,
    inlineComments: [],
    reviewSummary: { author: "rev-2", state: "approved", body: "Looks clean. Tests cover the new flag end-to-end. Approving.", postedAt: "2 hours ago" },
    events: [
      { t: "yesterday", kind: "merge", actor: "rev-2", issue: 230, text: "merged PR #396 — Go 1.22 bump" },
      { t: "1 day ago", kind: "open", actor: "kade-roy", issue: 233, text: "opened issue #233" },
      { t: "20 hours ago", kind: "assign", actor: "scheduler", issue: 233, text: "assigned #233 to Hopper" },
      { t: "12 hours ago", kind: "branch", actor: "dev-1", issue: 233, text: "created branch feat/yaml-output" },
      { t: "9 hours ago", kind: "open", actor: "ines-park", issue: 235, text: "opened issue #235" },
      { t: "4 hours ago", kind: "open", actor: "olu-bankole", issue: 237, text: "opened issue #237" },
    ],
    config: { ...SEED_CONFIG, github: { ...SEED_CONFIG.github, repo: "lumen-tools/lumen-cli" } },
  },
  {
    id: "harbor-ui",
    name: "harbor-ui",
    org: "harbor-design",
    repo: "harbor-design/harbor-ui",
    description: "Accessible React component library — buttons, forms, modals, and more.",
    language: "TypeScript",
    defaultBranch: "trunk",
    stars: 4920,
    contributors: 67,
    openIssues: 22,
    openPRs: 5,
    ciStatus: "failing",
    color: "oklch(64% 0.16 25)",
    glyph: "H",
    enabledAgents: ["scheduler", "pm-1", "arch-1", "dev-1", "dev-2", "rev-1"],
    metrics: { mergedThisWeek: 12, avgCycleHours: 3.1, reviewIterations: 1.8 },
    issues: [
      { number: 1108, title: "Modal focus trap leaks to background on Esc", labels: ["bug", "a11y", "p1"], author: "renee-cho", body: "Pressing Esc closes the modal but focus jumps to <body> instead of the trigger element.", status: "review", assignee: "dev-2", reviewer: "rev-1", pr: 1240, branch: "fix/modal-focus-restore", filesChanged: 3, additions: 41, deletions: 8, createdAt: "2 days ago" },
      { number: 1112, title: "Add `<Tooltip placement>` prop", labels: ["feature", "api", "p2"], author: "diego-vargas", body: "Currently tooltips always render below. Add placement: 'top' | 'right' | 'bottom' | 'left'.", status: "fixing", assignee: "dev-1", reviewer: "rev-1", pr: 1244, branch: "feat/tooltip-placement", filesChanged: 4, additions: 88, deletions: 12, createdAt: "1 day ago" },
      { number: 1115, title: "Form validation error messages aren't read by VoiceOver", labels: ["bug", "a11y", "p1"], author: "renee-cho", body: "Errors lack aria-live, so screen readers don't announce them.", status: "queued", assignee: null, reviewer: null, pr: null, createdAt: "6 hours ago" },
      { number: 1117, title: "Bundle size regression in Select component", labels: ["perf", "p2"], author: "diego-vargas", body: "Select grew from 8.2kb to 14.6kb gzipped. Suspect new locale dep.", status: "queued", assignee: null, reviewer: null, pr: null, createdAt: "3 hours ago" },
      { number: 1099, title: "Dark theme tokens for new Banner component", labels: ["chore", "design"], author: "kai-tanaka", body: "Add dark-mode color tokens for the recently-shipped Banner.", status: "merged", assignee: "dev-2", reviewer: "rev-1", pr: 1232, mergedAt: "2 days ago", createdAt: "4 days ago", filesChanged: 2, additions: 18, deletions: 0 },
    ],
    diff: SEED_DIFF,
    inlineComments: [],
    reviewSummary: { author: "rev-1", state: "changes-requested", body: "Restoring focus to the trigger is the right call. One nit on the cleanup path — see inline.", postedAt: "12 minutes ago" },
    events: [
      { t: "2 days ago", kind: "open", actor: "renee-cho", issue: 1108, text: "opened issue #1108" },
      { t: "1 day ago", kind: "pr", actor: "dev-2", issue: 1108, text: "opened PR #1240" },
      { t: "12 minutes ago", kind: "review", actor: "rev-1", issue: 1108, text: "requested changes on PR #1240" },
      { t: "1 day ago", kind: "open", actor: "diego-vargas", issue: 1112, text: "opened issue #1112" },
      { t: "6 hours ago", kind: "commit", actor: "dev-1", issue: 1112, text: "wire placement prop through Popper" },
      { t: "2 hours ago", kind: "review", actor: "rev-1", issue: 1112, text: "requested changes on PR #1244" },
      { t: "3 hours ago", kind: "open", actor: "diego-vargas", issue: 1117, text: "opened issue #1117" },
      { t: "2 days ago", kind: "merge", actor: "rev-1", issue: 1099, text: "merged PR #1232 — Banner dark tokens" },
    ],
    config: { ...SEED_CONFIG, github: { ...SEED_CONFIG.github, repo: "harbor-design/harbor-ui" }, policy: { ...SEED_CONFIG.policy, requireTwoApprovals: true } },
  },
];

window.OrchestraData.SEED_PROJECTS = SEED_PROJECTS;

// ─────────────────────────────────────────────────────────────────
// Skills — reusable capability bundles agents can equip.
// Each skill belongs to a tool/runtime (claude, codex, opencode, etc.)
// and exposes a set of operations (read_repo, write_pr, run_tests…).
// ─────────────────────────────────────────────────────────────────

const SEED_TOOLS = [
  { id: "claude",     name: "Claude Code",   vendor: "Anthropic",   color: "oklch(64% 0.16 35)",  glyph: "Cc", installed: true,  version: "1.8.2",  binary: "/usr/local/bin/claude",          model: "claude-sonnet-4.5",   lastUsed: "2m ago",   homepage: "https://claude.com/code",          description: "Anthropic's coding agent with deep tool use. Default for review summaries and architecture critique." },
  { id: "superpowers",name: "Superpowers",   vendor: "Anthropic",   color: "oklch(66% 0.15 60)",  glyph: "Sp", installed: true,  version: "0.4.1",  binary: "claude-superpowers",             model: "claude-sonnet-4.5",   lastUsed: "14m ago",  homepage: "https://github.com/anthropics/superpowers", description: "Skills bundle layered on Claude Code — brainstorm partner, plan writer, user-research probe." },
  { id: "codex",      name: "Codex CLI",     vendor: "OpenAI",      color: "oklch(60% 0.14 165)", glyph: "Cx", installed: true,  version: "0.21.0", binary: "/usr/local/bin/codex",            model: "gpt-5",               lastUsed: "1h ago",   homepage: "https://github.com/openai/codex",   description: "OpenAI's open-source coding agent. Used for refactor and fix-it skills." },
  { id: "opencode",   name: "OpenCode",      vendor: "Open source", color: "oklch(58% 0.18 268)", glyph: "Oc", installed: true,  version: "0.5.3",  binary: "/opt/homebrew/bin/opencode",      model: "claude-sonnet-4.5",   lastUsed: "23m ago",  homepage: "https://opencode.ai",               description: "Terminal-native coding agent supporting multiple model backends." },
  { id: "aider",      name: "Aider",         vendor: "Open source", color: "oklch(62% 0.16 295)", glyph: "Ai", installed: false, version: null,     binary: null,                              model: null,                  lastUsed: null,        homepage: "https://aider.chat",                description: "Pair-programmer in your terminal. Strong at conventional commits and incremental edits." },
  { id: "github",     name: "GitHub CLI",    vendor: "GitHub",      color: "oklch(40% 0.04 270)", glyph: "Gh", installed: true,  version: "2.65.0", binary: "/opt/homebrew/bin/gh",            model: null,                  lastUsed: "5m ago",   homepage: "https://cli.github.com",            description: "PR + issue operator. Authentication via gh auth login." },
];

// Potts skills — Potts is the source of truth. Each skill is authored once
// here, then can be installed into one or more external tools (Claude Code,
// Codex, OpenCode, Aider, etc). `source` is "builtin" (ships with Potts) or
// "custom" (user-authored, overrides a builtin if `replaces` is set).
const SEED_SKILLS = [
  { id: "skill-repo-explore",   name: "Repo Explorer",        category: "Read",   source: "builtin", version: "1.4.0", author: "Potts", ops: ["read_files", "grep", "list_dirs"], description: "Walks the repo, summarises structure, locates relevant files for an issue.", risk: "low", body: "# Repo Explorer\n\nWalk an unfamiliar repo and produce a structured map.\n\n## When to use\n- The user asks about a codebase you haven't seen.\n- An issue references files but doesn't list them all.\n- You need to locate the \"right\" file before editing.\n\n## Procedure\n1. `list_dirs` at root — note language, framework, build files.\n2. Read the README and any `docs/` index.\n3. `grep` for symbols mentioned in the task.\n4. Open the 3–5 most relevant files in full; skim the rest.\n5. Write a 6–10 line summary: entry points, key modules, where state lives.\n\n## Output\nA markdown brief with:\n- One-line description of the repo\n- Module map (bullet list)\n- Files to edit for the current task, with reasoning\n",  installedIn: ["claude", "codex", "opencode"] },
  { id: "skill-tdd",            name: "Test-Driven Patch",    category: "Write",  source: "builtin", version: "1.2.1", author: "Potts", ops: ["write_test", "run_test", "edit_file"], description: "Writes a failing test, then implements the minimum diff to pass it.", risk: "low", body: "# Test-Driven Patch\n\nWrite a failing test first, then the minimum implementation that turns it green.\n\n## Steps\n1. Read the failing behaviour or feature spec.\n2. Locate the nearest test file; if none, create one alongside the source.\n3. Write ONE test that captures the desired behaviour. Run it — confirm it fails for the *right* reason.\n4. Implement the smallest diff that passes.\n5. Run the full suite. If anything else breaks, stop and reassess.\n\n## Don'ts\n- Don't write multiple tests up front.\n- Don't refactor in the same patch.\n- Don't suppress failures by editing assertions.\n",  installedIn: ["claude", "codex"] },
  { id: "skill-refactor",       name: "Refactor Pass",        category: "Write",  source: "builtin", version: "0.9.3", author: "Potts", ops: ["edit_file", "rename_symbol"], description: "Performs targeted refactors with type-aware renames.", risk: "med", body: "# Refactor Pass\n\nTargeted, type-aware refactors with no behaviour change.\n\n## Allowed\n- Rename symbols (LSP-aware)\n- Extract function / extract module\n- Inline trivial wrapper\n- Reorder parameters with call-site rewrite\n\n## Forbidden\n- Logic changes\n- Adding features\n- Touching tests except to update names\n",  installedIn: ["codex"] },
  { id: "skill-fixit",          name: "Fix-It",               category: "Write",  source: "builtin", version: "1.0.2", author: "Potts", ops: ["edit_file", "run_test"], description: "Reads stack traces and proposes minimal patches.", risk: "med", body: "# Fix-It\n\nRead a stack trace, propose the minimum patch.\n\n## Procedure\n1. Identify the throw site from the trace.\n2. Read 50 lines of context around it.\n3. Form a hypothesis. Check it with a quick `grep` or `run_test`.\n4. Apply the smallest fix. Add a regression test if cheap.\n",  installedIn: ["claude", "codex", "aider"] },
  { id: "skill-diff-review",    name: "Diff Reviewer",        category: "Review", source: "builtin", version: "2.1.0", author: "Potts", ops: ["read_diff", "post_comment"], description: "Reads a PR diff and posts inline review comments.", risk: "low", body: "# Diff Reviewer\n\nRead a PR diff, post inline comments where they help.\n\n## Comment when\n- A change introduces a bug or regression\n- A test is missing for a non-trivial branch\n- The diff contradicts a stated invariant elsewhere\n- Naming is actively misleading\n\n## Don't comment when\n- It's stylistic preference\n- The author already noted the limitation in the PR body\n- You'd just be summarising what the diff does\n\nKeep comments short. One concrete suggestion per comment.\n",  installedIn: ["claude", "opencode"] },
  { id: "skill-review-summary", name: "Review Summary",       category: "Review", source: "builtin", version: "1.1.0", author: "Potts", ops: ["read_diff", "post_comment"], description: "Produces a structured review summary with risk callouts.", risk: "low", body: "# Review Summary\n\nProduce a structured top-level review.\n\n## Sections\n- **Verdict** — approve / request changes / comment\n- **What's good** — 1–3 bullets\n- **Risks** — 1–3 bullets, ranked\n- **Required before merge** — checklist, or \"none\"\n",  installedIn: ["claude", "opencode"] },
  { id: "skill-aider-edits",    name: "Aider Edits",          category: "Write",  source: "builtin", version: "0.7.0", author: "Potts", ops: ["edit_file", "git_commit"], description: "Applies targeted edits with conventional commits.", risk: "med", body: "# Aider Edits\n\nApply edits with conventional commits.\n\n```\n<type>(<scope>): <subject>\n\n<body>\n```\n\nTypes: feat, fix, refactor, test, chore, docs.\nOne logical change per commit.\n",  installedIn: ["aider"] },
  { id: "skill-pr-operator",    name: "PR Operator",          category: "Ops",    source: "builtin", version: "1.5.0", author: "Potts", ops: ["open_pr", "merge_pr", "comment_pr", "label"], description: "Opens, comments on, labels, and merges PRs via gh CLI.", risk: "high", body: "# PR Operator\n\nOpen, label, comment on, and merge PRs.\n\n## Authority\n- Open: yes, freely\n- Label / comment: yes, freely\n- Merge: only when CI is green AND at least one human approval is recorded\n\n## Merge strategy\nSquash by default. Use the PR title as the squash subject.\n", installedIn: ["claude", "codex", "opencode", "aider"] },
  { id: "skill-issue-triage",   name: "Issue Triage",         category: "Ops",    source: "builtin", version: "1.0.0", author: "Potts", ops: ["list_issues", "label", "assign"], description: "Triages incoming issues — labels and assigns.", risk: "low", body: "# Issue Triage\n\nLabel and assign incoming issues.\n\n## Labels\n- `bug` — reproducible defect\n- `feat` — new capability\n- `q` — question, not actionable\n- `needs-repro` — bug-shaped but unconfirmed\n\n## Assignment\nMatch against `CODEOWNERS`. If multiple owners, pick the one with fewest open issues.\n",  installedIn: ["claude"] },
  { id: "skill-arch-critic",    name: "Architecture Critic",  category: "Review", source: "builtin", version: "0.8.1", author: "Potts", ops: ["read_files", "post_comment"], description: "High-level review focused on abstractions and module boundaries.", risk: "low", body: "# Architecture Critic\n\nHigh-level review of abstractions and module boundaries.\n\n## Look for\n- Cross-module reach-throughs\n- Domain logic leaking into transport / UI layers\n- Premature abstraction (single-caller interfaces)\n- Hidden coupling via shared mutable state\n\nFrame feedback as questions the author can answer, not edicts.\n",  installedIn: ["claude"] },
  { id: "skill-brainstorm",     name: "Brainstorm Partner",   category: "Plan",   source: "builtin", version: "1.3.0", author: "Potts", ops: ["chat", "ask_clarifying", "summarize"], description: "Talks an idea through with the user — asks the questions a senior PM would, then writes up a refined brief.", risk: "low", body: "# Brainstorm Partner\n\nTalk an idea through. Ask questions a senior PM would.\n\n## Opening moves\n- Who exactly is this for?\n- What does success look like in 3 months?\n- What's the cheapest version that would still ship?\n- What are we explicitly NOT doing?\n\n## Closing\nWrite up a refined brief: one paragraph, then a 5-bullet scope list.\n", installedIn: ["claude", "opencode"] },
  { id: "skill-user-research",  name: "User-Research Probe",  category: "Plan",   source: "builtin", version: "0.6.0", author: "Potts", ops: ["chat", "draft_questions"], description: "Surfaces unknowns about users, edge cases, and success criteria before code is written.", risk: "low", body: "# User-Research Probe\n\nSurface unknowns before code is written.\n\n## Questions to answer\n1. Who is the user, concretely? (Role, context, frequency.)\n2. What do they do today instead?\n3. What would make them stop using it?\n4. What's the smallest test that would prove value?\n", installedIn: ["claude"] },
  { id: "skill-plan-writer",    name: "Plan Writer",          category: "Plan",   source: "builtin", version: "1.0.0", author: "Potts", ops: ["read_files", "write_plan", "estimate"], description: "Reads the repo and the brief, then produces a step-by-step implementation plan with risks and acceptance criteria.", risk: "low", body: "# Plan Writer\n\nRead the repo and the brief, output a step-by-step plan.\n\n## Plan shape\n1. **Context** — 2 sentences.\n2. **Steps** — numbered, each with: file(s) touched, expected diff size, risk.\n3. **Acceptance** — checklist the reviewer can run.\n4. **Out of scope** — explicit list.\n\nKeep total length under one screen.\n", installedIn: ["claude", "opencode"] },
  // One example custom skill that overrides a builtin
  { id: "skill-custom-review",  name: "Strict Review (custom)", category: "Review", source: "custom", version: "0.2.0", author: "you", replaces: "skill-diff-review", ops: ["read_diff", "post_comment", "block_merge"], description: "Internal team's stricter review pass — flags missing tests as blocking, not advisory.", risk: "low", body: "# Strict Review (custom)\n\nOur team's stricter review pass.\n\n## Hard requirements (block merge)\n- Every new function has a test\n- No `console.log` / `println!` left in\n- Public APIs have docstrings\n- Migrations include a down-migration\n\nIf any of these are missing, post **request changes** with a checklist.\n", installedIn: ["claude"] },
];

// Available external tools that skills can be installed into
const SEED_TOOLS_REGISTRY = window.OrchestraData.SEED_TOOLS;


// Default skill assignments per agent
const SEED_AGENT_SKILLS = {
  "scheduler": ["skill-issue-triage"],
  "pm-1":      ["skill-brainstorm", "skill-user-research"],
  "arch-1":    ["skill-plan-writer", "skill-repo-explore", "skill-arch-critic"],
  "dev-1":     ["skill-repo-explore", "skill-tdd", "skill-aider-edits", "skill-pr-operator"],
  "dev-2":     ["skill-repo-explore", "skill-fixit", "skill-refactor", "skill-pr-operator"],
  "rev-1":     ["skill-diff-review", "skill-review-summary", "skill-arch-critic"],
  "rev-2":     ["skill-diff-review", "skill-review-summary"],
};

window.OrchestraData.SEED_TOOLS = SEED_TOOLS;
window.OrchestraData.SEED_SKILLS = SEED_SKILLS;
window.OrchestraData.SEED_AGENT_SKILLS = SEED_AGENT_SKILLS;
