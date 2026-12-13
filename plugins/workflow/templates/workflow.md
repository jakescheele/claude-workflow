---
# .claude/workflow.md: per-project settings for the `workflow` plugin.
# Every /workflow:* skill reads this file first. Keys left out use the default shown.

base_branch: dev              # feature branches start here and PR back into it
release_branch: main          # /workflow:release PRs base_branch into this. Use "none" if the repo has one long-lived branch.
protected_branches: [main, dev]

# Branch names. Placeholders: <type> (feat|fix|refactor|docs|chore), <slug>, <issue>
branch_pattern: "<type>/<slug>"   # with issue numbers: "<type>/i<issue>-<slug>"
worktree_dir: .claude/worktrees   # worktree path = <worktree_dir>/<worktree name>
worktree_naming: flat             # flat: feat/x -> feat-x. nested: keep the folders (worktrees/feat/x, plans/feat/x.md)

install: npm install              # run inside a new worktree. "none" to skip.
copy_into_worktree: [.env.local]  # gitignored files copied from the main checkout into a new worktree
worktree_setup: []                # commands run in every new worktree after install, without asking (e.g. seed local data).
                                  # Failures warn, never stop. Only list commands you trust to run unattended; use project
                                  # dependencies (npx can download a missing package) and note any external services they call.
dev_server: [npm run dev]         # printed for the user; never started by Claude. Several allowed.

# Run in order before every commit. All must pass.
verify:
  - npx tsc --noEmit
  - npm test --if-present

# Optional slower check /workflow:implement runs after verify passes, at each checkpoint and fix round,
# only when the branch changes one of `paths` (e.g. an end-to-end smoke test). Off while command is "".
ui_check:
  command: ""                 # e.g. npm run e2e:smoke. May start with VAR=value pairs.
  paths: []                   # trailing / = folder, * and ** = globs, else exact path. [] = any change
  remote: skip                # in remote (web/cloud) sessions: skip | run

# Optional hand check of a changed screen in the running app (/workflow:app-check): start the project's
# own command (an e2e runner in hold mode, a dev server), drive the iOS Simulator, an Android emulator or
# a browser, save screenshots, stop what it started. Off while platforms is []. Notes in "## App check".
app_check:
  platforms: []               # in check order, any of: ios, android, web. [] = off
  # Which platforms each machine checks (host from `uname -s`: Darwin = mac, Linux = linux, Git Bash or
  # MSYS on Windows = windows). A run checks the path-matched platforms in this machine's list; the rest
  # report "n/a (not checked on <host>)", which never counts as an unfinished check. A machine with no
  # key here (or {} for the whole map) checks every platform above, as before. Example for an Expo app:
  #   by_host: {mac: [ios, web], windows: [android, web]}
  # and for a web-only app: by_host: {mac: [web], windows: [web], linux: [web]}
  by_host: {}
  remote: skip                # in remote sessions: skip | web (check web only, with Playwright if installed)
  shots: ""                   # screenshot folder, relative to the worktree; <run> = start time. "" = .claude/app-check/<run>
  max_shots: 6                # saved screenshots per platform
  ios:                        # android takes the same keys (device is then the adb serial)
    paths: []                 # changes that make this platform apply. trailing / = folder, globs ok. [] = any change
    start: ""                 # started in the background from the worktree root, e.g. npm run e2e:hold
    ready: ""                 # output text that means the app is ready to drive, e.g. "[e2e] HOLDING"
    info: ""                  # prefix of an output line of key=value pairs; each becomes a <key> placeholder
    failed: []                # output text meaning the start failed
    skip: []                  # output text meaning skipped, not failed (missing tool, queue timed out). Checked first
    stop: ""                  # ends the run, e.g. "touch <stop>". "" = stop the background task
    device: "<udid>"          # the simulator the checks drive
    url: ""                   # deep link base, e.g. exp://127.0.0.1:<metro_port>/--/
    log: ""                   # app or bundler log to read for errors, e.g. <artifacts>/metro.log
    prereqs: []               # commands that must succeed first, else skipped. Never installs anything
  web:
    paths: []
    dir: "."                  # folder the dev server runs in
    start: ""                 # dev server command with <port>, e.g. npx next dev -p <port>
    ports: "3100-3199"        # free port picked from this range; never 3000 or a dev_server port
    backend: shared           # shared: read-only, never submit forms | local: owned by the run
    prereqs: []

