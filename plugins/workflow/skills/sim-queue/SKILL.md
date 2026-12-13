---
name: sim-queue
description: Run the app checks (UI check, iOS and Android, and the mockup check when the plan has one) that remote /workflow:autopilot runs left for this machine, one branch at a time, build each review page and report the result on its PR, which wakes the remote run. Pass PR numbers to check only those. Only for repos whose .claude/workflow.md sets sim_queue.enabled.
argument-hint: "[#pr ...]"
---

# /workflow:sim-queue: app checks for remote branches, one at a time

The user's request: $ARGUMENTS

Remote `/workflow:autopilot` runs build and verify in the cloud, then stop at `awaiting-sim` with
their PR labelled `sim_queue.labels.needed` (see that skill, "Remote sessions"). This skill is
the local machine's half: it takes those PRs one by one, runs the UI check and
`/workflow:app-check` on the configured platforms, builds the review page, and reports on the
PR. The report wakes the remote session, which goes on to review (passed) or fixes the branch
(failed) and puts it back in the queue.

One branch at a time keeps the machine usable: only one bundler, one test stack and one
simulator run at once.

`$ARGUMENTS`:
- Empty: every open PR labelled `sim_queue.labels.needed`, oldest first.
- PR numbers (`#912 915`): only those, in that order.

> **Environment:** local only (simulators, emulators, local services). In a remote session
> (`CLAUDE_CODE_REMOTE` set), say that the queue runs on a local machine and stop.

## 0. Settings

1. Read `.claude/workflow.md` from the main checkout. No file: STOP, "This repo has no
   `.claude/workflow.md`. Run `/workflow:setup` first."
2. **Off unless the repo turns it on.** If `sim_queue.enabled` is not `true`, STOP: "The sim
   queue is not turned on for this repo. Set `sim_queue.enabled: true` in `.claude/workflow.md`
   (see the plugin template), or run `/workflow:setup`."
3. Keep (defaults from the plugin template), plus `base_branch`, `worktree_dir`, `install`,
   `copy_into_worktree`, `dev_server`, `ui_check`, `app_check`, `issues.claim_label` and the
   `autopilot` block (`app_check_env`, `ui_check_env`, `never_run`, `review_label`):

```yaml
sim_queue:
  enabled: false
  platforms: [ios, android]    # checked in this order; each needs an app_check entry
  labels: {needed: "sim: needed", testing: "sim: testing", passed: "sim: passed", failed: "sim: failed"}
  label_colors: {needed: fbca04, testing: 1d76db, passed: 0e8a16, failed: d93f0b}
  waiting_label: ""            # issue label while a branch waits for the queue (swapped with issues.claim_label); "" = none
  worktree: sim-queue          # the reused worktree, <worktree_dir>/<worktree>
  lockfile: package-lock.json  # reinstall in the queue worktree only when this file changed; "" = always install
  install: ""                  # install command there, e.g. npm ci (never rewrites the lockfile); "" = the repo's install
```

   Read `## Sim queue` in the body for project notes (prerequisites, what blocks the whole
   queue), and `## App check` (app-check reads it too).

`<state>` below is `node "${CLAUDE_SKILL_DIR}/../autopilot/state.mjs"` and `<render>` is `node
"${CLAUDE_SKILL_DIR}/../autopilot/render-review.mjs"`, run from the queue worktree. Type the
full command each time.

## Rules

- **Never change the branch.** No commits, no pushes, no fixes, even for a one-line bug: the
  remote session owns the branch and fixes it. Report what you found instead.
- Never run anything in `autopilot.never_run`, never touch a shared remote service, the user's
  dev servers or default ports, or the main checkout (no checkout, pull or stash there). Every
  rule of `/workflow:app-check` applies.
- Never ask with a dialog. If something blocks the whole queue (a prerequisite every platform
  needs), stop and say what to fix.
- Always end every run and stop every server you started, also when a check fails or you stop
  early.

