# Remote sessions (shared skill reference)

Claude Code runs in two shapes. The `workflow` skills are written for a **local** session (the
CLI or desktop app on a computer, with worktrees). This file says how they adapt to a
**remote** session: Claude Code on the web, the phone app or a cloud session, running in a
managed container that is already its own disposable checkout.

> Plain reference file, not an invocable skill.

Project-specific setup for remote sessions (starting Docker, an image registry the network
policy allows, which local services can run there) belongs in workflow.md's
`## Remote sessions` section; read it when the skill runs remotely.

---

## 1. Detect it

Two separate questions. Check the one the step depends on.

1. **Session shape:**
   ```bash
   [ -n "$CLAUDE_CODE_REMOTE" ] && echo remote || echo local
   ```
   `CLAUDE_CODE_REMOTE` is set only in the managed container. Locally it is unset, and nothing
   in this file applies.
2. **GitHub access**, once per session:
   ```bash
   if ! command -v gh >/dev/null 2>&1; then echo gh-mcp
   elif gh api graphql -f query='{viewer{login}}' >/dev/null 2>&1; then echo gh-cli
   else echo gh-rest; fi
   ```
   - `gh-cli`: `gh` works as usual. Run the skill's commands unchanged.
   - `gh-rest`: `gh` is installed and signed in, but the session's proxy refuses GraphQL, which
     `gh pr ...`, `gh issue ...` and `gh label ...` use. Only `gh api` with REST paths works.
     Use section 4.
   - `gh-mcp`: no `gh`. Use the GitHub MCP tools when they are loaded (section 5); otherwise
     tell the user exactly which GitHub step to do by hand and continue.
   Decide by capability, not by the session shape: a remote session can have a working `gh`,
   and then nothing changes.

Plain `git` (fetch, push, pull) goes through the session's authenticated proxy and works in
every case.

---

## 2. Branch: no worktree, sync the session branch onto base

- **No worktrees.** Don't create `<worktree_dir>/...`, and don't check out `<base>`. Skip every
  "must be inside a worktree" guard and every worktree cleanup step.
- **The session's branch is the feature branch.** The container usually starts on a branch the
  harness made (often `claude/...`) from the repo's default branch, which may not be `<base>`.
  Before writing any code, bring it onto `<base>`:
  ```bash
  git fetch origin <base>
  git merge origin/<base> --no-edit
  ```
  Skipping this gives a PR into `<base>` that drags along the default branch's history and
  shows phantom diffs. When the session already has commits, the merge still works: resolve
  conflicts in favor of `origin/<base>` for files this session didn't touch, and stop and ask
  for the rest.
  - If the session sits on `<base>` itself or on a protected branch, create the feature branch
    instead: `git switch -c <branch> origin/<base>` (names from `setup.names`).
  - If the user or a caller names an existing PR branch to continue, check that one out
    (`git fetch origin <branch> && git checkout <branch>`) and work there.
- **The plan file** still goes in `<repo root>/.claude/plans/`, with the session's checkout on
  the `Worktree` line and the session's branch on the `Branch` line, so `/workflow:finish` finds
  it. It lives only in this container.
- **Staging:** `git add -A` is acceptable after scanning `git status --porcelain`, as in a
  worktree: the container is single-purpose. Still never stage `.env*`, keys or build output.

---

## 3. What can't run remotely

- **Dev servers and second terminals.** There is no terminal for the user to open and no device
  to pair. Skip the dev server message; say that live testing happens in a local session or a
  preview build.
- **CLIs that need tokens or the network** (deploy, store and hosting CLIs): run them only if
  they are installed and allowed. If not, don't fail: tell the user to run that step locally,
  and continue.
- **Simulators, emulators and anything tied to a local machine.** `ui_check` runs only when
  `ui_check.remote` is `run` (see `_shared/ui-check.md`).

`verify` commands normally run as usual.

---

## 4. `gh-rest`: REST calls through `gh api`

