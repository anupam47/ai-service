# CI/CD Operations

## Repository status

The public repository is https://github.com/anupam47/ai-service.

The following GitHub settings are currently configured:

- `main` is the default branch.
- Merge commits are enabled.
- Squash merges and rebase merges are disabled.
- Native auto-merge is enabled.
- Head branches are not automatically deleted.
- `main` requires pull requests and the `quality-gate` status check.
- Branches must be up to date before merging.
- Administrators are subject to mandatory checks.
- Force pushes and branch deletion are prohibited.
- Human approval is not required.

Render deployment is not configured or verified in this phase.

## Automated release lifecycle

Run future releases with Node.js 24:

```bash
nvm use 24
npm run release:dev -- "feat: implement feature"
```

The release script:

1. Verifies Git, GitHub CLI, branch, remote, and branch synchronization.
2. Requests staging confirmation.
3. Runs formatting, lint, type checking, tests, and build.
4. Rejects sensitive or generated staged files.
5. Creates one commit, pushes `develop`, and creates or reuses the develop-to-main PR.
6. Requests native merge-commit auto-merge.
7. Polls the PR until it merges, fails, conflicts, or closes.
8. Waits for the exact merge commit's `quality-gate` workflow on `main`.
9. Polls https://ai-service-lzm9.onrender.com/version until it reports the merge commit and `/health` is healthy.
10. Polls `/ready` until MongoDB reports `connected`.
11. Fast-forwards `main` and `develop`, pushes synchronized `develop`, and leaves the working branch on `develop`.

If monitoring times out after the PR exists or merges, resume without a new commit:

```bash
npm run release:dev -- --resume-pr <pull-request-number>
```

Resume mode requires a clean working tree and an existing PR from `develop` to `main`.

Render cold starts and temporary HTTP failures are handled by bounded retries. No Render API key or deploy hook is required.

## Deployment metadata

`GET /version` is public and returns only:

- `service`
- application package `version`
- deployed `commit` SHA, or `null`
- `environment`

The commit source is `APP_COMMIT_SHA`, then Render's `RENDER_GIT_COMMIT`. Unavailable commit metadata is returned as `null`; it is never guessed.

## Branching strategy

- `main` is the stable production branch.
- `develop` is the active integration branch.
- `feature/*` and `fix/*` branches are optional short-lived branches.
- Production changes must enter `main` through pull requests.
- Release pull requests use merge commits to preserve shared branch ancestry.
- Do not force-push or delete `develop`.

After a release, synchronize `develop` with `main` when needed:

```bash
git switch develop
git fetch origin
git merge origin/main
git push origin develop
```

Resolve conflicts manually and run the complete validation suite before pushing.

## Initial repository bootstrap

The workspace is not currently a Git repository or GitHub remote. After reviewing this implementation:

1. Initialize and create the local branch structure.
2. Add and verify all files, excluding `.env` and ignored artifacts.
3. Create the GitHub repository with the authenticated GitHub CLI or dashboard.
4. Add `origin`.
5. Push `main`, then create and push `develop`.

Recommended commands:

```bash
nvm use 24
git init -b main
git add -A
git diff --cached --stat
git commit -m "chore: bootstrap ai-service foundation"
git remote add origin <verified-github-url>
git push -u origin main
git switch -c develop
git push -u origin develop
```

Do not run these commands until repository ownership and remote URL are confirmed.

## Local release workflow

Run the complete validation suite locally:

```bash
nvm use 24
npm ci
npm run format:check
npm run lint
npm run typecheck
npm test
npm run build
```

Preview a release:

```bash
npm run release:dev -- "feat: implement feature description" --dry-run
```

Perform the authenticated release:

```bash
npm run release:dev -- "feat: implement feature description"
```

The script requires `develop`, a matching `origin`, and authenticated GitHub CLI. It stages only after confirmation, rejects sensitive or generated staged files, runs mandatory checks, commits, pushes `develop`, reuses or creates a PR targeting `main`, and requests native merge-commit auto-merge.

## GitHub CLI setup

Install GitHub CLI and authenticate locally:

```bash
gh auth login
gh auth status
```

Do not provide credentials through this project or commit authentication tokens.

## GitHub Actions

`.github/workflows/ci.yml` runs on pushes to `develop` and `main`, pull requests targeting `main`, and manual dispatch. It runs formatting, ESLint, type checking, Vitest/Supertest tests, production build, a compiled-server health check, and unknown-route verification.

