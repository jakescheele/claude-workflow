# Mockups (shared skill reference)

A decision that changes what the user sees can come with **mockups**: one private Artifact
page showing 2 or 3 options for the changed screens, drawn in the app's real theme, so the
user picks one before anything is built. Today `/workflow:discuss` makes them (Phase 3 step 4)
and `/workflow:implement` builds from the chosen one. This file says how.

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

**One option only** when a layout spec (from the `## Docs` or `## Mockups` sections) already
fixes the layout: draw that one, labeled `As spec'd`, so the user confirms it reads right.
Otherwise **2 or 3 real alternatives**, never a filler third.

---

## 2. Build the page

One self-contained HTML file: inline CSS and SVG, no scripts from other hosts, no images from
the web. The only outside request allowed is a web font `<link>` the app itself uses; a
missing font must not break the layout.

**Where to write it:** the session's scratchpad (or `$TMPDIR`). Never in the main checkout.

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

## 4. Record the choice

`/workflow:discuss` writes the choice into the decision record, after `### Approach sketch`:

```markdown
### Mockups
- Page: <artifact url>
- Chosen: <letter>: <name>. Rejected: <the others, one line each>.
```

No separate issue comment: the decision record is the comment.

`/workflow:implement` builds the chosen option and draws no new mockups. Building something
else is a departure from the record, listed under Key Decisions like any other. If building
shows the option can't work as drawn (a platform limit, a missing field), don't quietly
switch: say so and ask.
