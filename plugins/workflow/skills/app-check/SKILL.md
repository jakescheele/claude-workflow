---
name: app-check
description: Check a changed screen by hand in the running app (iOS Simulator, Android emulator or a browser for web), using the project's own start command, then save screenshots, stop everything it started and, when the plan has a chosen mockup, compare the screens with it. Settings come from app_check and the "## App check" section of .claude/workflow.md. Use when asked to test, try or look at a change in the app, or after a UI change the automated UI check doesn't cover.
argument-hint: "[what to check] [ios|android|web]"
---

# /workflow:app-check: look at a change in the running app

The user's request: $ARGUMENTS

Drives the real app to see a change working: the screen renders, taps do what they should, and
data lands where it should. The project says how to start the app (often an end-to-end runner in
"hold" mode that brings up its own backend, bundler and device), how to tell when it is ready, and
how to stop it. This skill starts it, drives it, saves screenshots and stops what it started.

`$ARGUMENTS` says what to check (a screen, a flow, an issue number) and may name platforms
(`ios`, `android`, `web`). With no description, check what the current branch changed. With no
platform, check every configured platform the change applies to (step 1).

This is the manual counterpart of `ui_check` (`_shared/ui-check.md`), which runs a fixed
automated flow. Both may use the same runner.

## Rules

- **Never touch the user's own servers.** Never start, restart or stop a dev server you didn't
  start, and never take a default port: 8081 (Metro), 3000 (Next.js), or any port in the repo's
  `dev_server` commands. The ports you use come from the start command's output (`info` line) or
  from `app_check.web.ports`, never from a guess.
- **Stop only what you started**, by the task or process id you got when you started it. Always
  end every run (step 6), also when a check fails, a step errors or you are interrupted.
- **Install nothing new.** A missing tool, device, image or app makes that platform `skipped`,
  with the reason. Never run an install command the output suggests. The only exception is the
  project's own dependencies in the worktree, with the repo's `install` command (step 2.3).
- **Read-only against shared data.** Write only to backends the start command owns (a local or
  per-run stack it resets). A site that talks to a shared or production backend is read-only:
  never submit a form or press a control that writes there.