The explicit required status name is `quality-gate`.

## GitHub repository settings

Configure repository settings manually or through an authorized script:

1. Enable GitHub Actions.
2. Allow merge commits and disable merge methods not used by this workflow.
3. Enable native auto-merge.
4. Protect `main`.
5. Require pull requests before merging.
6. Require the `quality-gate` status check.
7. Require branches to be up to date before merging.
8. Prevent force pushes and branch deletion.
9. Do not allow administrators or other actors to bypass required checks.
10. Do not require human reviewers for this solo portfolio repository.

Solo repositories on unsupported plan tiers may not provide every ruleset feature. Auto-merge and branch protections must not be assumed until verified in the repository UI.

## Render setup

`render.yaml` defines a free Node.js web service targeting `main`, with automatic deploys only after CI checks pass, using `npm ci --include=dev && npm run build`, `npm start`, and `/ready`.

One-time dashboard setup or verification:

1. Create or sign into a Render account.
2. Create a free Blueprint or Web Service from this repository.
3. Authorize only the intended GitHub repository.
4. Set `CLIENT_ORIGIN` to the deployed frontend origin.
5. Confirm the service uses Node.js 24.
6. Keep `PORT` supplied by Render.
7. Verify auto-deploy is set to deploy only after CI checks pass.
8. Set `MONGODB_URI` as a protected Render environment secret; do not enter it into `render.yaml`.
9. Verify the database environment values and `/ready` health-check path.

Do not commit production secrets or set `PORT` in source configuration. `NODE_ENV`, `SERVICE_NAME`, `LOG_LEVEL`, and `NODE_VERSION` are defined in `render.yaml`; `CLIENT_ORIGIN` must be supplied by Render.

## Deployment verification

After a merge reaches `main`:

```bash
curl --fail --show-error https://<render-host>/health
curl --silent --output /dev/null --write-out "%{http_code}" \
  https://<render-host>/not-a-route
```

Expect HTTP 200 for `/health` and HTTP 404 for the unknown route.

## Failed checks

Fix the failed CI check locally, commit it to `develop`, and rerun `npm run release:dev -- "<commit message>" --dry-run` before retrying the release. Auto-merge remains blocked until every required status check passes.

## Merge conflicts

Never force-push or ask automation to resolve conflicts. Resolve the conflict in a normal branch, rerun validation, push, and update or recreate the PR only if GitHub closes it.

## Rollback

Prefer a new corrective merge commit rather than rewriting history:

```bash
git switch main
git pull origin main
git revert <bad-merge-commit>
git push origin main
```

Wait for CI and Render redeployment. Do not force-push or rewrite `main`.

## Recovering from a partially completed release

The release script is intentionally retryable:

- If commit creation fails, inspect staged files and fix validation or sensitive-file findings.
- If push fails, correct the remote synchronization or permissions and rerun the script.
- If PR creation fails, retry the script; it reuses an existing open PR.
- If auto-merge fails, inspect PR status checks and request it again manually only after resolving the issue.
- If a commit was already created but no PR exists, rerun the script after setting `develop` to the correct commit.

No local change is silently discarded.

## Free-tier limitations

- GitHub Actions and public/private repository features vary by plan and repository visibility.
- Render Free Web Services may sleep when idle and may be subject to build or bandwidth limits.
- GitHub branch protection and native auto-merge availability must be checked for the account/repository tier.
- No paid subscriptions, database services, LLM services, Docker resources, or external secrets are required by this phase.

## Troubleshooting

| Problem                     | Recovery                                                                                   |
| --------------------------- | ------------------------------------------------------------------------------------------ |
| `gh auth status` fails      | Run `gh auth login` and ensure `repo` and `workflow` scopes are available.                 |
| Origin mismatch             | Set `origin` to the repository URL displayed by `gh repo view`.                            |
| Develop is behind origin    | Pull the latest remote changes before release.                                             |
| Develop and origin diverged | Rebase or merge explicitly; do not force-push.                                             |
| Staged `.env` or key        | Unstage it and verify `.gitignore`.                                                        |
| CI `quality-gate` missing   | Merge or configure the workflow on `main` and set the exact branch-protection status name. |
| Render uses wrong origin    | Set `CLIENT_ORIGIN` in the Render dashboard and redeploy.                                  |
