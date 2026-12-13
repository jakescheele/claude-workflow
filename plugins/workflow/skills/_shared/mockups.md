# Mockups (shared skill reference)

A decision that changes what the user sees can come with **mockups**: one private Artifact
page showing 2 or 3 options for the changed screens, drawn in the app's real theme, so the
user picks one before anything is built. `/workflow:discuss` makes them while talking a
decision through (its Phase 3 step 4), and `/workflow:implement` makes them in its plan phase
(`plan.mockups`) when no decision record already settled the layout, and `/workflow:app-check`
compares the built screens with the chosen option (`app.mockup-check`). This file says how.

> Plain reference file, not an invocable skill.

**Off unless the repo turns it on.** Mockups run only when `.claude/workflow.md` has
`mockups.enabled: true`. Settings:

```yaml
mockups:
  enabled: false
  tokens: ""        # file holding the theme tokens the page copies (CSS variables, a theme object)
  frame: phone      # phone (390 x 844) | tablet (820 x 1180) | desktop (1440 x 900)
```

and an optional `## Mockups` section in the body for anything else the page should match
(font, icon set, light and dark token sets, where layout specs live).

---

## 1. When to draw them

**Draw them** when the decision changes the layout of anything a user sees:
- a new screen, page, sheet or modal;
- a new, removed or moved visible element (a button, a row, a badge, a section);
- a new state a user can land in (empty, error, loading, a new variant of a card);
- a new interaction pattern (a swipe action, a new picker, a different flow between screens).

**Skip them** for logic, data, performance or bug fixes that leave the layout as it is;
copy-only changes; restoring a screen to what its spec already shows; tooling, docs,
migrations and backend work.

**One option only** when a layout spec (from the `## Docs` or `## Mockups` sections) or a
decision record's `### Mockups` already fixes the layout: draw that one, labeled `As spec'd`
(or `As decided`), so the user confirms it reads right. Otherwise **2 or 3 real alternatives**,
never a filler third.

**Reuse before redrawing.** When the issue's decision record (from `/workflow:discuss`) has a
`### Mockups` section with a page and a chosen option, `/workflow:implement` uses that choice
and that page: no new mockups. It draws new ones only when the plan departs from the record's
layout, and lists that departure under Key Decisions like any other.

---

## 2. Build the page

One self-contained HTML file: inline CSS and SVG, no scripts from other hosts, no images from
the web. The only outside request allowed is a web font `<link>` the app itself uses; a
missing font must not break the layout.

**Where to write it:** the session's scratchpad (or `$TMPDIR`), as `mockups.html`. A caller
that exports PNGs later (section 6) may name a git-ignored folder inside the worktree instead.
Never in the main checkout, and never in a tracked path.

**Theme: use the real tokens.** Read `mockups.tokens` and copy its token values into the page
as CSS custom properties with the same (or closely matching) names. If the file has more than
one set (dark and light), put the default on `:root` and the other on `[data-theme="..."]`,
and add a toggle that flips `data-theme` on `<html>` (the one inline script allowed). Style
everything with `var(--...)`, never a color you picked yourself. Match the app's typography
and icon set as the code uses them (icons as inline SVG). If `mockups.tokens` is empty or the
file is missing, say so once and use a plain neutral palette, labeled as such on the page.

**Content: real, not lorem ipsum.** Draw the screen's actual surrounding layout (header,
navigation, neighbouring elements) read from the current code, with realistic data in the
style of the repo's seed or fixtures. Draw the new states (empty, error, loading) as extra
frames under the option they belong to. No em dashes in any text on the page.

**Page layout:**
- A short header: the issue number and title, and one line on what is being decided.
- One column per option, side by side on a wide screen, stacked on a narrow one. Each has:
  - a label `A`, `B` (and `C`) with a short name, e.g. `A: Count under the title`;
  - a **Recommended** badge on exactly one option (none when there is only one);
  - one line on the trade-off;
  - one or more frames at the `mockups.frame` size in CSS px, the screen drawn at 1:1.
- Give each option's main frame `id="option-a"` (`option-b`, `option-c`) and support
  `?option=a` in the URL: show only that frame, at the frame size, with no page chrome. The PNG
  export (section 6) relies on it; it costs nothing when nobody exports.

Keep it to the screens the change touches. A mockup is a decision aid, not a build: if an
option needs a paragraph to explain, simplify it.

---

## 3. Publish it

Publish as a **private Artifact** with the `claude-artifacts` server (call its `guide` with
topic `pages` once per session before the first publish):
- `publish_version` with the file's content, `title` `Mockups: #<N> <short title>`, `icon`
  `layout`.
- Revisions go to the **same slug** as a new version. Never start a second page for the same
  decision.
