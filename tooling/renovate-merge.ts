import { setTimeout } from "node:timers/promises";

// Merges green Renovate PRs one at a time inside the overnight merge window.
// `main` requires up-to-date branches, so after each merge the next PR is
// rebased by Renovate (via its rebase checkbox) and merged once checks pass.

export const mergeWindow = { timeZone: "Europe/Berlin", startHour: 1, endHour: 5 };

const automergeMarker = "**Automerge**: Enabled";
const rebaseUnchecked = "- [ ] <!-- rebase-check -->";
const rebaseChecked = "- [x] <!-- rebase-check -->";

export type CheckState = "SUCCESS" | "PENDING" | "FAILURE" | "ERROR" | "EXPECTED" | "NONE";

export type PullRequest = {
  number: number;
  headRefName: string;
  headSha: string;
  baseRefName: string;
  authorLogin: string;
  isDraft: boolean;
  isCrossRepository: boolean;
  body: string;
  mergeStateStatus: string;
  checkState: CheckState;
};

export type Action =
  | { kind: "merge"; pr: PullRequest }
  | { kind: "request-rebase"; pr: PullRequest }
  | { kind: "wait"; reason: string }
  | { kind: "done"; reason: string };

export function isInMergeWindow(date: Date) {
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: mergeWindow.timeZone,
      hour: "2-digit",
      hourCycle: "h23",
    }).format(date),
  );

  return hour >= mergeWindow.startHour && hour < mergeWindow.endHour;
}

// Only Renovate's own branches whose PR Renovate marks as automerge-eligible.
// Majors, pre-1.0, Docker-variant and vulnerability PRs stay manual.
export function isEligible(pr: PullRequest) {
  return (
    pr.authorLogin === "renovate" &&
    pr.headRefName.startsWith("renovate/") &&
    pr.baseRefName === "main" &&
    !pr.isDraft &&
    !pr.isCrossRepository &&
    pr.body.includes(automergeMarker)
  );
}

const failed = (pr: PullRequest) => pr.checkState === "FAILURE" || pr.checkState === "ERROR";

export function decide(pullRequests: readonly PullRequest[]): Action {
  const candidates = pullRequests.filter(isEligible).toSorted((a, b) => a.number - b.number);

  const ready = candidates.find(
    (pr) => pr.mergeStateStatus === "CLEAN" && pr.checkState === "SUCCESS",
  );

  if (ready) return { kind: "merge", pr: ready };

  const behind = candidates.filter((pr) => pr.mergeStateStatus === "BEHIND" && !failed(pr));

  if (behind.some((pr) => pr.body.includes(rebaseChecked))) {
    return { kind: "wait", reason: "Renovate rebase requested" };
  }

  // Checks still running, or GitHub still computing mergeability.
  const pending = candidates.filter(
    (pr) =>
      !failed(pr) &&
      pr.mergeStateStatus !== "BEHIND" &&
      pr.mergeStateStatus !== "DIRTY" &&
      (pr.checkState !== "SUCCESS" || pr.mergeStateStatus === "UNKNOWN"),
  );

  if (pending.length > 0) {
    return {
      kind: "wait",
      reason: `checks pending on #${pending.map((pr) => pr.number).join(", #")}`,
    };
  }

  const next = behind[0];

  if (next) return { kind: "request-rebase", pr: next };

  return { kind: "done", reason: "no green Renovate PR to merge" };
}

export function withRebaseRequested(body: string) {
  return body.replace(rebaseUnchecked, rebaseChecked);
}

export type GitHub = {
  listPullRequests: () => Promise<PullRequest[]>;
  merge: (pr: PullRequest) => Promise<void>;
  updateBody: (pr: PullRequest, body: string) => Promise<void>;
};

export type RunDependencies = {
  github: GitHub;
  now: () => Date;
  sleep: (milliseconds: number) => Promise<unknown>;
  log: (message: string) => void;
  pollMilliseconds: number;
  maxRunMilliseconds: number;
};

export async function run(deps: RunDependencies) {
  const { github, now, sleep, log } = deps;
  const deadline = now().getTime() + deps.maxRunMilliseconds;

  while (true) {
    if (!isInMergeWindow(now())) return log("Outside the merge window.");

    if (now().getTime() >= deadline) return log("Run time limit reached; the next run continues.");

    const action = decide(await github.listPullRequests());

    switch (action.kind) {
      case "done":
        return log(`Done: ${action.reason}.`);
      case "merge":
        try {
          await github.merge(action.pr);
          log(`Merged #${action.pr.number} (${action.pr.headRefName}).`);
        } catch (error) {
          log(`Could not merge #${action.pr.number}: ${String(error)}`);
        }

        break;
      case "request-rebase":
        await github.updateBody(action.pr, withRebaseRequested(action.pr.body));
        log(`Requested a Renovate rebase of #${action.pr.number}.`);
        break;
      case "wait":
        log(`Waiting: ${action.reason}.`);
        break;
    }

    await sleep(deps.pollMilliseconds);
  }
}

