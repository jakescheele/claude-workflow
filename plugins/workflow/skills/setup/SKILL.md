---
name: setup
description: Create or update this repo's .claude/workflow.md, the settings file every /workflow:* skill reads (branches, verify commands, review, issues, release steps). Run once per repo, or again to change settings.
---

# /workflow:setup: configure this repo for the workflow plugin

Writes `<repo root>/.claude/workflow.md` from the plugin template, filled in from what the
repo already says about itself. Nothing is committed: the file is left for the user's normal
branch and PR flow.

## 1. Find the repo

```bash
git rev-parse --show-toplevel
```
Store as `$REPO_ROOT`. If this is not a git repo, stop: the workflow plugin only applies to
git projects.

If `$REPO_ROOT/.claude/workflow.md` exists, read it, show the current settings as a short
table, and ask what to change (AskUserQuestion). Edit only those keys, then go to step 5.

## 2. Gather facts (read-only, no questions yet)

Read the template: `${CLAUDE_SKILL_DIR}/../../templates/workflow.md`.

Then collect, without changing anything:
- **Branches:** `git branch -r` and `git remote show origin` (default branch). Does `dev` exist?
  That gives `base_branch` (dev if it exists, else the default branch) and `release_branch`
  (the default branch when `dev` exists, else `none`).
- **Project CLAUDE.md:** branch naming (e.g. an issue number in branch names), protected
  branches, verify commands, merge style, "no Co-Authored-By" notes, docs it says to keep in sync.
- **Package manager and scripts:** lockfile (`package-lock.json` npm, `pnpm-lock.yaml` pnpm,
  `yarn.lock` yarn, `bun.lockb` bun) and `package.json` scripts: typecheck, lint, test, build.
  Also `tsconfig.json`, `astro.config.*`, `pyproject.toml`, etc. for non-npm projects.
- **Review agent:** `.claude/agents/code-review.md` present? Otherwise `review: builtin`.
- **Worktree files:** gitignored env files in the main checkout (`.env`, `.env.local`), for
  `copy_into_worktree`. List names only; never print their contents.