## 1. Read the queue

```bash
gh pr list --label "<labels.needed>" --state open --json number,title,headRefName,createdAt --jq 'sort_by(.createdAt)[] | "\(.number)\t\(.headRefName)\t\(.title)"'
```

Also list PRs labelled `labels.testing`: a queue that was stopped leaves them behind. Take them
again, after the `needed` ones.

If the queue is empty, say so and stop. Otherwise print it (PR, branch, title).

**This machine's platforms:** `sim_queue.platforms`, kept to the ones `app_check.by_host`
lists for this machine (host found as `/workflow:app-check` step 1.3 says; `by_host` unset, or
no key for this host, keeps them all). The ones it drops are `n/a (not checked on <host>)` for
every PR, never `skipped`. If none is left, say so ("this machine checks none of
`sim_queue.platforms`; run the queue on a machine `app_check.by_host` lists them for") and stop
without claiming any PR.

Then check the prerequisites once: each of this machine's platforms'
`app_check.<platform>.prereqs`, plus what `## Sim queue` lists. A platform whose prerequisites
fail is `skipped` for every PR; when every platform is skipped, or `## Sim queue` names the
failed prerequisite as blocking, stop the queue and say what to fix. Never install anything.

## 2. For each PR

### a. Claim it

```bash
gh pr edit <n> --add-label "<labels.testing>" --remove-label "<labels.needed>"
```

### b. Check out the branch

Use one reused worktree, `<worktree_dir>/<sim_queue.worktree>`, so its dependencies carry over
between branches:

```bash
REPO_ROOT=$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")
WT="$REPO_ROOT/<worktree_dir>/<sim_queue.worktree>"
git -C "$REPO_ROOT" fetch origin <branch>
[ -d "$WT" ] || git -C "$REPO_ROOT" worktree add --detach "$WT" origin/<branch>
git -C "$WT" checkout -B <branch> origin/<branch>
```

- If git refuses because another worktree has `<branch>` checked out (a local session works on
  it), skip this PR: put `labels.needed` back and note it in the final report.
- The queue worktree must be clean before the switch (`git -C "$WT" status --porcelain` prints
  nothing). If it isn't, a check left files behind: report them, and `git -C "$WT" checkout --
  . && git -C "$WT" clean -fd` only if they are leftovers `## App check` names (a runner's env
  file, an artifacts folder).
- Copy each `copy_into_worktree` file from `$REPO_ROOT` into `$WT` when it exists there and not
  in `$WT` (never print its contents).
- Install only when `sim_queue.lockfile` changed since the last install. `<install>` is
  `sim_queue.install`, else the repo's `install` (skip when that is `none`):
  ```bash
  cd "$WT" && H=$(shasum <lockfile> | cut -d' ' -f1) && M="$(git rev-parse --absolute-git-dir)/sim-queue-lock"
  [ "$(cat "$M" 2>/dev/null)" = "$H" ] || { <install> && echo "$H" > "$M"; }
  ```
  The marker lives in the worktree's own git folder, so it never shows in `git status`. With
  an empty `lockfile`, always install. If the install changes a tracked file (a lockfile
  rewrite), report it and restore it with `git -C "$WT" checkout -- <file>`: the queue never
  changes the branch.

Run everything below from `$WT`.

### c. Load the run

```bash
<state> pull-pr <n>
<state> stage sim-testing
<state> sync-pr
```

`pull-pr` writes the remote run's state and `summary.md` into the packet folder (`<state>
dir`). Its `## Sim test notes` section is the checklist: the screens and states to check, the
sign-in user, and any data or deep links. If the PR has no state comment (opened by hand, not by
`/workflow:autopilot`), check what the branch changed (`git diff --name-only
origin/<base_branch>...HEAD`) and write the packet from the PR's description instead: `<state>
init --title "<PR title>" --issue <N>`, then `<state> set pr '{"number": <n>, "url":
"<url>"}'`.

### d. UI check, then the platforms

