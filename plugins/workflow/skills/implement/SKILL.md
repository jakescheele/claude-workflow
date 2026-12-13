---
name: implement
description: Start a feature or fix in its own git worktree off the project's base branch, optionally link and claim a GitHub issue, write a plan for approval, then implement and verify it. Reads all project settings from .claude/workflow.md. Use when the user wants to build, fix, or change something in a repo set up with /workflow:setup.
argument-hint: "[feature description | #issue]"
---

# /workflow:implement

The user's request: $ARGUMENTS

Below, "the request" means that text (a feature description, or an issue reference like `#42`). Runs: Session Guard, Phase 1 Setup, Phase 2 Plan (needs approval), Phase 3 Implement. If there is no request and no active plan applies, ask the user what to build.

Steps carry stable names in backticks (`setup.issue`, `build.verify`, ...). Another skill can run these phases without dialogs by following them **in caller mode**: see "Caller mode" at the end.

## Step 0: Load settings

1. Find the main checkout (this works from inside a worktree too):
   ```bash
   MAIN_ROOT=$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")
   ```
2. Read `.claude/workflow.md` from the current worktree if you are in one (`git rev-parse --show-toplevel`), else from `$MAIN_ROOT`, falling back to `$MAIN_ROOT` if the worktree has none. `/workflow:finish` uses the same order, so a branch that edits workflow.md sees the same settings in both. If neither exists, STOP and tell the user: "This repo has no `.claude/workflow.md`. Run `/workflow:setup` first." Do nothing else.
3. Parse the YAML frontmatter. Keys left out take the defaults shown in the plugin template. Keep these in mind for the whole run: `base_branch`, `protected_branches`, `branch_pattern`, `worktree_dir`, `worktree_naming`, `install`, `copy_into_worktree`, `worktree_setup`, `dev_server`, `verify`, `ui_check.*`, `mockups.*`, `commit_trailer`, `checkpoint_commits`, `issues.*`. Also read the body sections `## Plan sections`, `## Implementation rules`, `## Implement steps`, `## Agents`, `## Docs`, `## Lessons`, and (only when their feature is on) `## UI check`, `## Mockups`, `## Remote sessions`, if present.
4. Read `$MAIN_ROOT/CLAUDE.md` (and any CLAUDE.md it points to). Its rules apply throughout.

Below, `<base>` means `base_branch` and `<wt_dir>` means `$MAIN_ROOT/<worktree_dir>`.

## Hard rules (apply in every phase)

- The main checkout (`$MAIN_ROOT`) always stays on `<base>`. Never run `git checkout`/`git switch` to a feature branch there. Fetching, and fast-forward pulling `<base>` there, is fine.
- Every feature branch lives in its own worktree under `<wt_dir>`. All edits happen inside that worktree.
- Never commit or push to a branch in `protected_branches`. Never force-push. Never use `--no-verify` (or skip hooks any other way). If a hook fails, fix the cause and retry.
- Ask before deleting anything: files, branches, worktrees, labels, issue comments.
- Never start a dev server or other long-running process. Print the command for the user instead. The one exception is `ui_check.command`, which the repo configured to start and stop what it needs itself (see `build.ui-check`).
- Never print or commit the contents of files listed in `copy_into_worktree` (they usually hold secrets).
- Any time you give the user a `cd` command, put it alone in its own fenced `bash` block with the fully resolved absolute path, unless `## Implementation rules` says how to format commands for this project.

**Remote sessions** (web, phone or cloud; `CLAUDE_CODE_REMOTE` is set): follow [`../_shared/remote-sessions.md`](../_shared/remote-sessions.md) and the repo's `## Remote sessions` section. In short: no worktree; in `setup.worktree`, merge `origin/<base>` into the session's own branch (or create the branch when the session sits on `<base>`); skip `setup.install`'s copy step and `setup.dev-server`; when `gh issue`/`gh pr` fail because GraphQL is refused, use the `gh api` REST calls listed there. In the Session Guard, treat this checkout as the feature's worktree: write its path on the plan's `Worktree` line, and do not stop because it is not under `<wt_dir>` or not on `<base>`. Everything else, including the plan file and approval, is unchanged.

---

## Session Guard (`guard`; run every time, before anything else)

