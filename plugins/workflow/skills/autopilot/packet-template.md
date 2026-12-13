# Review packet template

`/workflow:autopilot` writes `summary.md` in the packet folder from this template when a run
reaches `ready-for-review`, and rewrites it after each fix round. The reader is the product
owner deciding whether to merge, not a code reviewer: describe what changes **in the app**, not
in the code. No file paths, hook names or function names outside "Technical notes". No em
dashes anywhere in the file.

Screenshots live in `shots/` next to it and are referenced with relative paths
(`shots/<file>.png`). `render-review.mjs` turns this file into the review page (SKILL.md
Phase 5): the `#` title becomes the page title, the issue, branch, round and check results come
from `state.json`, and a table whose cells are all images becomes a screenshot grid captioned by
its column headers. Keep to what the template uses (headings, paragraphs, `-` lists, tables,
fenced code, inline code, bold, `https://` links): anything else shows as plain text.

The platform columns and lines follow `app_check.platforms` (iOS, Android, Web); leave out the
ones the repo doesn't configure. The repo's `## Autopilot` section in workflow.md may add
project-specific lines (for example the deploy steps a merge needs).

---

With `autopilot.auto_merge` on, `<state> gates --write` puts a block right under the `#`
title: a `##` header (`Auto-merged`, `Waiting for your review: <failed gates>`, `Auto-merge:
every gate passed`, `Auto-merge: checks still running` or `Merged on your approval`), one
sentence, and a gates table (Gate, Result, Why). Leave it to the script: it replaces the block
each time it runs. Don't write one by hand.

```markdown
# <Issue title, or the plan's one-line summary>

## What changes in the app
- <One bullet per change a user would notice, written for a user: "The Events tab now shows the stage name under each set time.">
- <If nothing visible changes (refactor, tooling, backend), say so plainly: "Nothing visible changes. Scans now retry once when the AI service times out.">

## Screens touched
### <Screen name, e.g. Event detail>
<One sentence: what to look at on this screen.>

| Mockup <letter> | iOS | Android |
| --- | --- | --- |
| ![<what it shows>](shots/mockup-01-<slug>.png) | ![<what it shows>](shots/ios-01-<slug>.png) | ![<what it shows>](shots/android-01-<slug>.png) |

<Repeat per screen. Web screenshots get their own table (desktop | mobile). Leave out a column for a platform that was skipped or isn't configured. The Mockup column only when the plan had mockups: the chosen option (`mockup-*` shot), so the page shows it next to the result.>

**Mockup check (<letter>): <passed | failed | skipped (reason)>**

| Checklist (mockup <letter>) | iOS | Android |
| --- | --- | --- |
| <Attendee count under the event title> | matches | matches |
| <Going button full width below the poster> | matches | moved: above the poster |
| Extra: <share icon in the header> |  | extra |

<The Mockup check part only when the plan had mockups and the run checked this screen: the frame's block from `shots/mockup-check.md` (mockups.md section 7), with its heading dropped since the screen already has one. One row per checklist line, one column per platform compared. Leave it out for a screen with no mockup frame.>

<When the plan had mockups, end this section with one line: `Mockups: [open the page](<url>) (chose <letter>: <name>).` Say plainly here where the build differs from the mockup, and why (for example a checklist line the user chose to keep as built).>

## How it was tested
- Verify (<the verify commands, in a few words>): <passed | failed: ...>
- UI check: <passed | failed | skipped (reason)>   (only when ui_check.command is set)
- Mockup check: <passed | failed: <n> of <m> lines | skipped (reason)>   (only when the plan had mockups)
- iOS: <passed | failed | skipped (reason)>. <What was checked, in one line.>
- Android: <same>
- Web: <same, or "not applicable">
- Auto-merge: <off | on, see the gates at the top | off for this run: started with --no-approval>   (only when autopilot.auto_merge is set)
- Checked on: <host> (<platforms>). <Only when some platform applies but this machine doesn't check it: "Android not checked on mac.">

## Check these yourself
- <Anything the run could not verify: a real device, push notifications, a camera or photo picker, a paid flow, timing that depends on the real date, a second user's view.>
- <"Nothing extra" when there is nothing.>

## Not done or risky
- <Steps the run must never do itself (autopilot.never_run) that this branch needs after the merge, such as a migration push or a function deploy, with what each adds.>
- <Open PRs or recent base commits on the same files (from the plan's Conflict Risk).>
- <Scope left out of this branch, and the follow-up issue if one was filed.>
- <"None" when there is nothing.>

## Changes since the last round
<Only from round 2 on: what you asked for and what changed. Delete this section in round 1.>

## Try it yourself
```bash
cd <absolute worktree path> && <dev_server command>
```

## Technical notes
<Optional, at most 5 bullets: key decisions from the plan (chose X over Y, because Z), and files a reviewer may want to open.>
```
