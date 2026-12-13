---
name: autopilot
description: Take one issue from plan to a reviewed, app-checked branch in its own worktree, then finish it on your approval, with nobody watching in between. Runs /workflow:implement, /workflow:app-check and /workflow:finish in caller mode, keeps a state file a project board can read, and publishes a review page. Pass an issue number or a description, plus --no-approval to skip the plan approval. Only for repos whose .claude/workflow.md sets autopilot.enabled.
argument-hint: "<#issue | description> [--no-approval]"
---

# /workflow:autopilot: one issue, start to finish

The user's request: $ARGUMENTS

Runs the whole feature workflow for **one assignment** in **one session**, so several sessions
can work side by side and the user only steps in to approve:

```
setup > planning > awaiting-approval > building > sim-testing > ready-for-review > finishing > done
                   (skipped with                                       ^      |
                    --no-approval)                                     |      v
                                                                       +- fixing  (you asked for changes)
any stage > blocked  (needs your answer; the run resumes once you give it)
```

In a **remote session** with the sim queue on (see "Remote sessions" below), a branch that
changes app code stops at `awaiting-sim` after building: `/workflow:sim-queue` on a local
machine runs its app checks and builds the review page, then the run goes on to
`ready-for-review` (passed) or `fixing` (failed).

This skill copies none of `/workflow:implement`, `/workflow:app-check` or `/workflow:finish`. It
runs them **in caller mode** ([`../_shared/caller-mode.md`](../_shared/caller-mode.md)) and
refers to their steps by their stable names (`setup.issue`, `plan.approval`, `finish.merge`,
...). Read each skill's file when a phase below follows it:
`${CLAUDE_SKILL_DIR}/../implement/SKILL.md`, `${CLAUDE_SKILL_DIR}/../app-check/SKILL.md`,
`${CLAUDE_SKILL_DIR}/../finish/SKILL.md`. Where this file and one of them disagree, this file
wins for an autopilot run. The caller name in their result blocks is `autopilot`.

`$ARGUMENTS`:
- `#123`, `issue 123` or `123`: work on that GitHub issue.
- Any other text: a description. A new issue is created for it (Phase 1).
- `--no-approval`: go straight from plan to build, unless the plan hits one of the forced
  stops in Phase 2.
- Empty, inside a worktree that has a state file: report the current stage and what it is
  waiting for (see "Resuming").

---

## Step 0: Settings

1. Read `.claude/workflow.md` the way `/workflow:implement` Step 0 does (worktree first, then
   the main checkout). No file: STOP, "This repo has no `.claude/workflow.md`. Run
   `/workflow:setup` first."
2. **Off unless the repo turns it on.** If `autopilot.enabled` is not `true`, STOP: "Autopilot
   is not turned on for this repo. Set `autopilot.enabled: true` in `.claude/workflow.md` (see
   the plugin template), or run `/workflow:setup`." Nothing else in this file runs.
3. Keep these for the whole run (defaults from the plugin template):

```yaml
autopilot:
  enabled: false
  state_dir: .claude/autopilot  # packet folders live at <main checkout>/<state_dir>/<branch with / as ->
  review_dir: .claude/review    # the rendered review page, inside the worktree (git-ignored)
  review_label: ""              # eyebrow on the review page; "" = "<repo name> review"
  ui_check_env: ""              # prefix for ui_check.command in autopilot runs
  app_check_env: ""             # prefix for each app_check platform's start (queue and hold limits)
  never_run: []                 # commands an unattended run never runs, even when a step says to
  forced_stops:                 # with --no-approval, these still wait for plan approval
    open_questions: true        # the plan's Open Questions is not "None"
    decision_record: true       # the plan departs from the issue's decision record
    conflict_risk: true         # Conflict Risk lists an open PR or another worktree on the same files
    plan_sections: []           # plan sections that stop when not "None", e.g. [Database Changes]
    paths: []                   # the plan creates or changes one of these (folder/, glob or exact path)
```

   Also read `## Autopilot` in the body (project notes: where runs should start, how many run
   at once, extra packet lines), and `sim_queue` (only `enabled` and `labels` matter here; see
   `/workflow:sim-queue`).

