# claude-workflow

A Claude Code plugin for a worktree-based feature workflow. One generic set of skills, set up
per repo by a small `.claude/workflow.md` file.

| Command | What it does |
|---|---|
| `/workflow:setup` | Writes this repo's `.claude/workflow.md` from what the repo already says about itself |
| `/workflow:gh-issues` | Lists open issues grouped by priority, leaving out claimed and merged ones |
| `/workflow:discuss <#issue or description>` | Talks an issue through without touching the repo, then posts a decision record on it that `/workflow:implement` follows |
| `/workflow:implement <description or #issue>` | Links an issue, creates a worktree branch, plans with you (following the issue's decision record, if any, with optional layout mockups), implements after approval, runs verify and an optional UI check |
| `/workflow:app-check [what] [ios\|android\|web]` | Starts the app the way the repo says (iOS Simulator, Android emulator or a browser), checks a changed screen by hand, saves screenshots, stops everything it started, and compares the screens with the plan's chosen mockup when there is one |
| `/workflow:autopilot <#issue or description> [--no-approval]` | Takes one issue from plan to a reviewed, app-checked branch with nobody watching, publishes a review page, and merges on your approval (or on its own when auto-merge is on and every gate passes). Off until a repo sets `autopilot.enabled` |
| `/workflow:sim-queue [#pr ...]` | Runs the iOS and Android checks that remote autopilot runs left for this machine, one branch at a time, and reports on each PR. Off until a repo sets `sim_queue.enabled` |
| `/workflow:commit` | Verified checkpoint commit and push on the current feature branch |
| `/workflow:finish [--approved]` | Lessons sweep, verify, review, sync with base, PR, merge after confirmation (or after an approval you already gave, with `--approved`, or an autopilot auto-merge whose gates all passed), automatic cleanup once merged |
| `/workflow:release` | Changelog, PR from the base branch into the release branch, merge, close shipped issues, tag |
| `/workflow:doc-audit` | Compares docs to code and walks you through each conflict |
| `/workflow:log-meeting <fathom link>` | Turns a Fathom recording into a meeting note with personal details removed, then files the issues you approve |

The plugin also ships a **protected-branch guard**: before any `git commit` or `git push` that
would land on a protected branch, Claude Code asks you first. It runs with whichever of `python3`, `python` or `py`
works (so it also works on Windows), and if none does it stays out of the way.

## Install

```
/plugin marketplace add jakescheele/claude-workflow
/plugin install workflow@claude-workflow
```

Or let a repo recommend it: `/workflow:setup` offers to add the plugin to the repo's
`.claude/settings.json`, and Claude Code then offers it to everyone who opens that repo.

## Per-repo settings

Each repo has `.claude/workflow.md`: YAML settings (base and release branches, branch naming,
verify commands, an optional UI check and app check, review, merge style, issue and priority labels, mockups,
autopilot and sim queue)
plus free-form sections (extra plan sections, implement and finish hooks, release steps, docs to
keep in sync, where lessons go, discussion topics, remote session setup, meeting notes folder). New features stay off until a repo's workflow.md turns them on. See
[`plugins/workflow/templates/workflow.md`](plugins/workflow/templates/workflow.md) for every
key and its default.

### Which machine checks which platform
`app_check.by_host` lets each machine check only the platforms it is meant for, for example iOS
on a Mac and Android on Windows:

```yaml
app_check:
  platforms: [ios, android, web]
  by_host: {mac: [ios, web], windows: [android, web]}
```

`/workflow:app-check`, `/workflow:autopilot` and `/workflow:sim-queue` find the machine with
`uname -s` (Darwin is `mac`, Linux and WSL are `linux`, Git Bash or MSYS on Windows is
`windows`). A platform the machine doesn't check reports `n/a (not checked on <host>)`, which is
different from `skipped (<reason>)` (meant to run, but a prerequisite was missing). A machine
with no key in `by_host`, or an empty `by_host`, checks every platform, as before. The Windows
detection hasn't been tried on a Windows machine yet.

### Autopilot auto-merge
Off by default. With it on, `/workflow:autopilot` needs one approval in the normal case: you
approve the plan (and mockup), and the run builds, tests, checks the app on this machine's
platforms, compares the build with the mockup, and merges into `base_branch` on its own when
every gate passes:

```yaml
autopilot:
  auto_merge:
    enabled: true
    allow_skipped_platforms: false   # a platform that was meant to run but couldn't blocks
    max_lines: 300                   # default: review_required_lines
```

The gates: your plan approval said the run would auto-merge (a `--no-approval` run never does),
verify passed on the final commit, the UI check passed or doesn't apply, every app check
platform passed or is `n/a`, the mockup check passed or is `n/a`, the code review found nothing,
the base branch merged cleanly, CI is green, nothing is left for you (no `never_run` step, no
`forced_stops` plan section or path, so database and function changes never auto-merge), the
diff is under `max_lines`, and the merged commit is the one that was checked. Any failed gate
stops for your review as before, with the failed gates at the top of the review page. Releases
stay manual: it never merges into `release_branch`, and a repo whose `base_branch` is its
default branch never auto-merges.

## Building on the skills
`/workflow:autopilot` and `/workflow:sim-queue` are built this way, and so can a repo's own skill:
another skill can run `/workflow:implement`, `/workflow:finish` and `/workflow:app-check` **in caller mode**: no dialogs,
each stop returned as `blocked: <reason>`, and stable step names (`plan.approval`,
`build.ui-check`, `finish.merge`, ...) to reference. See
[`plugins/workflow/skills/_shared/caller-mode.md`](plugins/workflow/skills/_shared/caller-mode.md).

Both skills also work in remote sessions (Claude Code on the web, phone or cloud, where
`CLAUDE_CODE_REMOTE` is set): no worktree, the session branch is synced onto the base branch, and
`gh api` REST calls stand in when `gh`'s GraphQL commands are refused. See
[`plugins/workflow/skills/_shared/remote-sessions.md`](plugins/workflow/skills/_shared/remote-sessions.md).

## Rules the skills follow
- The main checkout stays on the base branch. Every feature branch gets its own worktree.
- Nothing is committed to a protected branch. Work lands through pull requests.
- Hooks are never skipped (`--no-verify`).
- Merging, tagging, closing issues and deleting worktrees or branches each need your confirmation
  (`/workflow:finish --approved` carries an approval you gave earlier in the session, and only when
  the branch hasn't changed and every check is clean; an autopilot auto-merge carries your plan
  approval only when every gate passes).
- Your dev servers are never started or stopped by Claude; the command is printed for you. The one
  exception is `/workflow:app-check` (also run by autopilot and the sim queue), which starts its
  own run on a port outside your dev ports (never 8081 or 3000) and stops only what it started.
- Autopilot never merges without your approval of its review, unless the repo turns on
  `autopilot.auto_merge`, you approved the plan with auto-merge on, and every gate passes. It
  never runs the commands a repo lists under `autopilot.never_run`, and the sim queue never
  changes the branches it checks.

## Changing the plugin
Claude Code runs an installed copy from `~/.claude/plugins/cache/`, not a git checkout.
1. Change the skill on a feature branch, bump `version` in
   `plugins/workflow/.claude-plugin/plugin.json` and in the plugin's entry in
   `.claude-plugin/marketplace.json`, and merge it into `main` through a pull request.
2. On each machine, pick up the new version:
   ```
   claude plugin marketplace update claude-workflow
   claude plugin update workflow@claude-workflow
   ```
3. Start a new session (a running session keeps the skill text it already loaded).

To try a change before merging, point a session at the checkout with
`claude --plugin-dir ./plugins/workflow`.

## License
MIT