1. List plan files with `find "$MAIN_ROOT/.claude/plans" -name '*.md' 2>/dev/null` (a bare `*.md` glob errors in zsh when there are none; plans can sit in subfolders when `worktree_naming` is `nested`). For each, read the `> **Worktree:**`, `> **Branch:**` and optional `> **Issue:**` header lines. Also run `git worktree list`: worktrees with no plan file (older or hand-made ones) are mentioned in one line, never touched.
2. Run `git branch --show-current` and `git rev-parse --show-toplevel`.
3. **Inside a worktree** (toplevel is under `<wt_dir>`): the current branch must match the plan whose `Worktree` is this directory. If it does not match, or no plan exists for it, tell the user "You're on `<current>` but the active feature here is `<expected>` at `<worktree>`." and STOP. Ask how to proceed; never continue silently on the wrong branch. If it matches and there is no request or the request refers to this work, resume at the right phase (Phase 2 if the plan is not approved yet, else Phase 3).
4. **In the main checkout:** if this conversation already set up a worktree for this work (an earlier message or a context summary names it), `cd` into it and run the guard again instead of starting over. If the current branch is not `<base>`, STOP and tell the user the main checkout should be on `<base>`; ask them how to proceed (do not switch it yourself if it has uncommitted changes). If active plans exist, list them in one line. If one matches the request (same issue or clearly the same work), ask via `AskUserQuestion`: `Resume <branch>` / `Start new work`. Resuming means `cd` into its worktree and continuing at Phase 2 or 3.
5. Otherwise this is fresh work: go to Phase 1.

---

## Phase 1: Setup (automated, except the questions noted)