`<state>` below is `node "${CLAUDE_SKILL_DIR}/state.mjs"` and `<render>` is `node
"${CLAUDE_SKILL_DIR}/render-review.mjs"`. Type the full command each time: shell variables
don't carry between commands. Both run from the feature worktree (or a remote session's
checkout) and read `state_dir`, `review_dir`, `review_label`, `base_branch` and
`protected_branches` from workflow.md themselves.

---

## Rules for an unattended run

The session may run with nobody watching. So:

- **Never open a dialog mid-run.** No `AskUserQuestion`. When you need the user, set the stage
  (`awaiting-approval`, `ready-for-review` or `blocked`), write what you need into the final
  message of the turn, end that message with one short question on its own line, and end the
  turn. The desktop app draws buttons for that question, and a project board shows the session
  as "needs you". Their reply continues the run.
- **Update the state file at every stage change** (see "State file"). A board reads nothing
  else.
- **Never run anything in `autopilot.never_run`**, nor anything else that writes to a shared
  remote service (a shared database, a deploy). List what the branch needs under "Not done or
  risky" instead. Never merge without the user's approval in this session (Phase 7). Never
  force-push. Never touch the user's dev servers or default ports (the plugin's rules and
  `/workflow:app-check`'s apply in full).
- **Never write into the main checkout** except the plan file in `.claude/plans/` and the packet
  folder in `<state_dir>`. Never `git checkout`, `pull` or `stash` there: other sessions use it
  at the same time.
- **Every `status: blocked` result from a skill** (each STOP and question in caller mode)
  becomes `<state> stage blocked "<its one-line reason>"`, and the final message gives its
  options, recommended first. Never guess past it.
- Keep the user's time in mind: the final message of each stop is short. The detail lives in
  the packet.

---

## State file

`<state>` manages `<main checkout>/<state_dir>/<branch with / as ->/` (default
`.claude/autopilot/<branch with / as ->/`, the folder a project board watches):

| File | What |
| --- | --- |
| `state.json` | `stage`, `needsYou`, `blockedReason`, `issue`, `title`, `branch`, `worktree`, `sessionId`, `cloudSessionId`, `cloudSessionName`, `autoApprove`, `round`, `smoke`, `platforms.{ios,android,web}`, `checkedOn.{host,platforms,notHere}`, `mockup_check`, `pr`, `mockups.{url,chosen,options,checklist}`, `review.{url,files,renderedAt}`, `history`, timestamps |
| `plan.md` | Copy of the plan, refreshed whenever the plan changes |
| `summary.md` | The review packet, from [`packet-template.md`](packet-template.md) |
| `shots/` | Screenshots, `<platform>-<nn>-<slug>.png`, and the chosen mockup as `mockup-<nn>-<slug>.png` |

Commands:

```bash
<state> init --title "<title>" [--issue <N>] [--session <id>] [--cloud-session <id>] [--auto-approve]   # prints the packet folder
<state> dir                                                        # prints the packet folder
<state> stage <stage> ["reason"]          # setup | planning | awaiting-approval | building | awaiting-sim | sim-testing | ready-for-review | fixing | finishing | done | blocked
<state> set platforms.ios passed          # passed | failed | skipped | n/a | pending
<state> set smoke skipped
<state> set pr '{"number": 881, "url": "https://github.com/..."}'
<state> set mockups '{"url": "https://claude.ai/...", "chosen": "b", "options": ["a", "b", "c"]}'
<state> set mockups.checklist '["01 event-detail: attendee count under the event title", "..."]'
<state> set mockup_check passed          # passed | failed | skipped | n/a | pending
<state> show
<state> sync-pr                           # copy state + summary.md into the PR's state comment
<state> pull-pr <number>                  # the reverse, used by /workflow:sim-queue and new sessions
```