`R=repos/<owner>/<repo>` (from `git remote get-url origin`). Field names differ from
`gh --json`: `headRefName` is `.head.ref`, `headRefOid` is `.head.sha`, `mergeCommit.oid` is
`.merge_commit_sha`, labels are `.labels[].name`, and an issue list also returns PRs (drop
entries with a `pull_request` key). For a body with quotes or newlines, write it to a file and
pass `-F body=@<file>`.

| `gh` command | `gh api` call |
| --- | --- |
| `gh repo view --json nameWithOwner,defaultBranchRef` | `gh api $R --jq '.full_name, .default_branch'` |
| `gh issue view N --json title,labels,comments` | `gh api $R/issues/N` and `gh api --paginate $R/issues/N/comments` |
| `gh issue list --state open --search "<terms>"` | `gh api "search/issues?q=repo:<owner>/<repo>+is:issue+is:open+<terms>"` |
| `gh issue create --title T --body B [--label L]` | `gh api $R/issues -f title=T -f body=B [-f 'labels[]=L'] --jq .number` |
| `gh issue edit N --add-label L` | `gh api $R/issues/N/labels -f 'labels[]=L'` |
| `gh issue edit N --remove-label L` | `gh api -X DELETE "$R/issues/N/labels/<L, URL-encoded>"` (404 means it wasn't there) |
| `gh issue comment N --body-file F` | `gh api $R/issues/N/comments -F body=@F` |
| `gh issue close N` | `gh api -X PATCH $R/issues/N -f state=closed` |
| `gh label list --search L` | `gh api "$R/labels/<L, URL-encoded>"` (404 means missing) |
| `gh label create L --color C` | `gh api $R/labels -f name=L -f color=C` (422 means it exists) |
| `gh pr list --head B --state all` | `gh api "$R/pulls?head=<owner>:B&state=all"` |
| `gh pr list --base B --state open --json number,title,files` | `gh api "$R/pulls?base=B&state=open&per_page=50"`, then per PR `gh api --paginate $R/pulls/N/files --jq '.[].filename'` |
| `gh pr create --base B --head H --title T --body-file F [--draft]` | `gh api $R/pulls -f base=B -f head=H -f title=T -F body=@F [-F draft=true] --jq '.number, .html_url'` |
| `gh pr edit N --title T --body-file F` | `gh api -X PATCH $R/pulls/N -f title=T -F body=@F` |
| `gh pr view N --json state,additions,deletions,headRefOid,mergeCommit,body` | `gh api $R/pulls/N` (merged when `.merged` is true; `.state` is only `open` or `closed`) |
| `gh pr view N --json commits` | `gh api --paginate $R/pulls/N/commits --jq '.[].commit.message'` |
| `gh pr ready N` | `gh api -X POST $R/pulls/N/ccr/ready_for_review` |
| `gh pr merge N --<method>` | `gh api -X PUT $R/pulls/N/merge -f merge_method=<squash\|merge\|rebase>` |
| delete the remote branch | `git push origin --delete <branch>` (or `gh api -X DELETE $R/git/refs/heads/<branch>`) |
| `gh pr comment N --body-file F` | `gh api $R/issues/N/comments -F body=@F` |

---

## 5. `gh-mcp`: GitHub MCP tools

Load their schemas with ToolSearch first if they aren't loaded. Names vary by server; the
usual ones:

| `gh` command | GitHub MCP tool |
| --- | --- |
| `gh pr create` | `create_pull_request` |
| `gh pr merge` | `merge_pull_request` |
| `gh pr view` | `pull_request_read` |
| `gh issue list` | `list_issues` or `search_issues` |
| `gh issue view` | `issue_read` |
| `gh issue create`, `edit`, `close` | `issue_write` |
| `gh issue comment`, `gh pr comment` | `add_issue_comment` |

If a step has no matching tool, tell the user what to do on GitHub and continue.
