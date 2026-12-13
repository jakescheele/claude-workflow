# UI check (shared skill reference)

An optional, slower check that runs after `verify` passes, only when the branch touches the
paths it covers: an end-to-end smoke test, a simulator or browser run, a visual diff.
`/workflow:implement` runs it in `build.ui-check` and in every `fix-round`; `/workflow:finish`
puts its last result in the PR's test plan.

> Plain reference file, not an invocable skill.

**Off unless the repo turns it on.** It runs only when `.claude/workflow.md` sets
`ui_check.command`. Settings:

```yaml
ui_check:
  command: ""     # e.g. npm run e2e:smoke. Empty: no UI check. May start with VAR=value pairs.
  paths: []       # run only when the branch changes one of these. A trailing / means a folder,
                  # * and ** are globs, anything else is an exact path. [] means every change.
  remote: skip    # in remote sessions (CLAUDE_CODE_REMOTE set): skip | run
```

and an optional `## UI check` section in the body for how to read the command's output:
which messages mean "skipped" rather than "failed", where failure artifacts are written,
what to do on a failure, and anything it must never be allowed to do.

---

## 1. Decide whether it runs

1. `ui_check.command` empty: the result is `off`. Say nothing about it.
2. A remote session and `ui_check.remote` is `skip`: `skipped (remote session)`.
3. Get the branch's changed files: `git diff --name-only origin/<base>...HEAD`, plus
   `git diff --name-only HEAD` and `git ls-files --others --exclude-standard` (uncommitted
   work). In a `fix-round`, use only the files this round changed (the same commands against
   the last checkpoint, or the uncommitted ones when there is none).
4. `ui_check.paths` is not empty and no changed file matches: `skipped (<kind of change>
   only)`, for example `skipped (docs-only change)`.

Otherwise run it.

## 2. Run it

- From the worktree root (the session's checkout in a remote session).
- The command is `ui_check.command`, with any environment prefix a caller gave in caller mode
  (`_shared/caller-mode.md`) in front: `E2E_HOLD_NEXT=1 E2E_LOCK_TIMEOUT=3600 npm run e2e:smoke`.
- In the background when it can take more than a minute or two, then wait for it to finish
  before the checkpoint. Don't poll it in a tight loop.
- Never install anything it says is missing, never run another command it suggests in its
  output (it may take a default port or the user's dev server), and never stop, restart or
  kill a process you didn't start (other sessions' runs, the user's dev server). Follow the
  hard rules of the calling skill.

## 3. Read the outcome

- **Exit 0:** `passed`.
- **The command reports it could not start** (a missing tool or service, a busy shared
  resource, a lock it timed out on, a condition `## UI check` says means "skip"): `skipped
  (<its reason, one line>)`. This is not a failure and never blocks the work.
- **Any other non-zero exit:** a failure. Read what it left (the output, and the artifacts
  `## UI check` points to, such as screenshots or logs), then decide:
  - The change broke the app (a crash, missing data, broken navigation): fix the code, rerun
    `verify`, rerun the UI check.
  - The check is out of date because the branch changed copy, layout or test data on purpose:
    update the check's own files on this branch and rerun it.
  - Unclear, or it passes on a rerun with no change (flaky): report it, don't retry in a loop.
  After two failed fix attempts on the same problem, stop fixing and report `failed (<one
  line>)`. In caller mode that is `blocked`, and the caller decides.

## 4. Report it

One line in the step's report, always one of:

```
UI check: passed
UI check: failed (<what failed>)            (plus the fix, if one was made)
UI check: skipped (<reason>)
```

Nothing when the result is `off`. In caller mode the same value goes on the `ui_check:` line
of the result block. Never checkpoint with an unfixed `failed` result unless the user says to
(the same rule as a failing `verify`).