`needsYou` is set for you (`awaiting-approval`, `ready-for-review`, `blocked`). `stage fixing`
adds one to `round`. `smoke` holds the UI check's result (`ui_check`); `n/a` when the repo has
none. `mockup_check` holds the mockup check's result (Phase 4): `n/a` from `init`, `pending` once
a mockup is chosen, then the first word of `app.mockup-check`'s line. A gate that needs the
build to match the mockup reads it: only `passed` and `n/a` count as clean.

The folder must be git-ignored; `/workflow:finish` removes it after the merge when
`cleanup_paths` lists it (`<state_dir>/<worktree name>`).

Once the run has a PR, `sync-pr` mirrors the state and `summary.md` into one PR comment (marker
`<!-- autopilot:state ... -->`, summary between `<!-- autopilot:summary:start -->` and
`<!-- autopilot:summary:end -->`). In a remote session, run it after **every** stage change from
then on: that comment is the only copy a local machine and a board can see. The scripts use only
`gh api` REST calls, so they work where `gh pr` and `gh issue` don't.

---

## Phase 1: Setup

Follow `/workflow:implement`'s `guard` and `setup.*` steps in caller mode, with these overrides:

1. **`setup.issue`.** An issue number was given: use it. A description was given: create the
   issue without searching (caller-mode default), with the body `Opened by /workflow:autopilot on
   <YYYY-MM-DD>. <the description as given>`. If `issues.enabled` is false, there is no issue:
   say so once and go on.
2. **`setup.claim`: already claimed** (`issues.claim_label` is on it): the caller-mode default
   returns `blocked` before `setup.worktree`. Report who claimed it and when, and end the turn
   asking whether to take it over. There is no branch yet, so there is no state file to update.
3. **`setup.dev-server`** is skipped in caller mode; keep the `dev_server:` line for the
   packet's "Try it yourself".