- Don't share or pin it. The user opens it from the link.

If the artifacts server is missing, or publishing fails or is refused, keep going: say so,
describe the options in words in the question, and give the HTML file path as the fallback.

---

## 4. Choose in the plan approval (`/workflow:implement`)

When the plan's `### Mockups` lists options, the plan approval dialog (`plan.approval`) is
also the mockup choice. The dialog's preview pane can't render the page, so:

- Put the link in the question itself: "Mockups: <url>. Which option should I build? (Focus an
  option to see the plan.)"
- Options: `Approve with A: <name> (Recommended)` (the recommended option first), `Approve with
  B: <name>`, `Approve with C: <name>` when there is a C, and `Revise the plan`. Each approve
  option's preview is the full plan with `Chosen:` filled in for that option. With three
  mockup options there is no room for scope variants: name them in the question instead. The
  user can also answer with Other, for example "B, but with the count in bold".
- A single `As spec'd` or `As decided` option: the usual `Approve (Recommended)` and `Revise
  the plan`, with the link in the question.
- The user asks for changes to the mockups: publish a new version to the same page, update the
  plan, and ask again.

In caller mode (`_shared/caller-mode.md`) there is no dialog: `plan.approval` returns
`needs-approval` with the page link and the options, and the caller passes back the chosen
letter (or, when it builds without approval, the recommended one).

---

## 5. Record the choice

**`/workflow:discuss`** writes the choice into the decision record, after `### Approach sketch`:

```markdown
### Mockups
- Page: <artifact url>
- Chosen: <letter>: <name>. Rejected: <the others, one line each>.
```

No separate issue comment from discuss: the decision record is the comment.

**`/workflow:implement`** (`plan.record-choice`), right after approval:

| Where | What |
| --- | --- |
| Plan file, `### Mockups` | The page link, one line per option (`A: <name>`, `(Recommended)` on one), and `Chosen: <letter>: <name>`. Built without approval by a caller: `Chosen: <letter> (recommended, built without approval)`. Reused from a decision record: `Chosen: <letter>: <name> (from the decision record)`. |
| Plan file, `### Key Decisions` | `Built mockup <X> (<name>) over <the others>, because <the user picked it, or the reason>`. `/workflow:finish` copies Key Decisions into the PR, so the choice outlives the plan file. |
| The issue | One short comment: `Mockup <X> (<name>) chosen for the build: <url>`. Not a decision record, so no marker. Skip it when there is no issue, or when the choice came from the decision record (it is already there). |
| Plan file, `### Mockups`, `Checklist:` | The chosen option's checklist (below). |
| Caller state | In caller mode, the `mockups:` and `mockup_checklist:` lines of the result block. The caller stores them where it likes. |

**The checklist.** Right after recording the choice, write a short checklist from the chosen
option as drawn (read its frames in `mockups.html`, or the page with `read_artifact`), so the
built screens can be compared with it later (section 7). One line per element a user would
notice, grouped by frame, each saying what it is and where it sits relative to its neighbours:

```markdown
- Checklist:
  - 01 event-detail: attendee count under the event title
  - 01 event-detail: Going button full width below the poster
  - 02 event-detail-empty: empty state shows the ticket icon and one line of text
```

- `<nn> <slug>` is the frame, numbered and named as its PNG would be (`mockup-<nn>-<slug>.png`,
  section 6), one frame per screen or state the option draws.
- 3 to 8 lines per frame. Structure only: what is there, in what order, in which state. No
  colours, sizes, spacing or sample text (`"Sat 14 Jun"`), which the check allows to differ.
- Leave out the surrounding layout the change doesn't touch (header, tab bar), unless the
  option moves or hides it.
- The user picked the option with a change ("B, but with the count in bold"): the checklist
  describes the option with that change. A later fix round that changes the layout on the
  user's request (or picks another option) rewrites the lines it changes, the same way.
- A single `As spec'd` or `As decided` option gets a checklist too.

**Building it.** `/workflow:implement` builds the chosen option and draws no new mockups. If
building shows the option can't work as drawn (a platform limit, a missing field), don't
quietly switch: say so and ask (in caller mode: `blocked`, with what doesn't work and the
options). Building something other than a decision record's choice is a departure from the
record, listed under Key Decisions like any other.

---

## 6. Optional: export the chosen option as PNG

For callers that show the mockup next to the finished screens (a review page, a PR comment).
`/workflow:discuss` and `/workflow:implement` never do this themselves; a caller asks for it
after `plan.record-choice`, into a folder it names (`<out>`). `/workflow:app-check` exports
them into its screenshot folder when its mockup check (section 7) finds them missing. One file per frame:
`mockup-01-<slug>.png`, `mockup-02-<slug>.png`.