# Optional unattended runs (/workflow:autopilot): one issue from plan to a reviewed, app-checked branch,
# merged on your approval, with nobody watching in between. Runs implement, app-check and finish in caller
# mode. Off while enabled is false. Project notes in "## Autopilot".
autopilot:
  enabled: false
  state_dir: .claude/autopilot  # packet folders: <main checkout>/<state_dir>/<branch with / as ->. Git-ignored.
                                # Keep the default if a project board reads it. Keep it under .claude/ and add
                                # "<state_dir>/<worktree name>" to cleanup_paths, so finish removes it after the merge.
  review_dir: .claude/review    # rendered review page, inside the worktree. Git-ignored.
  review_label: ""              # eyebrow on the review page; "" = "<repo name> review"
  ui_check_env: ""              # prefix for ui_check.command in autopilot runs, e.g. E2E_LOCK_TIMEOUT=3600
  app_check_env: ""             # prefix for each app_check ios/android start, e.g. E2E_LOCK_TIMEOUT=3600 E2E_HOLD_MAX=900
  never_run: []                 # commands an unattended run never runs, e.g. [supabase db push]
  forced_stops:                 # with --no-approval, these still wait for your plan approval
    open_questions: true        # the plan's Open Questions is not "None"
    decision_record: true       # the plan departs from the issue's decision record
    conflict_risk: true         # an open PR or another worktree touches the same files
    plan_sections: []           # plan sections that stop when not "None", e.g. [Database Changes]
    paths: []                   # the plan changes one of these, e.g. [supabase/functions/]
  auto_merge:                   # merge into base_branch on its own (never release_branch) when every gate passes:
                                # your plan approval said so, verify, UI check, app check, mockup check, review,
                                # clean base merge, CI green, nothing left for you (never_run, forced_stops
                                # plan_sections and paths), size, unchanged. Any failure waits for your review.
    enabled: false
    allow_skipped_platforms: false  # true: a platform meant to run that couldn't (skipped) doesn't block
    max_lines: 300              # the diff must be under this; default: review_required_lines

# Optional queue (/workflow:sim-queue): remote autopilot runs hand their ios/android checks to a local
# machine through PR labels; the queue checks one branch at a time and reports on the PR. Off while false.
sim_queue:
  enabled: false
  platforms: [ios, android]     # checked in this order; each needs an app_check entry
  labels: {needed: "sim: needed", testing: "sim: testing", passed: "sim: passed", failed: "sim: failed"}
  label_colors: {needed: fbca04, testing: 1d76db, passed: 0e8a16, failed: d93f0b}
  waiting_label: ""             # issue label while a branch waits for the queue (swapped with claim_label); "" = none
  worktree: sim-queue           # reused worktree, <worktree_dir>/<worktree>
  lockfile: package-lock.json   # reinstall in that worktree only when this file changed; "" = always
  install: ""                   # install command there, e.g. npm ci; "" = install above

review: code-review           # project agent in .claude/agents to review the diff before commit,
                              # "builtin" for the /code-review skill, or "none"
review_required_lines: 300    # diffs this large always get a review, even if review is "none"

merge_method: squash          # feature -> base_branch: squash | merge | rebase
release_merge_method: merge   # base_branch -> release_branch

issues:
  enabled: true               # link work to GitHub issues
  required: false             # true: no branch without an issue
  claim_label: "status: in-progress"
  claim_when: after_plan      # after_plan: claim once the plan is approved. before_plan: claim first, so two people can't plan the same issue
  claim_marker: workflow-claim  # first line of claim comments is <!-- claim_marker -->; match it if your own tooling reads claims
  in_dev_label: "status: in-dev"   # set when merged to base_branch; issue closes at release
  type_labels: {feat: enhancement, fix: bug, docs: documentation}   # label for issues the skills create; unlisted types (chore, refactor) get none
  milestone: ""               # milestone for created issues, if the repo uses one
  priority_labels: [priority:critical, priority:high, priority:medium, priority:low]   # /workflow:gh-issues groups by these, most urgent first. [] for one flat list
  triage_hide: []             # extra labels /workflow:gh-issues leaves out (claim_label and in_dev_label always are)

# Mockups: private Artifact pages with 2-3 layout options, drawn in the app's theme. /workflow:discuss
# draws them for layout decisions; /workflow:implement draws them in the plan for layout changes and
# asks you to pick one in the plan approval, then writes a checklist from the chosen option. With
# app_check on, /workflow:app-check (and autopilot, the sim queue) compares the built screens with it.
mockups:
  enabled: false              # true turns them on in discuss and implement, and the mockup check in app-check
  tokens: ""                  # file with the theme tokens the page copies (CSS variables, a theme object), e.g. src/styles/theme.css
  frame: phone                # phone (390 x 844) | tablet (820 x 1180) | desktop (1440 x 900)

commit_trailer: true          # add the Co-Authored-By: Claude trailer to commits (not PRs). false if a deploy host rejects unknown co-authors (Vercel Hobby).
checkpoint_commits: ask       # during /workflow:implement: ask | auto (commit and push after each passing verify, e.g. for branch previews) | never
cleanup_paths: []             # extra git-ignored paths under .claude/ that /workflow:finish removes after a merge,
                              # with <branch> and <worktree name> filled in, e.g. [".claude/autopilot/<worktree name>"]