- **Issues:** `gh label list --limit 100` for `status:` labels. `issues.enabled` is true when
  the repo uses GitHub issues. Priority labels (`priority:high`, `P1`, `urgent` and the like)
  give `issues.priority_labels`, most urgent first; none found means `[]` (one flat list in
  `/workflow:gh-issues`). Labels such as `blocked` or `on hold` are candidates for
  `issues.triage_hide` (ask, don't assume).
- **Mockups:** leave `mockups.enabled: false` unless an old `discuss` skill or a shared
  `mockups.md` used them. Either way, look for a theme token file (a `ThemeContext`, a
  `theme.ts`, a CSS file with color custom properties, a Tailwind config) to suggest for
  `mockups.tokens`, and whether the app is phone, tablet or desktop for `mockups.frame`.
- **UI check:** a smoke or end-to-end script in `package.json` (`e2e`, `e2e:smoke`, `test:e2e`,
  Playwright or Maestro config) and an old implement skill that ran it only for certain paths.
  That gives `ui_check.command` and `ui_check.paths`; leave `command` empty when nothing like it
  exists. Rules for reading its output (what counts as skipped, where artifacts go) go into
  `## UI check`.
- **App check:** a script that starts the app and keeps it running for a hand check (`e2e:hold`,
  `e2e:hold:android`, a `--hold` flag, an old `sim-check` or similar skill), and a web app folder
  with its own dev server. For each platform found, read the script (or its docs) for: the line
  that means ready, a machine-readable line of `key=value` pairs (ports, device, stop path), the
  messages that mean failed versus skipped (missing tool, no free slot, timed out), how to stop
  it, and which paths are app code versus web code. That gives `app_check.platforms` and each
  platform's keys. Sign-in users, deep links, data queries, quirks and cleanup checks from the
  old skill go into `## App check`. Leave `platforms: []` when nothing like it exists. An old
  skill that checked iOS only on a Mac, or Android only on Windows, gives `app_check.by_host`.
- **Autopilot and sim queue:** an old `autopilot` (or similar) skill that runs implement and
  finish unattended, and an old `sim-queue` (or similar) that checks remote branches locally.
  They map to `/workflow:autopilot` and `/workflow:sim-queue`. Read them (and any state script
  next to them) for:
  - `autopilot.state_dir` (where its `state.json` folders live; keep that path if a project
    board reads it), `review_dir`, and `review_label` (the review page's eyebrow);
  - `autopilot.never_run`: commands it says an unattended run must never run (a migration push,
    a deploy, a reset of a shared database);
  - `autopilot.forced_stops`: what makes it wait for approval even with `--no-approval` (plan
    sections such as Database Changes go in `plan_sections`, folders such as edge functions in
    `paths`);
  - `autopilot.ui_check_env` and `app_check_env`: environment prefixes it puts in front of the
    smoke test and the hold commands (queue and time limits);
  - `sim_queue.labels`, `label_colors`, `waiting_label` (the issue label while a branch waits),
    `platforms`, the reused worktree's name and the lockfile it checks before installing;
  - project advice (where runs start, how many at once, lane limits) for `## Autopilot`, and
    which missing prerequisite stops the queue for `## Sim queue`;
  - and the usual hints: `checkpoint_commits: auto`, `cleanup_paths` for its state folder
    (`<state_dir>/<worktree name>`), `## Implement steps` hooks (a tracker sync after the claim).
  Another caller skill that doesn't match these can be rewritten on top of the plugin's caller
  mode (`skills/_shared/caller-mode.md`).
- **Remote sessions:** an old `web-session-adaptations.md` or similar. Project specifics
  (Docker, image registries, which services run there) go into `## Remote sessions`; the
  generic parts are already in the plugin.
- **Old per-repo skills:** existing `.claude/skills/{implement,finish,commit,release,doc-audit,log-meeting,gh-issues,discuss,autopilot,sim-check,sim-queue}`
  and `.claude/skills/_shared/`. Read them for project-specific steps (extra plan sections,
  release steps such as version bumps, builds or deploy checks, docs to sync, lessons files,
  meeting folders, labels a triage filter hides, topics a discussion must cover such as
  database or edge function impact, skills a discussion hands over to, mockup theme files) so
  they move into settings and the free-form sections (`## Discuss`, `## Mockups`, ...) instead
  of being lost.

## 3. Draft

Fill in the template. Keep its comments. Every value should trace back to a fact from step 2.
Where a fact was not found, keep the template default and add `# TBD: confirm` on that line.
Delete free-form sections that do not apply.

## 4. Review with the user

Show the full draft. Then list, in one short block:
- each value you inferred and where it came from
- every `TBD` line
- project-specific steps you carried over from old skills

If the repo uses issues, also ask (AskUserQuestion, one question each, skip what step 2
already settled): whether to turn on mockups for `/workflow:discuss` and the plan phase of
`/workflow:implement` (with the token file you found; with `app_check` on, it also turns on the
mockup check, which compares the built screens with the chosen option), and which extra topics every discussion
should cover (offer the ones step 2 found, for example database or deploy impact, as a
multi-select). Both default to off and empty. If step 2 found a UI check script, ask whether to
set `ui_check` (show the command and paths); it defaults to off. If it found a hold script or a
web dev server, ask whether to fill in `app_check` and `## App check` (show the platforms and
each start, ready, info and stop value); it defaults to off. With two or more platforms, also
ask which machine checks which (`app_check.by_host`). Offer, as the first option, iOS on a Mac
and Android on Windows, each plus web when web is a platform (`{mac: [ios, web], windows:
[android, web]}`); then "every platform on every machine" (`{}`, the default); then Other. A
web-only repo needs no question: leave `{}`. Never put the user's dev port
(8081, 3000, or a `dev_server` port) in it. If it found an autopilot or sim queue skill, ask
whether to turn on `autopilot` (and `sim_queue`), showing the `never_run` list, the forced
stops, the env prefixes and the labels you carried over; both default to off. Autopilot needs
`app_check` for its app checks (without it, the review says nobody looked at the app), and the
sim queue needs `app_check` entries for its platforms. When autopilot is on, also ask whether to
turn on `autopilot.auto_merge` (default off; recommend off for a repo's first autopilot runs).
Explain it in a few lines: a run whose plan the user approved with auto-merge on merges into
`base_branch` (never `release_branch`, and never at all when `base_branch` is the default branch)
only when every gate passes (verify, UI check, app check, mockup check, review, a clean base
merge, CI green, nothing left for the user, size under `max_lines`, the checked commit unchanged);
any failure stops for the user's review as before. Database and function changes never
auto-merge, so check that `forced_stops.plan_sections` and `forced_stops.paths` name them (for
example `[Database Changes]` and `[supabase/functions/]`). Also ask `allow_skipped_platforms`
(default false) and `max_lines` (default `review_required_lines`).

Ask (AskUserQuestion): "Write this to .claude/workflow.md?" with options to write it, or to
change something first. Loop until approved. Never write without a yes.

## 5. Write and finish

Write the file. Then check `.gitignore` both ways with `git check-ignore -v <path>`:
- `.claude/workflow.md` (and `.claude/settings.json` if step 5.1 is accepted) must NOT be
  ignored, or it never reaches git or new worktrees. Repos often ignore `.claude/*` with
  exceptions; offer to add `!.claude/workflow.md` (and `!.claude/settings.json`) next to them.
- `.claude/plans/` and the `worktree_dir` folder MUST be ignored; offer to add them if not. With
  `app_check` on, its screenshot folder (`app_check.shots`, default `.claude/app-check/`) must be
  ignored too. With `autopilot` on, `autopilot.state_dir` and `autopilot.review_dir` (defaults
  `.claude/autopilot/` and `.claude/review/`) must be ignored, and `cleanup_paths` should hold
  `<state_dir>/<worktree name>`.

Then offer, as separate yes/no questions, never done silently:

1. **Recommend the plugin to everyone who opens this repo.** Merge into
   `$REPO_ROOT/.claude/settings.json` (create it if missing, keep every existing key):
   ```json
   {
     "extraKnownMarketplaces": {
       "claude-workflow": { "source": { "source": "github", "repo": "jakescheele/claude-workflow" } }
     },
     "enabledPlugins": { "workflow@claude-workflow": true }
   }
   ```
2. **Old skill copies.** If step 2 found per-repo copies, say that they still work as
   `/implement` etc. alongside `/workflow:implement`, and suggest removing them in a separate
   PR once the plugin has been used here for a while. Do not delete them now.

End by printing the next step: commit `.claude/workflow.md` (and settings.json) on a feature
branch right away, e.g. by running `/workflow:implement add workflow plugin config`. Until that
merges, the main checkout's copy is untracked: tell the user not to edit it in the meantime,
because the merge replaces it.

Also look at `worktree_setup`: if old skills ran extra commands in each new worktree (seeding
local data, generating files), carry them over there.

## Rules
- Read-only until the user approves the draft.
- No em dash characters in anything you write; use commas, colons or parentheses.
- Never print secret values from env files.
