# Caller mode (shared skill reference)

How another skill (a *caller*, for example `/workflow:autopilot`, `/workflow:sim-queue` or a repo's own skill) runs the phases of
`/workflow:implement`, `/workflow:finish` and `/workflow:app-check` without dialogs, so a session can work with
nobody watching and stop only where the caller decides.

> Plain reference file, not an invocable skill.

**Off unless a caller asks for it.** A normal `/workflow:implement`, `/workflow:finish` or
`/workflow:app-check` run never enters caller mode. It applies only when a skill's own text says it follows one of these
skills "in caller mode" (or passes `--caller <name>` in the arguments). The caller's name is
used in the result lines below.

---

## 1. What changes in caller mode

1. **No dialogs.** Every `AskUserQuestion` and every STOP in the skill ends that phase instead
   and returns a result (section 3) with `status: blocked`, the one-line reason, and the
   options the dialog would have offered (recommended first). Never guess past it. The caller
   decides what to tell the user, waits for their answer, and runs the step again (or the next
   one) with that answer.
2. **Where the caller has already answered, there is no stop.** These defaults replace the
   dialogs they name:
   - `setup.issue`: the request names an issue: use it. A description with no issue: create
     the issue without searching (only when `issues.enabled`), unless the caller says to skip
     issue tracking.
   - `setup.claim` on an issue someone else already claimed: `blocked` (never take it over),
     before the worktree is created.
   - Session Guard, main checkout, a plan that matches the request: `blocked` with the plan's
     branch and worktree, unless the caller says to resume it.
   - `plan.approval`: return `status: needs-approval` with the plan file path (section 3). The
     caller shows the plan and gets the approval in its own way (or skips it), then runs
     `build.*` with the outcome: `approved`, `approved with mockup <letter>`, or the change
     the user asked for (rework the plan and return `needs-approval` again).
   - `build.checkpoint` with `checkpoint_commits: ask`: commit and push without asking (as
     `auto`). `never` still means never. The caller may pass `checkpoint: never` to override.
   - `/workflow:finish` approval of the commit message and PR title: use the drafted message.
   - `/workflow:finish` merge confirmation: only `--approved` (the user approved the finished
     work, see that skill's "Approved runs") or `--auto-merge=<sha>` (the user consented to
     auto-merge at the plan approval and the caller's gates all passed on `<sha>`, see "Auto-merge
     runs") stands in for it. Without either, `finish.merge` returns `needs-approval`.
3. **No dev-server message and no `cd` blocks.** Skip `setup.dev-server` and the reprint in
   `build.report`. Put the dev server command(s) in the result instead (`dev_server:` line);
   the caller shows them wherever it likes.
4. **Extra plan sections.** The caller may name more `###` sections for the plan. Add them
   after the ones from `## Plan sections` in workflow.md, filled in or `None`.
5. **Environment variables for the UI check.** The caller may give a prefix such as
   `E2E_HOLD_NEXT=1 E2E_LOCK_TIMEOUT=3600`; prepend it to `ui_check.command` for every run in
   this caller's session (see `_shared/ui-check.md`).
6. **Everything else is unchanged.** The hard rules (protected branches, no force-push, no
   `--no-verify`, never start dev servers on default ports, never print secrets) apply in full.
   Caller mode removes questions; it never removes a safety check. A check that would have
   asked now blocks.

---

## 2. Stable step names

Callers reference steps by these names, not by numbers, so the skills can be reordered
without breaking them. Each skill tags its steps with the same names in its text.

**`/workflow:implement`**

| Name | Step |
| --- | --- |
| `guard` | Session Guard |
| `setup.sync` | Fetch base (Phase 1 step 1) |
| `setup.type` | Pick the branch type |
| `setup.issue` | Resolve or create the issue |
| `setup.claim` | Check for an existing claim, then claim (when `claim_when: before_plan`) |
| `setup.decision-record` | Find the issue's decision record |
| `setup.names` | Branch and worktree names |
| `setup.worktree` | Create the worktree (remote sessions: prepare the session branch) |
| `setup.install` | Install, copy local files, `worktree_setup` |
| `setup.after-claim` | `## Implement steps` marked `(after claim)` |
| `setup.dev-server` | Print the dev server command (skipped in caller mode) |
| `plan.research` | Docs, patterns, lessons |
| `plan.conflict-risk` | Recent base commits, open PRs, other worktrees |
| `plan.mockups` | Mockups (only when `mockups.enabled`) |
| `plan.write` | Write the plan file |
| `plan.approval` | The approval dialog (`needs-approval` in caller mode) |
| `plan.record-choice` | Record the chosen mockup and its checklist |
| `build.gate` | Phase 3 gate and claim (when `claim_when: after_plan`) |
| `build.implement` | Implement the plan |
| `build.verify` | Run `verify` |
| `build.ui-check` | Run the UI check (only when `ui_check.command` is set) |
| `build.docs` | Docs sync |
| `build.checkpoint` | Checkpoint commit and push |
| `build.report` | Report |
| `fix-round` | A round of changes after the report (drift check, verify, UI check, checkpoint) |

**`/workflow:finish`**

| Name | Step |
| --- | --- |
| `finish.setup` | Roots, settings, guards, plan file, existing PR |
| `finish.sync` | Merge `origin/<base_branch>` into the branch, refresh dependencies |
| `finish.verify` | `(before verify)` finish steps and `verify` |
| `finish.review` | The configured review |
| `finish.docs` | Docs sync |
| `finish.lessons` | Lessons sweep |
| `finish.commit` | Final commit |
| `finish.pr` | Push and open (or update) the PR |
| `finish.merge` | Merge confirmation and merge |
| `finish.labels` | Issue labels after the merge |
| `finish.after-merge` | `## Finish steps` marked `(after merge)` |
| `finish.cleanup` | Worktree, branches, plan file, `cleanup_paths` |

**`/workflow:app-check`** (only when `app_check.platforms` is set; overrides and its own result
block are in that skill's "Caller mode" section). A caller that passes `platforms` applies
`app_check.by_host` itself, and keeps `n/a` (not meant for this change or machine) apart from
`skipped` (meant to run, but couldn't) when it records or gates on the results.

| Name | Step |
| --- | --- |
| `app.settings` | Load settings |
| `app.decide` | Platforms (path match, then `app_check.by_host` for this machine), checklist, screenshot folder |
| `app.start` | Prerequisites and start, per platform |
| `app.panel` | Simulator panel or browser (skipped in caller mode unless asked) |
| `app.check` | Drive the app, save screenshots |
| `app.stop` | End the run and confirm the cleanup, per platform |
| `app.mockup-check` | Compare the screenshots with the chosen mockup (only with `mockups.enabled` and a plan checklist) |
| `app.report` | Report and result block |

A caller may insert its own work between two named steps (for example "after `finish.merge`,
before `finish.cleanup`, update the review page"): the skill runs inside the caller's session,
so the caller's text and the skill's text are one sequence.

---

## 3. Results

Each phase (or a `blocked`/`needs-approval` stop) ends with a short block the caller can read
and record. Leave out lines that don't apply.

```
workflow: <implement|finish> <step name> <status>
status: done | blocked | needs-approval
reason: <one line, when blocked or needs-approval>
options: <the options the dialog would have offered, recommended first>
branch: <branch>
worktree: <path, or "none (remote session)">
plan: <plan file path>
issue: #<N>
decision_record: <comment url, or none>
mockups: <artifact url> chosen <letter>, or none (<reason>)
mockup_checklist: <nn> <slug>: <line>; <nn> <slug>: <line>; ... (after plan.record-choice, when there are mockups)
verify: passed | failed (<command>)
ui_check: passed | failed (<what>) | skipped (<reason>) | off
checkpoint: <short sha> <subject>, or none
pr: #<N> <url>
merged: yes | no
dev_server: <command>; <command>
```

`ui_check` uses exactly those four words first, so a caller can store it as is.