4. Right after `setup.worktree` (once you are in the new worktree), start the state file:
   ```bash
   <state> init --title "<issue title>" --issue <N> --session <session id> [--auto-approve]
   ```
   - `<session id>` is this desktop session's own id (`local_...`): call the `get_session`
     tool of the `ccd_session_mgmt` server with `session_id: "self"` and take its
     `sessionId`. A board matches the run to this session by it (the session's folder stays
     the main checkout, so the branch alone doesn't tell). If the tool isn't available, leave
     `--session` out.
   - Pass `--auto-approve` when `--no-approval` was given. Leave `--issue` out when there is
     no issue.
5. Run the rest of `setup.*` (`setup.install`, `setup.after-claim` when the claim happens
   now), then `<state> stage planning`.

## Phase 2: Plan

Follow `plan.research`, `plan.conflict-risk`, `plan.mockups` and `plan.write` in caller mode,
naming these extra plan sections (caller mode section 1.4):

- `### What changes for users`: 1-4 plain-language bullets, the seed of the packet's first
  section.
- `### What to check in the app`: the screens and states Phase 4 will look at, or `None (no
  app change)`.
- `### Open Questions`: anything you would otherwise have asked, or `None`.

The decision record is binding as `/workflow:implement` Phase 2 says (`setup.decision-record`
found it). With `--no-approval`, copy every `Departs from the decision record` line into Open
Questions too, so the forced stop below applies and the run waits instead of building something
the user didn't decide on.

Mockups come from `plan.mockups` when `mockups.enabled` is on and the plan changes a layout.
Once the page is published: `<state> set mockups '{"url": "<url>", "options": ["a", "b"]}'`.

Copy the plan into the packet: `cp <main checkout>/.claude/plans/<worktree name>.md "<packet>/plan.md"`
(`<packet>` is what `<state> dir` prints; use its absolute path).

**The approval gate.** `plan.approval` returns `needs-approval` in caller mode. Then:

- **Without `--no-approval`:** `<state> stage awaiting-approval`. The final message of the turn
  is the plan (Summary, What changes for users, Mockups, the `## Plan sections` sections such as
  Database Changes, Conflict Risk, Open Questions, Implementation Order; terse), then on its own
  last line: `Approve this plan?`
  - **With mockups:** the Mockups part is the page link and one line per option (`A: <name>
    (Recommended): <trade-off>`), and the last line is `Approve this plan with mockup
    <recommended letter>?` The user can reply with another letter, or a change ("B, but
    bigger").
- **With `--no-approval`:** go on to Phase 3, unless a forced stop below applies. Then do the
  same as without it, and start the message with which stop applied. Mockups are **not** a
  forced stop: the run builds the recommended option (`Chosen: <letter> (recommended, built
  without approval)`), and the review page shows mockup next to result, so the user can ask for
  another option in a fix round.

**Forced stops** (each on unless `autopilot.forced_stops` turns it off; these always wait for
approval):
- `open_questions`: Open Questions is not `None`.
- `decision_record`: the plan has a `Departs from the decision record` line.
- `conflict_risk`: Conflict Risk lists an open PR or another worktree on the same files.
- `plan_sections`: any section named there (for example `Database Changes`) is not `None`.
- `paths`: Files to Create or Files to Modify matches an entry (a trailing `/` is a folder, `*`
  and `**` are globs, anything else is an exact path).

**The user's reply:**
- Approves: `<state> stage building`, then run `build.*` with the outcome (`approved`, or
  `approved with mockup <letter>`). With mockups, `plan.record-choice` records the choice
  (mockups.md section 5) and writes its checklist; also `<state> set mockups.chosen <letter>`,
  `<state> set mockups.checklist '<the checklist lines as a JSON array>'`, `<state> set
  mockup_check pending`, refresh `plan.md`, and export the chosen option's PNGs into
  `<packet>/shots/` (mockups.md section 6, `<out>` = `<packet>/shots`, one per checklist frame). Do the same when `--no-approval` builds the recommended option. Then run
  the `## Implement steps` marked `(after approval)`.
- Asks for changes or answers questions: rework the plan (caller mode: run `plan.write` again
  with the change), refresh `plan.md` in the packet, and ask again.
- Says to stop: leave the worktree as it is, `<state> stage blocked "stopped by you"`, and say
  how to resume (`/workflow:autopilot` with no arguments, from the worktree).

## Phase 3: Build and verify

`<state> stage building`, then follow `build.gate` through `build.checkpoint` in caller mode,
with these overrides:

- **`build.ui-check`:** with `autopilot.ui_check_env` as the caller's environment prefix
  (caller mode section 1.5). Record the `ui_check:` result: `<state> set smoke
  <passed|failed|skipped>`, or `n/a` for `off`. A `failed` result after the skill's two fix
  attempts comes back `blocked`: `<state> stage blocked "UI check fails: <one line>"` and end
  the turn with what you found.
- **`build.docs`:** a doc conflict comes back `blocked`; the final message gives the two
  options.
- **`build.implement`:** a chosen mockup that can't be built as drawn comes back `blocked`, with
  what doesn't work and the options, rather than building something else.
- **`build.checkpoint`:** commits and pushes without asking in caller mode (unless
  `checkpoint_commits` is `never`). Record nothing; the branch holds it.
- **`build.report`:** keep it for the packet; no dev server reprint in caller mode.

## Phase 4: App check

In a remote session, follow "Remote sessions" (Phase 4) instead of this section.

`<state> stage sim-testing`. Decide which platforms apply from the branch diff, as
`/workflow:app-check` `app.decide` does (each `app_check.<platform>.paths` against `git diff
--name-only origin/<base_branch>...HEAD`), then keep only the ones this machine checks
(`app_check.by_host`, with the host found as app-check step 1.3 says). Set each platform that
doesn't apply, each one this machine doesn't check, and each one the repo doesn't configure, to
`n/a` now. Record the machine: `<state> set checkedOn '{"host": "<host>", "platforms": [<the
ones that apply here>], "notHere": [<the ones that apply but this machine doesn't check>]}'`
(lists of quoted names; `notHere` is `[]` when `by_host` is unset). Each `notHere` platform goes
under "Check these yourself" as "<Platform>: not checked on <host>; run `/workflow:app-check
<platform>` on a machine that checks it". No `app_check.platforms` at all: all three are `n/a`;
say under "Check these yourself" that nobody looked at the app.

For the platforms that apply, follow `/workflow:app-check` in caller mode with:

| Override | Value |
| --- | --- |
| `platforms` | the ones that apply on this machine, in `app_check.platforms` order |
| `checklist` | the plan's "What to check in the app" |
| `env.<platform>` | `autopilot.app_check_env` for ios and android |
| `panel` | `off` (nobody is watching; the checks work headless) |
| `shots` | `<packet>/shots` |
| `per_screen`, `max_shots` | `2-4`, `6` |
| `fix` | `allowed` |
| `mockup_checklist` | `mockups.checklist` from the state (only when `mockups.enabled` and a mockup was chosen) |

Its rules all apply (one platform run at a time, stop what it started, install nothing). On
top of them:

- **A bug found during the check:** end that platform's run, fix it, then run `fix-round` steps
  3 and 4 (`build.verify`, `build.ui-check` with the env prefix, `build.checkpoint`) before
  checking again. After two failed fix attempts on the same problem, the platform is `failed`;
  describe it under "Not done or risky". Don't loop.
- **A run that times out mid-check:** start a new one and continue (app-check's caller rule).
- **Mockup shots** (`mockup-*`) are not app screenshots: the per-platform cap and "delete the
  other shots" don't apply to them.
- Record each platform's result line as is: `<state> set platforms.<platform> <passed|failed|skipped|n/a>`
  (the first word of the line). Keep `n/a` (not meant for this machine or this change) apart
  from `skipped` (meant to run here, but a prerequisite was missing): only `skipped` means the
  check is unfinished.

**Mockup check** (`app.mockup-check`, after the last platform stops). It runs when the state has
`mockups.chosen` and `mockups.checklist`; otherwise `<state> set mockup_check n/a`. It compares
each `mockup-*` PNG in `<packet>/shots/` with the matching platform shots and writes
`<packet>/shots/mockup-check.md` (mockups.md section 7). Record the first word of its line:
`<state> set mockup_check <passed|failed|skipped|n/a>`.
- **A failure is a bug found in the app check:** fix the build to match (app-check's fix rules,
  then `fix-round` steps 3 and 4 as above), recheck the platforms the fix touches and compare
  again. Two attempts at most.
- **Still failing after two attempts:** `<state> set mockup_check failed`, write the packet and
  render the page (Phase 5 steps 1 and 3, so both images are on disk side by side), then `<state>
  stage blocked "Build doesn't match mockup <letter>: <n> of <m> lines"`. The final message lists
  the failing lines (`<frame>: <line>: <mark> on <platform>`), links the mockup PNG and the
  screenshot for each failing frame (markdown links, paths relative to the session's working
  directory; also send them with `SendUserFile` when it is available), and ends with `Fix it to
  match, keep the build as it is, or pick another option?` "Keep it as built" rewrites the
  failing checklist lines to the build (`plan.record-choice`, Key Decisions: `Departs from
  mockup <letter>: <what>, because you kept the build`), then `<state> set mockup_check passed`
  and Phase 5.
- **Skipped** (no PNG could be made, no platform reached the screen): say so under "Check these
  yourself".

## Phase 5: Review packet

1. Write `<packet>/summary.md` from [`packet-template.md`](packet-template.md). Write it for
   the product owner: what changes in the app, not in the code. "Try it yourself" is `cd
   <worktree> && <dev_server>`. When `<packet>/shots/mockup-check.md` exists, put each of its
   frame blocks under the screen it belongs to, as the template's "Mockup check" part shows.
2. `<state> stage ready-for-review` (before rendering, so the page shows it).
3. **Render the review page:** `<render>`. It writes `<worktree>/<review_dir>/review.html` with
   a copy of the shots (inside the worktree, because the artifacts tools only publish files
   under the session's folders), and prints the publish arguments as JSON: `file_path`, `files`
   and `url`. If it fails (for example the summary names a screenshot that isn't in `shots/`),
   fix the packet and run it again.
4. **Publish it as a private Artifact** with the `claude-artifacts` server (call its `guide`
   with topic `pages` once per session before the first publish):
   - `publish_files`, one entry per printed `files` value that isn't `null` (`as` = its key,
     `path` = its value), plus `{as: "index.html", path: <file_path>}`.
   - First publish: `title` = the page's title, `icon` `checklist`.
   - Later rounds: call `list_files` for the slug first (the tool asks for it before a
     republish), then republish to the same slug with its `base_version`, the same `as` paths,
     and `remove` = the printed keys whose value is `null` (shots dropped since the last round).
   - When the printed `url` is set but this conversation hasn't published it (the session was
     restarted or its context cleared, or `/workflow:sim-queue` published it): take the slug from
     that URL and republish to it as above. Never start a second page for the same branch.
   - Where the session has a desktop Artifact tool that takes `file_path` and a `files` map
     instead, pass the printed values as they are (its `null` entries remove dropped shots).
   - The page is private to the user. Don't share or pin it.
5. Save the link: `<state> set review.url "<url>"`. A board opens it from there. Once the run
   has a PR, `<state> sync-pr`.
6. If publishing fails or is refused, keep going: the packet on disk is the fallback. Say so in
   the final message.

The final message of the turn, short:
- The "What changes in the app" bullets.
- One line per platform result, the UI check line, and the mockup check line (when not `n/a`).
- "Not done or risky" items, if any.
- The review page link, or the packet path (`<packet>/summary.md`) if there is no page.
- On its own last line: `Approve and finish, or request changes?`

Note the commit the user reviews (`git rev-parse HEAD`); Phase 7 passes it to finish.

## Phase 6: Fix rounds

When the user asks for changes (in this session, or a board sends them):

1. `<state> stage fixing`. If the user asks for a different mockup option, `fix-round` step 2
   records it and its checklist (`plan.record-choice`); also `<state> set mockups.chosen
   <letter>`, `<state> set mockups.checklist ...`, `<state> set mockup_check pending`, and
   replace the `mockup-*` PNGs before building it. A requested layout change that departs from
   the chosen option rewrites the checklist lines it changes, the same way.
2. Make the changes and follow `fix-round` in caller mode (base drift check, `build.verify`,
   `build.ui-check` with the env prefix, `build.checkpoint`). A drift that changes the same
   logic comes back `blocked`.
3. Re-run Phase 4 for the screens and platforms the fix touches only. Replace their
   screenshots; keep the others. Run the mockup check again whenever a fix touched a screen that
   has a mockup frame, or the checklist changed.
4. Update `summary.md`: refresh every section the fix changed, and fill in "Changes since the
   last round" (the page shows the round number from the state file).
5. Back to `ready-for-review`, re-render and republish the page (Phase 5 steps 2-6, same page),
   and end with the same short final message.

## Phase 7: Finish

Only on the user's approval of **this** review (a reply in this session such as "approve", or a
board's approve message). Approval of the plan is not approval to merge.

1. `<state> stage finishing`.
2. Follow `/workflow:finish` in caller mode as `/workflow:finish --approved=<the reviewed
   commit>`: the approval stands in for `finish.commit`'s message question and `finish.merge`'s
   confirmation, under the conditions its "Approved runs" lists. Every other stop comes back
   `blocked`, and so does a failed condition (`needs-approval` with the reason): `<state> stage
   blocked "<reason>"` and end the turn with the question.
3. After `finish.pr`, record the PR: `<state> set pr '{"number": <n>, "url": "<url>"}'`.
4. After `finish.merge` and `finish.after-merge`, before `finish.cleanup` removes the worktree
   and the packet folder: `<state> stage done`, then re-render and republish the review page
   once (Phase 5 steps 3-4) so it shows "Merged" and the PR, and `<state> sync-pr`. Then let
   the cleanup run. The published page stays; only the local copies go.
5. Final message: the PR link, the issues labeled, and anything still to do by hand (each
   `never_run` step the branch needs) from the packet's "Not done or risky".

If the user declines the merge instead, `finish.merge` takes its declined branch: the PR stays
open, and `finish.cleanup`'s question about an open PR comes back `blocked`; keep everything
unless the user says otherwise.

---

## Remote sessions

Applies when `CLAUDE_CODE_REMOTE` is set. Read
[`../_shared/remote-sessions.md`](../_shared/remote-sessions.md) and the repo's `## Remote
sessions` section first: they cover the branch, GitHub access (`gh api` REST when `gh pr` and
`gh issue` fail) and local services. Every phase above still applies, with these overrides.

**Phase 1.**
- No worktree: `setup.worktree` prepares the session's own branch. The state file and packet
  live in this container under `<state_dir>/<branch>/`.
- Session id and name: call `get_session` (the `claude-code-remote` server) with no arguments
  and pass its id as `--cloud-session <id>` to `<state> init`. Leave `--session` out. Then name
  the session so a local session can address it: `set_session_title` to `autopilot #<issue>
  <short title>`, and `<state> set cloudSessionName "<that title>"`. Local sessions message a
  cloud session by the name `ListAgents` shows, which is its title.

**Phase 2.** Mockups work as locally; export the chosen PNG with Playwright (mockups.md section
6). The PNG stays in this container; `/workflow:sim-queue` re-exports it from `mockups.url`.

**Phase 3.** `build.ui-check` follows `ui_check.remote`. With `skip` (`skipped (remote
session)`): record `smoke` as `pending` when a path in `ui_check.paths` changed and the sim
queue is on (it runs it), else `skipped`.

**Phase 4.** `app_check.by_host` doesn't apply here (a remote session has no simulator);
`/workflow:sim-queue` applies it for the machine it runs on, and records `checkedOn`.
- **Web:** checked here only when `app_check.remote` is `web` (app-check runs it with
  Playwright); otherwise `skipped (remote session)`.
- **Mockup check:** runs here only on the web shots this session took (Playwright exports the
  mockup PNGs). When the branch goes to the sim queue, the queue runs it for every platform it
  checks and its result replaces `mockup_check`.
- **No ios or android path changed:** set both to `n/a` and go on to Phase 5 here.
- **App code changed and `sim_queue.enabled` is false:** set ios and android to `skipped
  (remote session)`, list them under "Check these yourself", and go on to Phase 5.
- **App code changed and `sim_queue.enabled` is true:** hand the branch to the sim queue, then
  stop:
  1. Push the branch. Open a **draft** PR into `base_branch` (`gh pr create --draft`, or the
     `gh api` call with `-F draft=true`): title as `/workflow:finish` writes it, body with
     `Closes #<N>` and the plan's Summary. `<state> set pr '{"number": <n>, "url": "<url>"}'`.
  2. Write `summary.md` from the packet template as far as the run knows it, plus a `## Sim
     test notes` section just before "Try it yourself": the plan's "What to check in the app"
     as a list, the sign-in user, and any data to seed or deep link to open (from `## App
     check`). `/workflow:sim-queue` checks exactly this list and deletes the section when it
     fills in the results. With a mockup checklist, the queue also runs the mockup check (from
     `mockups.checklist` in the state) for the platforms it checks; leave `mockup_check` at
     `pending` here.
  3. Labels: add `sim_queue.labels.needed` to the PR (create the four `sim_queue.labels` with
     `sim_queue.label_colors` if missing). When `sim_queue.waiting_label` is set, swap the
     issue's `issues.claim_label` for it.
  4. `<state> stage awaiting-sim`, then `<state> sync-pr`.
  5. Subscribe to the PR: `subscribe_pr_activity` (the `claude-code-remote` server). The
     queue's result comment wakes this session. If the tool is missing or says another agent
     watches the PR, say so in the final message: the user then wakes the run by replying here.
  6. End the turn with a short message: what was built, the PR link, and "Waiting for the sim
     queue (`/workflow:sim-queue` on a local machine)." No question: this is not a stop for the
     user.

**When the sim queue reports back** (a PR comment with `<!-- sim-queue:result ... -->` arrives,
a message from the queue's session, or the user says it ran):
1. `<state> pull-pr <n>`: takes the queue's check results, its filled-in `summary.md` and the
   review page link.
2. **Passed:** `<state> stage ready-for-review`, `<state> sync-pr`, and end with the Phase 5
   final message (the review page link comes from the state). Don't render or publish the page
   again: the queue did.
3. **Failed:** `<state> stage fixing`, then Phase 6 from its step 2, using the failure details
   in the queue's comment (what failed, on which platform, the steps and the log errors, or the
   mockup checklist lines that don't match). After
   verify passes, push, and hand back to the queue (step 3 above, with the PR's `failed` label
   swapped for `needed`), then steps 4-6. After two failed rounds on the same problem, `<state>
   stage blocked "<one line>"`, sync, and ask the user. For a mockup check that still fails, the
   stop's message and options are Phase 4's ("Still failing after two attempts"), with the
   review page link standing in for the image files.

**Phase 5, when the run gets here itself** (no app change, the sim queue off, or a fix round
that touched no ios or android path): render and publish as usual, then `<state> set review.url
<url>` and `<state> sync-pr`.

**Phase 6.** If the fix changes app code and the sim queue is on, it goes back through the
queue (as for a failure above) before the next review.

**Phase 7.** `/workflow:finish --approved=<sha>` with the remote adaptations: it marks the draft
ready, merges through REST when needed and deletes the remote branch; there is no worktree to
clean up. Also remove the `sim_queue.labels` from the PR and `sim_queue.waiting_label` from the
issue.

---

## Resuming

The user's replies continue the run in the same conversation. If the run was interrupted
(context cleared, session restarted, `/workflow:autopilot` with no arguments):

1. Run `<state> show` from the worktree. If you're not in one, find it with `git worktree
   list` and the folders in `<main checkout>/<state_dir>/`; if more than one could be this
   session's, ask which. If the state's `sessionId` isn't this session's (the run moved to a new
   session), record this one so a board follows it: `<state> set sessionId <id>` (Phase 1 step
   4 says how to get it).
   **A new remote session taking over a run** (the old one was archived, or
   `/workflow:sim-queue` started it for a failed check): check out the PR's branch (`git fetch
   origin <branch> && git checkout <branch>`) and work there, not on the session's own branch.
   Then `<state> pull-pr <n>`, record this session (`<state> set cloudSessionId <id>`, a new
   title and `cloudSessionName` as in Phase 1), `<state> sync-pr`, and subscribe to the PR.
2. Pick up at the stage it shows: `awaiting-sim` checks the PR's comments for a sim queue
   result ("When the sim queue reports back") and otherwise re-subscribes to the PR and waits;
   `awaiting-approval`, `ready-for-review` or `blocked` re-sends that stop's message;
   `building`, `sim-testing` or `fixing` re-runs that phase from its start (runs and servers
   from before are gone, or cleaned up by the next app-check run).

## Launching several at once

Each assignment gets its own session: `/workflow:autopilot <#issue> [--no-approval]`, or from a
project board. Parallel runs are safe because each has its own worktree, branch, plan file and
packet, `/workflow:implement` branches from `origin/<base_branch>` without touching the main
checkout, and `/workflow:finish`'s pull there is fast-forward only. Shared local resources
(simulators, a test stack, lanes in an e2e runner) are the bottleneck: the repo's runner should
queue (the `app_check_env` and `ui_check_env` prefixes give it time to wait). Where runs should
start (local or remote) and how many at once is project advice in `## Autopilot`.
