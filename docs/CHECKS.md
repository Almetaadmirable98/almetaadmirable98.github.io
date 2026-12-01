# Verification records

The [Chinese records](../checks/) and [English records](../checks/en/) are complete static HTML pages. Each card identifies the public repository, the exact commit observed on `main`, observation time in UTC, product checks, GitHub Pages deployment and the demo root’s HTTP response. The commit, workflow definition, individual run attempts, hosted jobs and relevant project evidence each have direct links. Where available, the history lists runs for up to two additional distinct product commits.

## Interpreting a card

| Observation | What the page displays |
| --- | --- |
| Successful product run for the recorded main commit | A pass only when that run completed successfully and its complete list of returned jobs also completed successfully. |
| Green run for another commit or a pull request | Other-commit status for a different main commit; pull-request runs are excluded. |
| Failed, cancelled, unfinished, skipped or unreadable checks | Separate outcomes. A partially retrieved job list cannot produce a verified pass. Jobs omitted by a workflow have no inferred result. |
| Pages built for the same commit | The GitHub-managed Pages workflow is checked separately. A recorded deploy success also requires its successful `deploy` job. |
| Live demo returns HTTP 200 | The repository’s Pages root answered an unauthenticated HEAD request at the stated observation. The HTTP response alone does not test a tool’s interactions or identify the bytes of a commit. |

The saved [JSON snapshot](../checks/snapshot.json) records observations at different times across repositories. Each card retains its own timestamp. A green record for a particular archived commit remains historical when the branch advances. With JavaScript enabled, cards older than 24 hours are also marked as archived. An individual workflow can only cover the cases it actually exercised.

## Sources and refresh

The project list comes from `data/projects.mjs`. Configured filenames in `checks/model.mjs` identify the normal product verification workflow for each repository. The records use these public endpoints without cookies, tokens, private APIs or a proxy:

- `GET /repos/TTKK-TK/{repo}/commits/main` reads the current branch tip and commit timestamp.
- `GET /repos/TTKK-TK/{repo}/actions/runs?branch=main&per_page=40` looks at the latest 40 main-branch runs. Product workflows are limited to pushes and manual dispatches. Pages is selected by its GitHub-managed path and dynamic event. If that window does not identify a matching run, the page reports missing or different-commit evidence.
- `GET /repos/TTKK-TK/{repo}/actions/runs/{id}/attempts/{attempt}/jobs?per_page=100` lists jobs from the selected attempt. Run IDs and commit SHAs are checked. The total must match the number of unique returned job IDs. Larger or incomplete lists remain unverified.
- `HEAD https://ttkk-tk.github.io/{repo}/` checks the public demo root, with redirects disabled. The card can also link to a project-specific workbench deeper in the same site.

Opening either page makes no GitHub API call. A reader can refresh one project at a time. Repeating a project refresh has a 60-second cooldown. A primary or secondary rate-limit response pauses API requests for every project on that page until the indicated retry time or reset time (at least 60 seconds). There are no timers that poll the service, and browser refreshes do not write to the repository. A refreshed card may legitimately show an incomplete run or an unavailable result.

## Reproduce locally

```sh
node tools/checks-snapshot.mjs FolioDelta SlotMosaic
node tools/checks-build.mjs
node tools/checks-build.mjs --check
node --test tests/checks.test.mjs
node tools/checks-browser.mjs
```

Omit the repository names on the first command to capture every catalog entry. The snapshot command writes a temporary file and then replaces the JSON. The build and test commands do not contact the GitHub API. For browser checks, install Playwright with a compatible Chromium, or set `PLAYWRIGHT_MODULE` and `BROWSER_BIN` to existing installations. Set `CHECKS_TEST_URL` to a matching deployed portfolio root to exercise its real HTML in the same suite. The refresh regression cases in this suite supply controlled API responses for a stale commit and a rate limit. `CHECKS_SCREENSHOTS` optionally saves the initial desktop view.

## Manually publish a fresh snapshot

Under Actions, select **Refresh public verification records**, choose the `main` branch and run the workflow. It has a manual trigger only. The runner reads each current branch, checks both corresponding workflow attempts and their jobs, probes the demo root, then rereads every branch tip before publication. Terminal failures and skipped tasks keep their actual conclusions. Incomplete jobs get a bounded wait. If the evidence is still incomplete, the workflow exits without changing the stored snapshot.

The runner’s ephemeral token is passed to Node for requests to the exact `https://api.github.com` origin. Redirects are disabled. Demo HEAD requests use no authentication. If GitHub restricts an installation’s access to another public repository’s Actions metadata, that public GET can be retried without credentials. The browser does not import the runner code.

The final step can append only `checks/snapshot.json`, `checks/index.html` and `checks/en/index.html`. GitHub rejects the commit if the dispatched parent is no longer the branch tip. A timestamp-only refresh makes no commit. GitHub may suppress downstream push workflows for commits written by its Actions token; the new HTML is served by the next Pages deployment. [GitHub commit mutation](https://docs.github.com/en/graphql/reference/commits#createcommitonbranch)
