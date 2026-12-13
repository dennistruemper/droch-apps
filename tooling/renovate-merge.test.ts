import { describe, expect, it, vi } from "vitest";
import {
  createGitHub,
  decide,
  isInMergeWindow,
  parsePullRequests,
  run,
  runFromEnvironment,
  type Fetch,
  type GitHub,
  type PullRequest,
} from "./renovate-merge.ts";

const automergeBody =
  "🚦 **Automerge**: Enabled.\n\n - [ ] <!-- rebase-check -->If you want to rebase/retry this PR, check this box";

function pr(number: number, overrides: Partial<PullRequest> = {}): PullRequest {
  return {
    number,
    headRefName: `renovate/dep-${number}`,
    headSha: `sha-${number}`,
    baseRefName: "main",
    authorLogin: "renovate",
    isDraft: false,
    isCrossRepository: false,
    body: automergeBody,
    mergeStateStatus: "CLEAN",
    checkState: "SUCCESS",
    ...overrides,
  };
}

describe("merge window", () => {
  it("covers 01:00–04:59 Europe/Berlin in winter and summer time", () => {
    expect(isInMergeWindow(new Date("2026-12-13T00:00:00Z"))).toBe(true); // 01:00 CET
    expect(isInMergeWindow(new Date("2026-12-13T03:59:00Z"))).toBe(true); // 04:59 CET
    expect(isInMergeWindow(new Date("2026-12-13T04:00:00Z"))).toBe(false); // 05:00 CET
    expect(isInMergeWindow(new Date("2026-12-12T23:59:00Z"))).toBe(false); // 00:59 CET
    expect(isInMergeWindow(new Date("2026-07-01T23:00:00Z"))).toBe(true); // 01:00 CEST
    expect(isInMergeWindow(new Date("2026-07-02T03:00:00Z"))).toBe(false); // 05:00 CEST
  });
});

describe("choosing the next step", () => {
  it("merges the oldest green, up-to-date PR", () => {
    expect(decide([pr(9), pr(4)])).toMatchObject({ kind: "merge", pr: { number: 4 } });
  });

  it("never merges PRs that Renovate leaves manual or that are not Renovate's", () => {
    const manual = [
      pr(1, { body: "🚦 **Automerge**: Disabled by config." }),
      pr(2, { authorLogin: "someone" }),
      pr(3, { headRefName: "feature/renovate" }),
      pr(4, { isDraft: true }),
      pr(5, { isCrossRepository: true }),
      pr(6, { baseRefName: "release" }),
      pr(7, { checkState: "FAILURE", mergeStateStatus: "UNSTABLE" }),
    ];

    expect(decide(manual)).toEqual({ kind: "done", reason: "no green Renovate PR to merge" });
  });

  it("lets running checks finish before rebasing another branch", () => {
    const action = decide([
      pr(1, { mergeStateStatus: "BEHIND" }),
      pr(2, { mergeStateStatus: "BLOCKED", checkState: "PENDING" }),
    ]);

    expect(action).toEqual({ kind: "wait", reason: "checks pending on #2" });
  });

  it("requests one rebase at a time and waits for Renovate to act", () => {
    const behind = [pr(3, { mergeStateStatus: "BEHIND" }), pr(5, { mergeStateStatus: "BEHIND" })];
    expect(decide(behind)).toMatchObject({ kind: "request-rebase", pr: { number: 3 } });

    const requested = [
      pr(3, { mergeStateStatus: "BEHIND", body: automergeBody.replace("[ ]", "[x]") }),
      behind[1]!,
    ];

    expect(decide(requested)).toEqual({ kind: "wait", reason: "Renovate rebase requested" });
  });

  it("does not rebase failed or conflicting branches", () => {
    const action = decide([
      pr(1, { mergeStateStatus: "BEHIND", checkState: "FAILURE" }),
      pr(2, { mergeStateStatus: "DIRTY", checkState: "PENDING" }),
      pr(3, { mergeStateStatus: "BLOCKED", checkState: "SUCCESS" }),
    ]);

    expect(action.kind).toBe("done");
  });

  it("waits while GitHub computes mergeability", () => {
    expect(decide([pr(1, { mergeStateStatus: "UNKNOWN" })]).kind).toBe("wait");
  });
});