1. **UI check** (only when `ui_check.command` is set and a `ui_check.paths` entry changed):
   `<autopilot.ui_check_env> <ui_check.command>` from `$WT`, read as
   [`../_shared/ui-check.md`](../_shared/ui-check.md) section 3 says, but **change nothing**:
   then `<state> set smoke <passed|failed|skipped>`. If it fails, skip the platform checks: the
   result is `failed`, with its output and artifacts folder as the details. Not set or no path
   changed: `<state> set smoke n/a`.
2. **Mockup PNGs:** if the state has `mockups.url` and `mockups.chosen`, re-export the chosen
   option into `<packet>/shots/mockup-<nn>-<slug>.png`, one per frame in `mockups.checklist`, as
   [`../_shared/mockups.md`](../_shared/mockups.md) section 6 says ("The HTML file is gone":
   read the page with `read_artifact`, save it as `<packet>/mockups.html`, then the local Chrome
   command). The remote run's copy stays in its container. Done before the platforms, so the
   app check finds the PNGs.
3. **Platforms:** follow `/workflow:app-check` in caller mode
   (`${CLAUDE_SKILL_DIR}/../app-check/SKILL.md`) with `platforms` = this machine's platforms
   (section 1) whose `app_check.<platform>.paths` the branch changes (the rest are `n/a`, with
   the reason: the change, or this machine), `checklist` = the
   sim test notes, `env.<platform>` = `autopilot.app_check_env`, `panel: off`, `shots:
   <packet>/shots`, `per_screen: 2-4`, `max_shots: 6`, and **`fix: report`**: change nothing.
   The result block's `bugs:` line has what failed, the steps from the start screen, expected
   and seen, the log errors and the screenshot of the failure. Record each platform with
   `<state> set platforms.<platform> <first word of its line>`. Record the machine as
   `/workflow:autopilot` Phase 4 does: `<state> set checkedOn '{"host": "<host>", "platforms":
   [...], "notHere": [...]}'`, where `notHere` holds the platforms the branch changes but this
   machine doesn't check; list them under "Check these yourself" in step e.
4. **Mockup check:** app-check's `app.mockup-check` runs inside step 3, on the platforms this
   machine checked, when the overrides include `mockup_checklist` = `mockups.checklist` from the state and `mockup_page` =
   `mockups.url` (pass both whenever the state has `mockups.chosen` and `mockups.checklist`;
   otherwise `<state> set mockup_check n/a`). With `fix: report` it changes nothing. Record the
   first word of its `mockup_check:` line: `<state> set mockup_check <passed|failed|skipped|n/a>`.
   A `failed` mockup check makes the PR's result `failed`, like a failed platform.

### e. Review page

1. Fill in `summary.md`: "Screens touched" with the screenshot tables (a Mockup column first
   when there is a mockup shot) and each screen's mockup check block from
   `<packet>/shots/mockup-check.md`, the UI check, platform and mockup check lines of "How it
   was tested", anything you could not check under "Check these yourself", and failures under
   "Not done or risky". Delete the `## Sim test notes` section. The remote run has no local folder, so "Try
   it yourself" becomes:
   `git fetch origin <branch> && git worktree add <worktree_dir>/<branch with / as -> <branch> && cd <worktree_dir>/<branch with / as -> && <install> && <dev_server>`.
2. **Passed** (no platform, no UI check and no mockup check `failed`; `n/a` platforms,
   including the ones this machine doesn't check, don't count against it): `<state> stage
   ready-for-review`. When the run may auto-merge (`autopilot.auto_merge.enabled` and the state
   has `autoMerge.consent`), also run `<state> gates --write` before rendering: the page then
   says which gates the remote run still checks (verify, review, base branch, CI, unchanged) or
   which already failed. The remote run evaluates the gates and merges or stops; its result shows
   in the PR's state comment, not on this page. A `skipped` platform passes the queue but fails
   the app check gate unless `allow_skipped_platforms`.
   **Failed:** `<state> stage fixing` (the remote session fixes it; the page then says so).