- **Run from a worktree** (or a remote session's checkout), never the main checkout: a runner may
  write env files that a dev server in the main checkout would pick up.
- **One run at a time per worktree.** End one platform's run, and wait for its task to exit,
  before starting the next.
- Never call a state verified that you didn't actually look at.

## 0. Load settings

1. `ROOT=$(git rev-parse --show-toplevel)`; `MAIN_ROOT=$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")`.
2. Read `.claude/workflow.md` from `$ROOT`, falling back to `$MAIN_ROOT`. No file: STOP, "This
   repo has no `.claude/workflow.md`. Run `/workflow:setup` first."
3. From the frontmatter: `base_branch`, `dev_server`, `app_check` (defaults below) and
   `mockups` (`enabled`, `frame`; only for step 7). From the
   body: `## App check` (project notes: sign-in users, deep link format, how to reach screens,
   data queries, known quirks, extra cleanup checks). Read `$MAIN_ROOT/CLAUDE.md`; its rules
   apply.
4. **Off unless configured.** If `app_check.platforms` is missing or `[]`, STOP: "App check is
   not set up for this repo. Add an `app_check` block to `.claude/workflow.md` (see the plugin
   template), or run `/workflow:setup`." Nothing else in this file runs.

Settings (template defaults):

```yaml
app_check:
  platforms: []          # in check order: ios, android, web. [] = off
  by_host: {}            # platforms each machine checks: {mac: [...], windows: [...], linux: [...]}. {} = all, everywhere
  remote: skip           # remote sessions: skip | web (web only, with Playwright)
  shots: ""              # screenshot folder; "" = <worktree>/.claude/app-check/<run>
  max_shots: 6           # per platform
  ios:                   # same keys for android
    paths: []            # changes that make this platform apply; [] = any change
    start: ""            # started in the background from the worktree root
    ready: ""            # output text that means the app is up and ready to drive
    info: ""             # prefix of an output line of key=value pairs
    failed: []           # output text meaning the start failed
    skip: []             # output text meaning skipped (prerequisite missing, queue timed out)
    stop: ""             # ends the run; "" = stop the background task
    device: "<udid>"     # the simulator UDID or name (android: adb serial)
    url: ""              # app URL for deep links, e.g. exp://127.0.0.1:<metro_port>/--/
    log: ""              # app or bundler log to read for errors
    prereqs: []          # commands that must succeed first, else skipped
  web:
    paths: []
    dir: "."             # folder the dev server runs in
    start: ""            # dev server command with <port>, e.g. npx next dev -p <port>
    ports: "3100-3199"   # free-port range; never the user's dev port
    backend: shared      # shared (read-only) | local (owned by the run)
    prereqs: []
```

**Placeholders.** In `stop`, `device`, `url` and `log`, `<key>` is replaced by the value of
`key=` on that platform's `info` line (values may be quoted: `device="iPhone 17 Pro"`). `<port>`
in web settings is the port picked in step 2. In `shots`, only `<worktree>` (`$ROOT`, also the
base for a relative path) and `<run>` (the time this skill started, `YYYYMMDD-HHMMSS`) apply.

## 1. Decide what runs

1. **Remote session** (`CLAUDE_CODE_REMOTE` set, see `_shared/remote-sessions.md`): iOS and
   Android are `skipped (remote session: no simulator)`. Web runs only when `app_check.remote` is
   `web`; otherwise `skipped (remote session)`. If nothing is left, report and stop.
   `app_check.by_host` doesn't apply in a remote session (it has no simulator either way).
2. **Changed files:** `git diff --name-only origin/<base_branch>...HEAD`, plus `git diff
   --name-only HEAD` and `git ls-files --others --exclude-standard`.
3. **Platforms:** the ones named in `$ARGUMENTS`, else every entry of `app_check.platforms` whose
   `paths` match a changed file (same matching as `ui_check.paths`: a trailing `/` is a folder,
   `*` and `**` are globs, `[]` matches anything). The rest are `n/a (<kind of change> only)`.
   Then keep only the ones this machine checks (see "This machine" below); the ones it drops
   are `n/a (not checked on <host>)`. Platforms named in `$ARGUMENTS` are kept even when
   `by_host` leaves them out: the user asked for them. For a bug that shows on one platform
   only, reproduce it there first, then check the others after the fix.

   **This machine.** Only when `app_check.by_host` is set and not `{}`. Find the host name:

   ```bash
   case "$(uname -s 2>/dev/null)" in
     Darwin) HOST=mac ;;
     Linux) HOST=linux ;;
     MINGW*|MSYS*|CYGWIN*) HOST=windows ;;
     *) case "${OS:-}${OSTYPE:-}" in *Windows_NT*|*msys*|*cygwin*|*win32*) HOST=windows ;; *) HOST=unknown ;; esac ;;
   esac
   echo "$HOST"
   ```

   - `by_host.<HOST>` exists: this machine checks only the platforms in that list (a list may
     be `[]`: nothing is checked here). A name that isn't in `app_check.platforms` is ignored.
   - `by_host` unset or `{}`, `HOST` is `unknown`, or `by_host` has no key for `HOST`: every
     platform in `app_check.platforms`, as before `by_host` existed. A platform that can't run
     here then ends `skipped (<reason>)` at its prerequisites, which is safer than silently
     calling it `n/a`.
   - WSL reports `Linux` and gets the `linux` list.

   **`n/a` and `skipped` mean different things.** `n/a (<reason>)` is "not meant to run here":
   the change doesn't touch the platform, or this machine doesn't check it. `skipped
   (<reason>)` is "meant to run here, but couldn't": a prerequisite failed, a tool or device is
   missing, a queue timed out. A caller that gates on the results (for example an automatic
   merge) treats `skipped` as unfinished and `n/a` as fine, so never use `n/a` for a platform
   that should have run.
4. **What to check:** from the request, the issue, the plan's test notes (`.claude/plans/...`),
   or the diff. Write a short checklist: the screens the change touches and, for each, the
   states below (step 4). Keep it; the report follows it.
   **Mockup checklist.** When `mockups.enabled` is true and the plan's `### Mockups` has a
   `Chosen:` option and a `Checklist:` (or the caller passes `mockup_checklist`), add one item
   per checklist frame: the screen in the frame's state (`01 event-detail`, `02
   event-detail-empty`), to be saved as a screenshot on every platform checked. Step 7 compares
   them with the mockup. Otherwise step 7 is `n/a`.
5. **Screenshot folder:** the caller's folder, else `app_check.shots`, else
   `$ROOT/.claude/app-check/<run>/`. Create it. It must be inside the session's folders so the user can open
   the files, never the scratchpad or `/tmp`. Check it is git-ignored (`git check-ignore -q
   <folder>`); if not, warn once and never stage it.

Take a baseline for the cleanup check: `git status --porcelain > <scratch>/before.txt`.

## 2. Start the app

For each platform, in `app_check.platforms` order, one at a time:

1. **Prerequisites.** Run each `prereqs` command; any failure: `skipped (<command> failed)`, go
   to the next platform. Typical ones: `docker info`, `xcrun simctl list devices`, `adb
   version`.
2. **iOS and Android.** Run `start` in the background from `$ROOT`, with any environment prefix
   a caller gave in front (`E2E_LOCK_TIMEOUT=3600 E2E_HOLD_MAX=900 npm run e2e:hold`). Note the
   task id. Wait for its output to contain `ready`, without a tight polling loop (a Monitor on
   the output file, or the task's completion notice):
   - A `skip` text (checked before `failed`, since a runner often prints both kinds through the
     same error prefix): `skipped (<that line>)`. Nothing to stop once the task has exited, but
     still do the cleanup check (step 6).
   - A `failed` text, or any other exit before `ready`: read the error and any artifacts folder
     it prints. If the change broke the app, that is the finding (step 4's bug rules); otherwise
     report it as `failed (start: <one line>)`.
   - Once `ready` shows, read the latest `info` line into placeholders. Every value the steps
     below use (device, ports, URLs, stop path, log path) comes from it, never from an earlier run
     or a lane number you assume. Two platforms can land on different devices and ports.
3. **Web.**
   1. If `<dir>/node_modules` is missing and the repo's `install` setting covers it, run that
      install in `<dir>`. Copy gitignored env files the main checkout has there (names from
      `copy_into_worktree`) if the worktree lacks them. Never print their contents.
   2. Pick the first free port in `ports`: `lsof -nP -iTCP:<port> -sTCP:LISTEN` prints nothing,
      and it is not 3000 or a port in `dev_server`.
   3. Start `start` with `<port>` filled in, in the background from `<dir>`. Note its PID. Wait
      until `curl -s -o /dev/null -w '%{http_code}' http://localhost:<port>/` answers.
   4. `backend: shared` means read-only for the whole check.

## 3. Watch it (optional)

Skip this step in caller mode or when the caller says no panel.

- **iOS:** call the iOS Simulator tool's `attach` for `<device>` so the user can watch. Your own
  screenshots, taps and typing work without it.
- **Android:** no panel tool; the emulator window is on the user's screen.
- **Web:** open `http://localhost:<port>` in the built-in browser (`mcp__Claude_Browser__*`).

## 4. Check it

Follow the checklist. Read `## App check` for project-specific ways to reach screens, sign-in
users, seed data, data queries and known quirks before the first tap.

**Getting to a screen**
- By tapping from the start screen, the way a user would. Prefer this for flows.
- By deep link (`url` + route), for screens that take params. Open it only once the app has
  finished loading; a cold start can drop it. URL-encode params with a script, and keep them
  short (strip null, false and empty fields). If the screen is already open with other params,
  go back first.
  - iOS: `xcrun simctl openurl "<device>" "<url><route>?<params>"`
  - Android: `adb -s <device> shell am start -a android.intent.action.VIEW -d "<url><route>?<params>"`

**Driving**
- Take a screenshot after each action and look at it before the next one. Pass `scale` around
  0.4 when you don't need small text.
- **iOS:** the iOS Simulator tool (screenshot, tap, swipe, text). Taps use the coordinate space
  the tool reports; take a fresh screenshot before the first tap and after any rotation. Type one
  or two characters per `text` call; long strings can drop characters.
- **Android:** `adb -s <device> exec-out screencap -p > <scratch>/shot.png` and read the file;
  `adb -s <device> shell input tap <x> <y>`; `input swipe <x1> <y1> <x2> <y2> 300`; `input text
  <text>` (spaces as `%s`). Coordinates are screen pixels, read straight off the full-size
  screenshot.
- **Web:** the built-in browser, at desktop and phone width (`resize_window` presets).
- **Stale bundle:** if a code change doesn't show after a hot reload, restart the app the way
  `## App check` says (for example terminate the client app and reopen `url`).

**Check every state the change touches**
- the first render;
- each control, plus the error path (bad input, an impossible value);
- what the change fills or saves elsewhere on the screen;
- undoing or changing a choice;
- the data saved, when the run owns a backend: query it the way `## App check` says.

Read `log` (when set) for errors and red-screen causes. Remove any temporary logging you add
before you finish.

**A bug found during the check**
- Default: end the run (step 6), fix it, rerun the `verify` commands, start again and recheck.
  After two failed fix attempts on the same problem, record the platform as `failed` and stop
  fixing.
- When the caller says report only (`fix: report`): change nothing. Note what failed, the steps
  from the start screen, what you expected and saw, the log's error lines, and save the
  screenshot of the failure. Then end the run and go on.

**Saving screenshots.** Tool screenshots come back to you only; nobody else sees them. Save each
state a reviewer needs (the new UI, each error message, the saved result) to a file at the
moment it is on screen, named `<platform>-<nn>-<slug>.png` in the order to look at them
(`ios-02-set-times-after-save.png`):
- iOS: `xcrun simctl io "<device>" screenshot "<shots>/ios-01-<slug>.png"`
- Android: `adb -s <device> exec-out screencap -p > "<shots>/android-01-<slug>.png"`
- Web, on a Mac: headless Chrome, desktop and phone width:
  ```bash
  CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
  "$CHROME" --headless=new --hide-scrollbars --window-size=1280,1600 --screenshot="<shots>/web-01-<slug>-desktop.png" "http://localhost:<port>/<path>"
  "$CHROME" --headless=new --hide-scrollbars --window-size=390,844 --screenshot="<shots>/web-02-<slug>-mobile.png" "http://localhost:<port>/<path>"
  ```
  In a remote session, use the project's Playwright (`npx playwright screenshot --viewport-size
  1280,1600 <url> <file>`, then `390,844`) only if it is already installed; otherwise skip the
  files and say so. Pages behind a sign-in can't be shot this way: list them under "not checked".
- For each mockup checklist frame (step 1.4), save one shot of that screen in that state with
  the frame's slug in its name (`ios-03-event-detail-empty.png`); for web, a phone frame needs
  the `-mobile` shot and a desktop frame the `-desktop` one. These count towards `max_shots`.
- Keep at most `max_shots` per platform (2-4 per changed screen). Skip the start screen unless
  the change is there. Delete the extra shots you took.
- Shrink them afterwards: `sips -Z 1200 "<shots>"/*.png` (macOS; skip elsewhere).

## 5. Data

Data written to a backend the run owns needs no cleanup when the next run resets it (say so in
`## App check`). Never point the app at a shared backend to "check for real".

## 6. Stop (always)

For each platform you started:

1. **iOS and Android:** run `stop` with placeholders filled in (for example `touch <stop>`). Empty
   `stop`: stop the background task by its id. Wait for the task to exit (about 30 seconds); if
   it doesn't, stop the task.
2. **Web:** `kill <pid>` of the server you started, then confirm the port is free.
3. **Confirm the cleanup:**
   - nothing listens on any port from the `info` line or the web port: `lsof -nP
     -iTCP:<port> -sTCP:LISTEN` prints nothing;
   - `git status --porcelain` matches the baseline apart from your intended changes (a runner's
     env file or artifacts left behind show up here);
   - each check under "After stop" in `## App check` (for example a simulator shut down).
4. If something was left (the task was killed before its own cleanup ran), clean up only what
   your run demonstrably created, as `## App check` describes, and only a process whose command
   matches what you started. Otherwise report it and leave it.

## 7. Compare with the mockup (`app.mockup-check`)

Runs once, after every platform has stopped, on the saved screenshots. Only when `mockups.enabled`
is true and the plan (or the caller) gives a chosen option and its checklist; otherwise the
result is `n/a (no mockup checklist)` (or `n/a (mockups off)`), and nothing else here runs.

Follow [`../_shared/mockups.md`](../_shared/mockups.md) section 7:
1. Find the mockup PNGs `mockup-<nn>-<slug>.png` in the screenshot folder. Missing: export them
   there from the plan's mockup page as its section 6 says (`<out>` = the screenshot folder).
   These files don't count towards `max_shots`.
2. For each frame and each platform that was checked (`passed` or `failed`; not `skipped`, and
   not `n/a`, which includes the platforms `by_host` leaves to another machine), read
   the mockup PNG and that platform's matching shot together and mark each checklist line
   `matches`, `moved: <where>` or `missing`, plus `extra: <element>` lines. A platform with no
   matching shot (the screen couldn't be reached, the run failed before it): its lines are
   `missing`, and say why.
3. Write `<shots>/mockup-check.md` in the format section 7 shows.
4. **A failure** follows step 4's bug rules: with `fix: allowed` (the default), fix the build to
   match, rerun `verify`, start that platform again (step 2), retake the shot (step 4), stop it
   (step 6) and compare again; two attempts at most, then the result stays `failed`. With `fix:
   report`, change nothing and report the failing lines. Never edit the checklist to make it
   pass. If the mockup can't be built as drawn, say so and ask (caller mode: `blocked`).

One result line:

```
Mockup check: passed | failed (<n> of <m> lines: <first failing line>) | skipped (<reason>) | n/a (<reason>)
```

## 8. Report

Tell the user:
- what you checked and what you saw at each step, with the key values (dates, labels, counts);
- anything that looked wrong, and whether you fixed it;
- what you did not check (a control you didn't press, a platform skipped and why, a real device).

One line per platform, then the mockup check line (step 7) with its failing lines, if any:

```
App check (ios): passed | failed (<what>) | skipped (<reason>) | n/a (<reason>)
Mockup check: passed | failed (<n> of <m> lines: <first failing line>) | skipped (<reason>) | n/a (<reason>)
```

When `by_host` is set, add one line first: `Checked on <host>: <platforms>` (for example
`Checked on mac: ios, web`).

Show the screenshots, except in caller mode (the caller shows them):
- Send them with `SendUserFile` (`display: "render"`, `status: "normal"`), all in one call, in
  file-name order, with a one-line caption. Skip this where the tool isn't available.
- Link each one in the report as a markdown link with a path relative to the session's working
  directory. A bare path in backticks is not clickable.

## Caller mode

Another skill (for example `/workflow:autopilot`, or `/workflow:sim-queue` checking remote branches) can
run this skill without dialogs, as `_shared/caller-mode.md` describes, by saying it follows
`/workflow:app-check` in caller mode. The caller may set, and these override workflow.md:

| Override | Effect |
| --- | --- |
| `platforms: [ios, android]` | Check only these, in this order. The caller has already applied `by_host`; don't filter again, but still say which host ran them |
| `checklist: <text or file>` | What to check, instead of step 1.4 |
| `env.<platform>: <VAR=value ...>` | Prefix for that platform's `start` (queue and time limits) |
| `panel: off` | Skip step 3 |
| `shots: <folder>` | Screenshot folder (naming stays `<platform>-<nn>-<slug>.png`) |
| `max_shots: <n>`, `per_screen: <a-b>` | Screenshot caps |
| `fix: report` | Report bugs, change nothing (see step 4) |
| `fix: allowed` | Default: fix, rerun `verify`, recheck, two attempts at most |
| `mockup_checklist: <text or file>` | The chosen option's checklist (mockups.md section 5), instead of the plan's |
| `mockup_page: <url>` | The mockup page to export missing `mockup-*` PNGs from, instead of the plan's |

In caller mode: no `AskUserQuestion` (a question becomes `status: blocked` with the reason), no
panel unless the caller asks, no `SendUserFile`, and a run that times out mid-check is started
again and the check continues. Every safety rule above still applies.

**Step names** (for "after `app.stop` of ios, before `app.start` of android ..."): `app.settings`,
`app.decide`, `app.start`, `app.panel`, `app.check`, `app.stop`, `app.mockup-check`, `app.report`.

**Result**, one block per run:

```
workflow: app-check app.report done
status: done | blocked
reason: <one line, when blocked>
host: mac | windows | linux | unknown | remote
ios: passed | failed (<what>) | skipped (<reason>) | n/a (<reason>)
android: passed | failed (<what>) | skipped (<reason>) | n/a (<reason>)
web: passed | failed (<what>) | skipped (<reason>) | n/a (<reason>)
shots: <folder>: <file>, <file>, ...
bugs: <platform>: <one line> (steps, expected, saw, log errors, shot file), or none
fixed: <short sha> <subject>, or none
mockup_check: passed | failed (<n> of <m> lines: <first failing line>) | skipped (<reason>) | n/a (<reason>)
mockup_result: <shots>/mockup-check.md, or none
cleanup: clean | <what was left>
```

Each platform line and the `mockup_check` line start with exactly one of those four words, so a
caller can store them as is. Leave out platforms the repo doesn't configure. `host` is the
machine name from step 1.3 (`remote` in a remote session), also when `by_host` is unset.