function fakeGitHub(states: PullRequest[][], options: { failMerge?: boolean } = {}) {
  const calls: string[] = [];
  let index = 0;

  const github: GitHub = {
    async listPullRequests() {
      return states[Math.min(index++, states.length - 1)]!;
    },
    async merge(pr) {
      calls.push(`merge #${pr.number} ${pr.headSha}`);

      if (options.failMerge) throw new Error("405 not mergeable");
    },
    async updateBody(pr, body) {
      calls.push(
        `body #${pr.number} ${body.includes("- [x] <!-- rebase-check -->") ? "rebase" : "?"}`,
      );
    },
  };

  return { github, calls };
}

function runWith(github: GitHub, start = "2026-12-13T00:10:00Z", maxRunMilliseconds = 3_600_000) {
  let time = new Date(start).getTime();
  const logs: string[] = [];

  return run({
    github,
    now: () => new Date(time),
    sleep: async (milliseconds) => {
      time += milliseconds;
    },
    log: (message) => logs.push(message),
    pollMilliseconds: 60_000,
    maxRunMilliseconds,
  }).then(() => logs);
}

describe("merge run", () => {
  it("merges several updates in one night, one commit each", async () => {
    const { github, calls } = fakeGitHub([
      [pr(1), pr(2, { mergeStateStatus: "BEHIND" })],
      [pr(2, { mergeStateStatus: "BEHIND" })],
      [pr(2, { mergeStateStatus: "BEHIND", body: automergeBody.replace("[ ]", "[x]") })],
      [pr(2, { mergeStateStatus: "BLOCKED", checkState: "PENDING", headSha: "rebased" })],
      [pr(2, { headSha: "rebased" })],
      [],
    ]);

    const logs = await runWith(github);

    expect(calls).toEqual(["merge #1 sha-1", "body #2 rebase", "merge #2 rebased"]);
    expect(logs.at(-1)).toBe("Done: no green Renovate PR to merge.");
  });

  it("keeps going after a failed merge and stops at the run limit", async () => {
    const { github, calls } = fakeGitHub([[pr(1)]], { failMerge: true });

    const logs = await runWith(github, "2026-12-13T00:10:00Z", 120_000);

    expect(calls).toEqual(["merge #1 sha-1", "merge #1 sha-1"]);
    expect(logs).toContain("Could not merge #1: Error: 405 not mergeable");
    expect(logs.at(-1)).toBe("Run time limit reached; the next run continues.");
  });

  it("does nothing outside the window", async () => {
    const { github, calls } = fakeGitHub([[pr(1)]]);
    expect(await runWith(github, "2026-12-13T12:00:00Z")).toEqual(["Outside the merge window."]);
    expect(calls).toEqual([]);
  });

  it("stops when the window closes while waiting", async () => {
    const { github } = fakeGitHub([
      [pr(1, { mergeStateStatus: "BLOCKED", checkState: "PENDING" })],
    ]);

    const logs = await runWith(github, "2026-12-13T03:58:00Z");
    expect(logs.at(-1)).toBe("Outside the merge window.");
  });
});

const node = {
  number: 7,
  headRefName: "renovate/tsx-4.x",
  headRefOid: "abc",
  baseRefName: "main",
  isDraft: false,
  isCrossRepository: false,
  body: automergeBody,
  mergeStateStatus: "CLEAN",
  author: { login: "renovate" },
  commits: { nodes: [{ commit: { statusCheckRollup: { state: "SUCCESS" } } }] },
};

const graphResponse = (nodes: unknown) => ({ data: { repository: { pullRequests: { nodes } } } });