3. Render and publish as `/workflow:autopilot` Phase 5 steps 3-6 do (`<render>`, a private
   Artifact). If the state has a `review.url` from an earlier round, update that page; never
   start a second one for the branch. Save the link: `<state> set review.url "<url>"`.

### f. Report on the PR

1. `<state> sync-pr`.
2. Labels: replace `labels.testing` with `labels.passed` or `labels.failed`. On the issue
   (`<state> show` has `issue`), when `sim_queue.waiting_label` is set, replace it with
   `issues.claim_label`.
3. Post a **new** comment (a new comment wakes the remote session; an edited one doesn't). Write
   it to a file and post it with `gh pr comment <n> --body-file <file>`:
   ```markdown
   **Sim queue: <passed | failed>** (round <round>)

   UI check <result> · iOS <result> · Android <result> · Mockup check <result>
   Checked on <host>: <platforms><, and "(not checked there: <platforms>)" when notHere isn't empty>
   Review page: <url>

   <Failed only: one block per problem>
   ### <Platform>: <what failed, in one line>
   - Steps: <from the start screen, what was tapped or opened>
   - Expected: <...>
   - Saw: <...>
   - Log errors: <the error lines, or "none">
   - Screenshot: <shots/<file> on the review page>

   <A failed mockup check: one block>
   ### Mockup check: <n> of <m> lines don't match mockup <letter>
   - <frame>: <checklist line>: <moved: where | missing | extra> on <platform>
   - Images: <shots/mockup-<nn>-<slug>.png and shots/<platform>-<nn>-<slug>.png on the review page>

   <!-- sim-queue:result {"result": "<passed|failed>", "round": <round>, "smoke": "<r>", "ios": "<r>", "android": "<r>", "mockup": "<r>"} -->
   ```
   Keep the marker's keys as shown (`smoke` is the UI check, `mockup` the mockup check); list
   only configured platforms on the summary line, and leave out the mockup check when it is
   `n/a`.
4. **Tell the remote session directly** as well, passed or failed, so it moves on even if its
   PR subscription lapsed. Load `ListAgents` and `SendMessage` with ToolSearch:
   - Find the run's session in `ListAgents` by `cloudSessionName` from the state (append the
     ` [ref]` the row shows only if two rows share the name).
   - `SendMessage` it: `Sim queue <passed|failed> for PR #<n>, round <round>. Details are in the newest sim-queue comment on the PR.`
   - Nothing confirms it read the message: the PR comment stays the record. Don't use
     `send_message` on `ccd_session_mgmt` for this; it targets sessions in this app.
   **Failed, and no remote session is listed** (it was archived, or the PR came from a local
   run or by hand): start one with `start_session` and `target: "cloud"`. It starts from the
   repo's default branch, so the prompt names the branch:
   `/workflow:autopilot` resume for PR #<n>: `git fetch origin <branch> && git checkout <branch>`, run `<state> pull-pr <n>` (or init it from the PR if that fails), then fix the failures in the newest sim-queue comment and hand the branch back to /workflow:sim-queue, as autopilot "Remote sessions" describes.
   It won't report back to this session; its result shows on the PR. If `start_session` isn't
   available, list the PR in the final report as needing a session.

### g. Clean up before the next PR

- Every app-check run ended and its cleanup confirmed (app-check `app.stop`: ports free, `git
  status` back to the baseline, the `## App check` "After stop" checks).
- Remove the local packet folder (`rm -rf "$(<state> dir)"`) and `$WT/<autopilot.review_dir>`:
  the PR comment and the review page hold the results now.

## 3. Final report

A table: PR, branch, result (passed, failed, skipped and why), review page link. Then what needs
the user: PRs skipped because a local session has the branch, failures with no remote session to
fix them, a prerequisite to fix. Leave the queue worktree in place for the next run.