const checkStates: readonly CheckState[] = ["SUCCESS", "PENDING", "FAILURE", "ERROR", "EXPECTED"];

function isCheckState(value: unknown): value is CheckState {
  return checkStates.some((state) => state === value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function record(value: unknown, path: string) {
  if (!isRecord(value)) throw new Error(`Expected object at ${path}`);

  return value;
}

function text(object: Record<string, unknown>, key: string) {
  const value = object[key];

  if (typeof value !== "string") throw new Error(`Expected string at ${key}`);

  return value;
}

function flag(object: Record<string, unknown>, key: string) {
  const value = object[key];

  if (typeof value !== "boolean") throw new Error(`Expected boolean at ${key}`);

  return value;
}

function checkStateOf(pr: Record<string, unknown>): CheckState {
  const commits = record(pr.commits, "commits").nodes;
  const lastCommit: unknown = Array.isArray(commits) ? commits[0] : undefined;

  if (!isRecord(lastCommit)) return "NONE";

  const rollup = record(lastCommit.commit, "commit").statusCheckRollup;

  return isRecord(rollup) && isCheckState(rollup.state) ? rollup.state : "NONE";
}

function parsePullRequest(node: unknown): PullRequest {
  const pr = record(node, "pullRequest");
  const number = pr.number;

  if (typeof number !== "number") throw new Error("Expected number at number");

  return {
    number,
    headRefName: text(pr, "headRefName"),
    headSha: text(pr, "headRefOid"),
    baseRefName: text(pr, "baseRefName"),
    authorLogin: isRecord(pr.author) && typeof pr.author.login === "string" ? pr.author.login : "",
    isDraft: flag(pr, "isDraft"),
    isCrossRepository: flag(pr, "isCrossRepository"),
    body: text(pr, "body"),
    mergeStateStatus: text(pr, "mergeStateStatus"),
    checkState: checkStateOf(pr),
  };
}

export function parsePullRequests(response: unknown): PullRequest[] {
  const data = record(record(response, "response").data, "data");
  const nodes = record(record(data.repository, "repository").pullRequests, "pullRequests").nodes;

  if (!Array.isArray(nodes)) throw new Error("Expected pull request nodes");

  return nodes.map((node: unknown) => parsePullRequest(node));
}

const pullRequestQuery = `query($owner: String!, $name: String!) {
  repository(owner: $owner, name: $name) {
    pullRequests(states: OPEN, first: 50, orderBy: { field: CREATED_AT, direction: ASC }) {
      nodes {
        number headRefName headRefOid baseRefName isDraft isCrossRepository body mergeStateStatus
        author { login }
        commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }
      }
    }
  }
}`;

export type Fetch = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string },
) => Promise<Response>;

export function createGitHub(options: { token: string; repository: string; fetch: Fetch }): GitHub {
  const [owner, name] = options.repository.split("/");

  const headers = {
    authorization: `Bearer ${options.token}`,
    accept: "application/vnd.github.merge-info-preview+json",
    "x-github-api-version": "2022-11-28",
  };

  async function request(method: string, path: string, body: unknown) {
    const response = await options.fetch(`https://api.github.com${path}`, {
      method,
      headers,
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      throw new Error(`${method} ${path}: ${response.status} ${await response.text()}`);
    }

    const json: unknown = await response.json();

    return json;
  }

  return {
    listPullRequests: async () => {
      const response = await request("POST", "/graphql", {
        query: pullRequestQuery,
        variables: { owner, name },
      });

      const errors = record(response, "response").errors;

      if (Array.isArray(errors)) throw new Error(`GraphQL errors: ${JSON.stringify(errors)}`);

      return parsePullRequests(response);
    },
    merge: async (pr) => {
      await request("PUT", `/repos/${owner}/${name}/pulls/${pr.number}/merge`, {
        merge_method: "squash",
        sha: pr.headSha,
      });
    },
    updateBody: async (pr, body) => {
      await request("PATCH", `/repos/${owner}/${name}/pulls/${pr.number}`, { body });
    },
  };
}

export function runFromEnvironment(
  environment: Record<string, string | undefined>,
  now: () => Date = () => new Date(),
) {
  const token = environment.GITHUB_TOKEN;
  const repository = environment.GITHUB_REPOSITORY;

  if (!token || !repository) throw new Error("GITHUB_TOKEN and GITHUB_REPOSITORY are required");

  return run({
    github: createGitHub({ token, repository, fetch: globalThis.fetch }),
    now,
    sleep: (milliseconds) => setTimeout(milliseconds),
    log: (message) => console.log(message),
    pollMilliseconds: 60_000,
    maxRunMilliseconds: 50 * 60_000,
  });
}