version_file: package.json    # where the release version lives ("none" if unversioned)
tag:
  enabled: true               # /workflow:release offers a GitHub release + tag after merge
  prefix: v                   # v1.4.0
  prerelease: false           # true marks the GitHub release as a pre-release (beta builds)
---

# Workflow notes

Free-form sections the skills read when present. Delete any that don't apply.

## Plan sections
Extra sections /workflow:implement adds to every plan, after "Files to Modify".
- Database Changes: migrations, RLS, or "None"

## Implementation rules
Project-specific rules to follow while implementing (beyond CLAUDE.md).

## Implement steps
Extra steps for /workflow:implement. Markers: (after claim), (after approval), (after checkpoint).
Best effort: a failure warns and the run goes on, unless the bullet says (gate).
- Mirror the issue into the team tracker (after claim)

## UI check
How to read ui_check.command's output (only read when ui_check.command is set): which messages
mean "skipped" rather than "failed", where failure artifacts are, what it must never touch.
- "No free lane" or a missing simulator: skipped, not failed
- Failure screenshots: .maestro/artifacts/

## App check
Project notes /workflow:app-check reads (only when app_check.platforms is set): sign-in users, how to
reach screens, data queries, known quirks, and checks to run after a stop.
- Signed in as qa_alex by default; E2E_USER=qa_sam before the start command picks another seed user
- Data: docker exec <db_container> psql -U postgres -d postgres -c "select ..." (reset on every run)
- After stop: the worktree has no .env.development.local; the simulator <udid> is shut down

## Autopilot
Project notes /workflow:autopilot reads (only when autopilot.enabled is true): where runs should start,
how many at once, extra lines for the review packet.
- Start runs in remote sessions by default; local only when the issue needs this machine beyond the app check
- The e2e runner has 2 lanes: with more local runs than lanes, the extra runs wait

## Sim queue
Project notes /workflow:sim-queue reads (only when sim_queue.enabled is true): which missing prerequisite
stops the whole queue.
- Docker not running or no iOS Simulator: stop the queue. No Android emulator: skip Android only

## Agents
Project agents (in .claude/agents) to use while implementing, and when.
- supabase: any migration, RLS or edge function change

## Finish steps
Extra steps for /workflow:finish. Markers: (before verify), (in PR checklist),
(after merge), (after cleanup). Add "when <paths> changed" to make a step conditional.
- Regenerate bundled assets when assets/ changed (before verify)
- Deploy changed Supabase edge functions (in PR checklist)

## Release steps
Extra steps for /workflow:release, in order. Markers:
(before merge) or (after merge): when it runs, default before merge.
(confirm): ask before running it. (gate): if it fails, stop the release.
- Bump the version in package.json (before merge) (confirm)
- Verify the production deploy at https://example.com (after merge)

## Docs
Which docs /workflow:finish keeps in sync and /workflow:doc-audit checks.
Mark a doc "(flag only)" to have changes reported to you instead of edited.
- docs/AGENT_GUIDE.md: how-to-find table. Code: src/app
- docs/project-specs/CONVENTIONS.md
- docs/business/ (flag only)
- TODO list: docs/TODO.md
- Skip in audits: docs/archive/, docs/notes/

## Lessons
Where /workflow:finish records durable lessons (incident causes, deploy traps, corrections).
- Platform gotchas: docs/project-specs/platform-gotchas.md

## Discuss
Settings for /workflow:discuss. All bullets optional.
Topic: an extra point every approach option must cover (scope and conflicts always are).
Research: extra places to read before asking questions.
Hand over: an extra skill to offer after posting the decision record, besides /workflow:implement.
- Topic: Database impact: new or changed tables, columns, RLS, RPCs, seed data
- Research: src/lib/database.types.ts for tables, supabase/migrations/
- Hand over: /workflow:autopilot (pass --no-approval only when the user asks)

## Mockups
Anything else mockup pages should match (only read when mockups.enabled is true).
- Font: Inter 400/500/600/700. Icons: lucide, 24px, 2px stroke
- Tokens: darkVars is the default theme, lightVars the alternate

## Remote sessions
Project setup for web, phone and cloud sessions (CLAUDE_CODE_REMOTE set), read by implement and finish.
- Start Docker first: pgrep -x dockerd || (dockerd > /tmp/dockerd.log 2>&1 &)
- No simulator here: leave the UI check to a local session

## Meetings
Settings for /workflow:log-meeting.
- Notes folder: docs/meetings/
- Index: docs/meetings/README.md
- Note format: model on the two most recent notes
- Related: link each note to docs/partnerships.md