1. **Sync base without leaving it** (`setup.sync`).
   ```bash
   git -C "$MAIN_ROOT" fetch origin <base>
   ```
   If the main checkout is on `<base>` and has no staged or unstaged changes to tracked files (untracked files don't count), also run `git -C "$MAIN_ROOT" pull --ff-only origin <base>` and report how many commits it moved, in one line. If that fails, warn and continue: the worktree is created from `origin/<base>` anyway. If `origin/<base>` does not exist, STOP and tell the user `base_branch` looks wrong.

2. **Pick the type** (`setup.type`), in this order: `fix` if it repairs broken behavior or mentions a bug; `docs` if only docs change; `chore` for config, tooling, dependencies, CI or repo housekeeping with no user-facing change; `refactor` if behavior stays the same; otherwise `feat`. The leading verb ("add", "update") does not decide it. If two fit equally, ask.

3. **Link an issue** (`setup.issue`; skip this step entirely if `issues.enabled` is false). Issue linking is required when `issues.required` is true or `branch_pattern` contains `<issue>`.
   a. **Resolve.** If the request names an issue (`#42`, `issue 42`), use it as `$ISSUE_NUM` and read its title with `gh issue view`. Otherwise search with 2 to 4 distinctive words from the description:
      ```bash
      gh issue list --state open --search "<key terms>" --json number,title,labels,assignees --limit 10
      ```
      Ask via `AskUserQuestion`. Options: each plausible match (`#N: title`), `Create new issue`, and `Skip issue tracking` (only when linking is not required).
   b. **Create** (only after the user picked it): `gh issue create --title "<from the request, without a conventional prefix like chore:>" --body "Tracked via /workflow:implement."`, adding `--label` from `issues.type_labels` for the type (if the type is listed there and the label exists; unlisted types get no type label) and `--milestone` when `issues.milestone` is set. Capture the number.
   c. **Block on an existing claim** (`setup.claim`). `gh issue view $ISSUE_NUM --json labels,assignees,comments`. If it already has `issues.claim_label`, STOP, show the latest claim comment (who, when, branch), and ask via `AskUserQuestion`: `Coordinate first` (abort) / `Pick a different issue` / `Take it over` (proceed and post a takeover comment).
   c2. **Find the decision record** (`setup.decision-record`). In the same comments, find the newest one whose body contains `<!-- decision-record -->` (posted by `/workflow:discuss`; fall back to a comment that starts with `## Decision record` if the marker was lost in an edit). A newer record supersedes older ones. Keep its full text as `$DECISION_RECORD` for Phase 2 and say in one line that you found it (date and comment URL). No record: go on as usual. When `/workflow:discuss` handed over in this same session, the record it just posted is the one.
   d. **Check the label exists:** `gh label list --search "<claim_label>"`. If it is missing, ask once before creating it.
   e. **Claim.** When `issues.claim_when` is `after_plan` (default), claim at the start of Phase 3, so a rejected plan leaves no stale claim. When it is `before_plan`, claim now, before planning, so two people cannot plan the same issue at once; if the plan is then rejected or abandoned, ask whether to remove the label and post a release comment.
      ```bash
      gh issue edit $ISSUE_NUM --add-label "<claim_label>"
      gh issue comment $ISSUE_NUM --body-file <tmp file>
      ```
      Comment body: first line `<!-- <issues.claim_marker> -->` (default `workflow-claim`; repos whose own tooling reads claim comments set their marker), then lines for author (`git config user.name`), started (ISO 8601 UTC), branch, and worktree path, plus any extra claim fields `## Implementation rules` asks for.

      Right after claiming (whenever it happens), run `setup.after-claim`: each `## Implement steps` bullet marked `(after claim)`, with `$ISSUE_NUM` and the branch at hand (see "Implement steps" below).
   f. Carry `$ISSUE_NUM` and its title forward to the plan header.

4. **Derive names** (`setup.names`). Slug: 3 to 6 meaningful words from the issue title (or the request), lowercase, joined with hyphens. Drop filler words and file names, turn punctuation (`.`, `/`) into word breaks rather than gluing words together, and never cut a word in half; keep it under 50 characters. State the branch name in the setup summary. Fill `branch_pattern` with `<type>`, `<slug>`, `<issue>`. Worktree name = branch with `/` replaced by `-` when `worktree_naming` is `flat` (default), or the branch name as is when it is `nested` (folders like `feat/x`). Worktree path = `<wt_dir>/<worktree name>`. If the branch already exists locally or on origin, or is in `protected_branches`, STOP and ask.

5. **Create the worktree** (`setup.worktree`) from the fresh remote base, without tracking base (remote sessions: prepare the session branch instead, as `../_shared/remote-sessions.md` section 2 says):
   ```bash
   git -C "$MAIN_ROOT" worktree add --no-track -b <branch> "<worktree path>" origin/<base>
   ```
6. **Install** (`setup.install`, which also covers steps 7 and 7b). Unless `install` is `none`, run it inside the worktree. Do not skip it for small or docs-only changes: the `verify` commands usually need it.

7. **Copy local files.** For each path in `copy_into_worktree` (relative to the repo root, subfolders allowed), copy `$MAIN_ROOT/<path>` to the same relative path in the worktree if the source exists, creating parent folders. Report which were copied or missing, never their contents.

7b. **Worktree setup.** Run each command in `worktree_setup` from the worktree root, in order (for example seeding local data). A failure is a warning, not a stop: report it and what it means, then continue.

8. **Print the dev server command(s)** (`setup.dev-server`; skip if `dev_server` is `none`, in a remote session, or in caller mode; it may be one command or a list). Prose line, then for each command a fenced `bash` block containing only:
   ```bash
   cd <worktree path> && <command>
   ```
   Tell the user to run each in its own terminal. Do not run them.

9. **Work from the worktree** (`cd` into it) for every later step.

---

## Phase 2: Plan (requires user approval)

**Decision record is binding.** If Phase 1 step 3c2 found a decision record (`$DECISION_RECORD`), the plan follows it: build what its Decision and In scope say, leave out its Out of scope, build the chosen option from its `### Mockups` section when it has one (no new mockups, whether or not `mockups.enabled` is on), and carry its Open questions into Key Decisions rather than settling them silently. The research below can still show the record is wrong or out of date (the code moved, a lesson it missed). Then depart from it only where you must, and list **every** departure under Key Decisions as `Departs from the decision record: <what the record says> -> <what the plan does>, because <reason>`. Its Approach sketch is a starting point, not a constraint: filling in detail is not a departure; changing scope, the chosen option or mockup, or the data approach is.

1. **Research** (`plan.research`, steps 1 to 3). Read the docs relevant to the change: those listed under `## Docs` in workflow.md, plus anything CLAUDE.md points to for this area.
2. Explore existing patterns (similar pages, components, modules, tests, migrations). Reuse a pattern before inventing one.
3. Grep the files listed under `## Lessons` for the subsystems you will touch; these hold past incidents.
4. **Conflict risk** (`plan.conflict-risk`). Once you know the planned files:
   ```bash
   git fetch origin <base>
   git log --oneline --since="14 days ago" origin/<base> -- <planned files>
   gh pr list --base <base> --state open --limit 50 --json number,title,author,files \
     --jq '.[] | "#\(.number) \(.title) (@\(.author.login)): \([.files[].path] | join(" "))"'
   git worktree list
   ```
   Read any recent `<base>` commit that touches the same logic: the plan must build on it, not redo or undo it. List open PRs and other worktrees touching the same files (skip this PR and this worktree).
5. **Mockups** (`plan.mockups`; only when `mockups.enabled` is true). If the plan changes the layout of anything a user sees, follow [`../_shared/mockups.md`](../_shared/mockups.md): decide whether mockups are needed and whether a decision record's choice already covers it (its section 1), build the options in the real theme (section 2), and publish them as one private Artifact (section 3). Fill in the plan's `### Mockups` with the link and one line per option, one marked `(Recommended)`, and `Chosen:` left for approval. No layout change: `### Mockups` says `None (<reason>)`.

Write the plan to `$MAIN_ROOT/.claude/plans/<worktree name>.md` (create parent folders for `nested` names) and show it to the user. It must start with this header so any later session can find the worktree:

```
> **Worktree:** `<worktree path>`
> **Branch:** `<branch>`
> **Issue:** #<number>: <title>            (omit when there is no issue)

## Implementation Plan
### Summary            (1 to 2 sentences)
### Files to Create    (path: purpose)
### Files to Modify    (path: what changes)
<one ### section per bullet under "## Plan sections" in workflow.md, each filled in or "None">
<in caller mode: one ### section per extra section the caller names, filled in or "None">
### Conflict Risk      (recent base commits, open PRs, other worktrees on the same files, or "None found")
### Docs Impact        (which docs need updating, or "None")
### Mockups            (only when mockups.enabled is true or the decision record has a ### Mockups: "None (<reason>)", or the page link, one line per option with "(Recommended)" on one, "Chosen: <filled in at approval>", and "Checklist: <filled in at approval>")
### Key Decisions     (chose X over Y, because Z. With a decision record: "Follows the decision record of YYYY-MM-DD", then one "Departs from the decision record: ..." line per departure, or "No departures", then its open questions)
### Implementation Order
```

**STOP and wait for explicit approval before writing any code** (`plan.approval`). Use `AskUserQuestion`: "Does this plan look good? Any changes before I implement?" Put the full plan, kept terse, in the `preview` of every option, titled `Plan: <branch> (issue #N)`. Options: `Approve (Recommended)`, up to two scope variants if there is a real choice (each with its own preview), and `Revise the plan`. On revise, update the plan file and ask again.

**When the plan has mockup options**, the dialog is also the mockup choice: the link goes in the question and there is one `Approve with <letter>: <name>` option per mockup, recommended first, as [`../_shared/mockups.md`](../_shared/mockups.md) section 4 says. After approval, record the choice (`plan.record-choice`, its section 5): `Chosen:` and the chosen option's `Checklist:` in the plan file, the `Built mockup ...` line under Key Decisions, and the one-line issue comment. The checklist is what `/workflow:app-check` compares the built screens with (`app.mockup-check`).

After approval (and the recorded choice), run each `## Implement steps` bullet marked `(after approval)`.

---

## Phase 3: Implement (after approval)

**Gate** (`build.gate`). Run the Session Guard. If not inside the worktree, find it from the plan's `Worktree` line (or `git worktree list`) and `cd` into it. If it no longer exists, STOP and tell the user to run `/workflow:implement` again. Do not recreate it silently.

**Claim the issue** now (Phase 1 step 3e), if one is linked, `issues.claim_when` is `after_plan`, and it is not yet claimed.

1. **Implement** (`build.implement`) the approved plan (and its chosen mockup, if `### Mockups` names one; if it can't work as drawn, stop and ask instead of switching quietly), following CLAUDE.md and every bullet under `## Implementation rules` in workflow.md. Use the project agents listed under `## Agents` when their condition applies; otherwise use a `.claude/agents/` agent only when it clearly fits a step.
2. **Verify** (`build.verify`). Run each `verify` command in order from the worktree root. Fix failures and rerun until all pass. If a command fails because the tooling does not exist yet, report it and ask whether to skip that gate or add the tooling.
2b. **UI check** (`build.ui-check`; only when `ui_check.command` is set). Follow [`../_shared/ui-check.md`](../_shared/ui-check.md): it runs only when the branch changes a path in `ui_check.paths`, after `verify` passes, and ends with one line: `UI check: passed`, `failed (...)` or `skipped (<reason>)`. Read the repo's `## UI check` section for how to read the command's output.
3. **Docs sync** (`build.docs`). Update the docs named in the plan's Docs Impact and any `## Docs` entry the change makes stale. If the code conflicts with a doc, STOP and ask: update the doc, or revert the code? Rerun `verify` (and the UI check, when it applies) if doc sync touched code.
4. **No review here.** `/workflow:finish` reviews the whole branch once, after syncing with base. Only run a review now if the user asks for one.
5. **Checkpoint commit** (`build.checkpoint`; skip if `checkpoint_commits` is `never`). Never checkpoint with a failing `verify` or an unfixed failed UI check. With `ask` (default), draft the commit message first, then ask via `AskUserQuestion` with the message in the question: `Commit and push (Recommended)` / `Commit only` / `Edit the message` / `Not now`. With `auto`, commit and push without asking after every passing verify (here and after each fix round), for repos whose preview builds track the branch; still never commit when verify fails. If committing:
   - `git branch --show-current` must match the plan's branch and must not be in `protected_branches`; otherwise STOP and run the Session Guard.
   - Run `git status --short` and check for secrets, files from `copy_into_worktree`, large binaries, or build output. Stage specific paths, not blindly.
   - Commit with a conventional subject matching the type (`feat: add follow button`). Add the `Co-Authored-By` trailer only if `commit_trailer` is true.
   - Push: first time `git push -u origin <branch>`, then `git push`. If push fails, warn and keep going.
   - Report one line: `Checkpoint: <short sha> <subject>`.
   - Then run each `## Implement steps` bullet marked `(after checkpoint)`.
6. **Report** (`build.report`) what was created and changed, doc updates, verify results, the UI check line (when `ui_check.command` is set), the chosen mockup (when there was one), and anything left open. When `app_check.platforms` is set and the branch changes a path one of its platforms covers, end with one line suggesting `/workflow:app-check` to look at the change in the running app (caller mode: leave it to the caller); when the plan has a mockup checklist, say that the app check also compares the screens with the chosen mockup. Re-print the dev server command (Phase 1 step 8 format) if one is configured, except in a remote session or caller mode.

## Follow-ups (`fix-round`)

Change requests after implementation happen in the same worktree, one round at a time:

1. **Base drift.** `git fetch origin <base>`. Get this branch's files (`git diff --name-only origin/<base>...HEAD` plus `git diff --name-only HEAD`) and run `git log --oneline HEAD..origin/<base> -- <those files>` (skip when the branch has no changes yet). If base has new commits on those files, say so in one line (commits and files). Don't merge now; `/workflow:finish` merges base. If a commit changes the same logic this round is editing, ask before continuing.
2. If the user asks for a different mockup option, record the new choice first (`plan.record-choice`: plan, checklist, Key Decisions, a new issue comment), then build it. A requested layout change that departs from the chosen option rewrites the checklist lines it changes (mockups.md section 5).
3. Make the changes, then `build.verify`, then `build.ui-check` for the files this round changed.
4. `build.checkpoint` (offered again with `ask`), then a short `build.report`.

The worktree and plan stay until `/workflow:finish`. Merging into `<base>` only ever happens there.

## Implement steps

Optional bullets under `## Implement steps` in workflow.md hook repo-specific work into this skill, for example mirroring the issue into another tracker. Markers say when each runs:

- `(after claim)`: right after the issue is claimed (`setup.after-claim`). Skipped when no issue is linked.
- `(after approval)`: right after the plan is approved and any mockup choice recorded.
- `(after checkpoint)`: after each checkpoint commit.

Add "when <paths> changed" to make a step conditional, as in `## Finish steps`. These steps are best effort: a failure prints a one-line warning and the run continues, unless the bullet says `(gate)`. Ask first before any step that deploys, deletes, or writes to a shared service the bullet doesn't name. No `## Implement steps` section: nothing runs.

## Caller mode

A caller (another skill, such as `/workflow:autopilot` or a repo's own skill) can run these phases without dialogs. The full contract is in [`../_shared/caller-mode.md`](../_shared/caller-mode.md): every STOP and `AskUserQuestion` returns `status: blocked` with the reason and options instead of opening a dialog, `plan.approval` returns `status: needs-approval`, `setup.dev-server` is skipped, and each phase ends with a result block (branch, worktree, plan, issue, mockups, verify, UI check, checkpoint) the caller can record. Its section 2 lists every step name in this file. A caller references those names, never step numbers.