describe("GitHub responses", () => {
  it("parses pull requests and tolerates missing authors and rollups", () => {
    const parsed = parsePullRequests(
      graphResponse([
        node,
        {
          ...node,
          number: 8,
          author: null,
          commits: { nodes: [{ commit: { statusCheckRollup: null } }] },
        },
        {
          ...node,
          number: 9,
          commits: { nodes: [{ commit: { statusCheckRollup: { state: "WEIRD" } } }] },
        },
      ]),
    );

    expect(parsed[0]).toEqual(pr(7, { headRefName: "renovate/tsx-4.x", headSha: "abc" }));
    expect(parsed[1]).toMatchObject({ authorLogin: "", checkState: "NONE" });
    expect(parsed[2]).toMatchObject({ checkState: "NONE" });
  });

  it("rejects malformed responses", () => {
    expect(() => parsePullRequests({ data: null })).toThrow("Expected object at data");
    expect(() =>
      parsePullRequests({ data: { repository: { pullRequests: { nodes: "nope" } } } }),
    ).toThrow("Expected pull request nodes");
    expect(() => parsePullRequests(graphResponse([{ ...node, number: "7" }]))).toThrow(
      "Expected number at number",
    );
  });

  it("queries, squash-merges the checked head and edits the body", async () => {
    const requests: { url: string; method: string; body: unknown }[] = [];

    const fetch: Fetch = async (url, init) => {
      const body: unknown = JSON.parse(init.body);

      requests.push({ url, method: init.method, body });

      return new Response(JSON.stringify(url.endsWith("/graphql") ? graphResponse([node]) : {}));
    };

    const github = createGitHub({ token: "t", repository: "owner/repo", fetch });

    const [listed] = await github.listPullRequests();
    await github.merge(listed!);
    await github.updateBody(listed!, "new body");

    expect(requests[0]).toMatchObject({
      url: "https://api.github.com/graphql",
      method: "POST",
      body: { variables: { owner: "owner", name: "repo" } },
    });
    expect(requests[1]).toEqual({
      url: "https://api.github.com/repos/owner/repo/pulls/7/merge",
      method: "PUT",
      body: { merge_method: "squash", sha: "abc" },
    });
    expect(requests[2]).toEqual({
      url: "https://api.github.com/repos/owner/repo/pulls/7",
      method: "PATCH",
      body: { body: "new body" },
    });
  });

  it("surfaces HTTP and GraphQL errors", async () => {
    const failing = createGitHub({
      token: "t",
      repository: "owner/repo",
      fetch: async () => new Response("nope", { status: 405 }),
    });

    await expect(failing.merge(pr(1))).rejects.toThrow(
      "PUT /repos/owner/repo/pulls/1/merge: 405 nope",
    );

    const graphErrors = createGitHub({
      token: "t",
      repository: "owner/repo",
      fetch: async () => new Response(JSON.stringify({ errors: [{ message: "bad" }] })),
    });

    await expect(graphErrors.listPullRequests()).rejects.toThrow(
      'GraphQL errors: [{"message":"bad"}]',
    );
  });
});

describe("environment entry point", () => {
  it("requires the workflow token and repository", () => {
    expect(() => runFromEnvironment({ GITHUB_REPOSITORY: "owner/repo" })).toThrow(
      "GITHUB_TOKEN and GITHUB_REPOSITORY are required",
    );
  });

  it("exits without calling GitHub outside the window", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const fetch = vi.spyOn(globalThis, "fetch");

    try {
      await runFromEnvironment(
        { GITHUB_TOKEN: "t", GITHUB_REPOSITORY: "owner/repo" },
        () => new Date("2026-12-13T12:00:00Z"),
      );
      expect(log).toHaveBeenCalledWith("Outside the merge window.");
      expect(fetch).not.toHaveBeenCalled();
    } finally {
      log.mockRestore();
      fetch.mockRestore();
    }
  });
});