Frame size `<w>,<h>` comes from `mockups.frame` (phone `390,844`, tablet `820,1180`, desktop
`1440,900`).

- **Local, with Chrome:**
  ```bash
  CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"   # macOS path; use the local Chrome or Chromium binary elsewhere
  "$CHROME" --headless=new --hide-scrollbars --window-size=<w>,<h> --screenshot="<out>/mockup-01-<slug>.png" "file://<abs path>/mockups.html?option=<a|b|c>"
  ```
- **Remote, or wherever Playwright is installed:**
  ```bash
  node -e "const {chromium}=require('playwright');(async()=>{const [u,o,w,h]=process.argv.slice(1);const b=await chromium.launch();const p=await b.newPage({viewport:{width:+w,height:+h}});await p.goto(u);await p.screenshot({path:o});await b.close()})()" "file://<abs path>/mockups.html?option=<a|b|c>" "<out>/mockup-01-<slug>.png" <w> <h>
  ```
- **The HTML file is gone** (another session, another machine): read the page with the
  artifacts server's `read_artifact` (the URL from the plan's `### Mockups`), save it as
  `<out>/mockups.html`, then run the command above.

---

## 7. Check the build against the mockup

After the app check, compare each built screen with the chosen option, so a build that drifted
from what the user picked is caught before review. `/workflow:app-check` runs it as its
`app.mockup-check` step. It is structural, not a pixel diff.

**When it runs.** Only when `mockups.enabled` is true, the plan's `### Mockups` has a `Chosen:`
option and a `Checklist:`, and at least one platform was checked. Otherwise the result is
`n/a (<reason>)`: no mockups in the plan, `mockups.enabled` off, or no platform checked.

**What it needs.**
- The mockup PNGs, `mockup-<nn>-<slug>.png`, one per checklist frame. A caller (autopilot, the
  sim queue) exports them before the app check; when they are missing, export them into the
  screenshot folder as section 6 says. No PNG can be made (no Chrome or Playwright, the page
  can't be read): `skipped (<reason>)`.
- For each frame and each checked platform, a screenshot of the same screen **in the same state**
  as the frame (the empty state for an empty-state frame), at a width that matches
  `mockups.frame`: the simulator or emulator screen for phone and tablet frames, and for web the
  `-mobile` shot (390 wide) for a phone frame, the `-desktop` shot for a desktop frame. The app
  check takes these as part of its checklist; the mockup check names which file it compared.

**How.** For each frame, per platform, look at the mockup PNG and the matching screenshot
together (read both image files) and mark every checklist line of that frame:

| Mark | Meaning |
| --- | --- |
| `matches` | The element is there, in the same place relative to its neighbours, in the drawn state |
| `moved: <where>` | It is there but in another place or order ("above the poster", "in the header instead") |
| `missing` | It isn't on the screen, or the screen is in a different state than the frame shows (a list instead of the empty state) |

Then add one `extra: <element>` line for each element the build shows in the changed area that
the mockup doesn't (a new button, a second badge, a banner). Elements the mockup left out on
purpose because they were already there (the header, the tab bar) are not extra.

**Allowed, never a failure:** spacing and alignment within a few points, font rendering and
weight, colours from the app's theme (light or dark, hover and pressed states), real data in
place of sample text (other names, dates, counts, a longer title that wraps), status bar and
safe-area differences, platform-native controls standing in for the drawn ones (an iOS switch
for a drawn toggle), and icons from the app's set that look a little different.

**Result, per platform:** `passed` when every line `matches` and there is no `extra`;
`failed (<n> of <m> lines: <first failing line>)` otherwise; `skipped (<reason>)`; `n/a
(<reason>)`. The overall result is `failed` if any platform failed, else `passed` if any passed,
else `skipped` or `n/a`.

**Write the result** to `mockup-check.md` in the screenshot folder, one block per frame, ready
to paste into a review packet (the autopilot packet template uses it as is):

```markdown
### 01 event-detail: mockup B, passed on iOS, failed on Android

| Checklist (mockup B) | iOS | Android |
| --- | --- | --- |
| Attendee count under the event title | matches | matches |
| Going button full width below the poster | matches | moved: above the poster |
| Extra: share icon in the header |  | extra |

Compared `mockup-01-event-detail.png` with `ios-02-event-detail.png` and `android-02-event-detail.png`.
```

**A failure is a bug in the build.** Fix it the way the app check fixes bugs (end the run, fix,
verify, start again, check the screen again and compare again; two attempts at most), unless the
caller said `fix: report`. Never fix it by rewriting the checklist: only the user can change
what was chosen. When the mockup itself can't be built as drawn (a platform limit, a missing
field), that is not a fix: say so and ask (in caller mode, `blocked`), as section 5 "Building
it" says.

