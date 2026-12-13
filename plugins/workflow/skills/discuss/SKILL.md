---
name: discuss
description: Talk through one GitHub issue before building it. Researches the code at the latest base branch, asks the open questions, then posts a decision record on the issue that /workflow:implement treats as binding. Read-only, no worktree. Pass an issue number or a description.
argument-hint: "<#issue | description>"
---

# /workflow:discuss: decide before you build

The user's request: $ARGUMENTS

Settles **what** to build for one issue and leaves a written decision on the issue that the
build follows. It changes nothing in the repo:

- **Read-only.** No worktree, no branch, no issue claim, no code or doc edits, no commits. The
  only writes are to GitHub, and only after the user picks them: a new issue (when there is
  none yet) and the decision record comment. One exception: when mockups are on, a private
  mockup page drafted in the scratchpad and published as an Artifact only the user can see.
- **One issue per run.** Several questions inside one issue are fine; several issues are
  several runs.
- **The record is the output.** `/workflow:implement` reads the newest decision record on the
  issue and treats it as binding (see "How the record is used").

The request can be `#123`, `issue 123` or `123` (that issue), or any other text (a
description; Phase 1 looks for an existing issue first). With no request, ask which issue.

## Step 0: Load settings

1. Find the main checkout and the current root:
   ```bash
   MAIN_ROOT=$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")
   ROOT=$(git rev-parse --show-toplevel)
   ```
2. Read `.claude/workflow.md` from `$ROOT`, falling back to `$MAIN_ROOT`. If neither exists,
   STOP: "This repo has no `.claude/workflow.md`. Run `/workflow:setup` first."
3. From the frontmatter (defaults from the plugin template): `base_branch`, `issues.enabled`,
   `issues.claim_label`, `issues.claim_marker`, `issues.type_labels`, `issues.milestone`,
   `mockups.*`. From the body: `## Docs`, `## Lessons`, `## Discuss`, `## Mockups`.
4. Read `$MAIN_ROOT/CLAUDE.md` (and any CLAUDE.md it points to). Its rules apply.
5. If `issues.enabled` is false, say once that the record can't be posted, so the run ends by
   printing it. Skip every GitHub write below.

`## Discuss` may hold these bullets (all optional):
- `Topic: <name>: <what to cover>`: an extra point every option in Phase 3 must cover (for
  example database impact, deploy steps, analytics).
- `Research: <where to look>`: extra places Phase 2 reads (schema types, migrations folders,
  design specs).
- `Hand over: /<skill>`: an extra skill Phase 4 offers to continue with, besides
  `/workflow:implement`, with any note on how (for example `Hand over: /workflow:autopilot (pass
  --no-approval only when the user asks)`). Offer it only if that skill is installed in this
  session.

Below, `<base>` means `base_branch`.

---

## Phase 1: Load the issue

1. **An issue number was given.** Load everything about it:
   ```bash
   gh issue view <N> --json number,title,body,state,labels,url,comments,closedByPullRequestsReferences
   gh pr list --state all --search "<N> in:body" --limit 10 --json number,title,state,headRefName,url
   ```
   - Closed: say so and ask whether to go on anyway.
   - Note its labels. If it has `issues.claim_label`, say who claimed it (the newest comment
     starting with `<!-- <claim_marker> -->`, or the newest comment that reads like a claim):
     discussing is still fine, but the record may land after work started.
   - **Earlier decision records:** comments whose body contains `<!-- decision-record -->`
     (or, if the marker was lost in an edit, that start with `## Decision record`). The newest
     one is the current decision. Show it in a few lines and treat this run as a revision of
     it: start from what it settled and focus on what is new or changed.
   - Linked PRs (`closedByPullRequestsReferences` and the search): note any that already
     started the work, merged or not.

2. **A description was given.** Look for an issue that already covers it:
   ```bash
   gh issue list --state open --search "<2-4 distinctive words>" --json number,title,labels --limit 10
   ```
   Ask with `AskUserQuestion`: each plausible match (`#N: title`), `Create a new issue`,
   `Discuss without an issue`.
   - A match: load it as in step 1.
   - Create a new issue: draft a title and short body, show them, and create it only after
     the user confirms (`--label` from `issues.type_labels` when the type is listed and the
     label exists, `--milestone` when `issues.milestone` is set):
     ```bash
     gh issue create --title "<title>" --body "<body>

     Opened by /workflow:discuss on $(date '+%Y-%m-%d')."
     ```
   - No issue: go on. Phase 4 offers to create one at the end.

---

## Phase 2: Research

Read before you ask, so the questions are about real choices, not things the code answers.

1. **Read the latest `<base>`, not the checkout.**
   ```bash
   git fetch origin <base>
   git rev-list --count HEAD..origin/<base>     # > 0: this checkout is behind
   ```
   If behind, read the files that matter at `origin/<base>` (`git show origin/<base>:<path>`,
   and `git diff --stat HEAD origin/<base> -- <area>` to see what moved). Never `checkout`,
   `pull` or `stash`: other sessions, the editor and dev servers use the main checkout.

2. **Find the code and docs the issue touches:** the docs under `## Docs` (a how-to-find table
   is the place to start), CLAUDE.md's pointers, the modules involved, and every `Research:`
   bullet under `## Discuss`.

3. **Past lessons.** Grep the files under `## Lessons` for the subsystem's key words.

4. **Overlapping work** on the same files:
   ```bash
   git log --oneline --since="14 days ago" origin/<base> -- <files>
   gh pr list --base <base> --state open --limit 50 --json number,title,author,files \
     --jq '.[] | "#\(.number) \(.title) (@\(.author.login)): \([.files[].path] | join(" "))"'
   git worktree list
   ```
   Note open PRs and worktrees on the same files, and recent commits the build must build on.

Use `Explore` subagents when the area spans many files; keep the conclusions, not the dumps.

---

## Phase 3: Discuss

1. **Restate the problem** in two to four sentences: what is wrong or missing, for whom, and
   what is in place today (with file references). Say what the issue text gets wrong or
   leaves out, if anything.

2. **Ask the open questions** with `AskUserQuestion`, up to four at a time, each standing on
   its own (name the issue and the screen, module or table it is about). Ask only what the
   code, docs and issue can't answer: product behavior, scope, priorities, trade-offs.
   Recommended option first, marked `(Recommended)`. Ask again if answers open new questions.

3. **Give the options** for the approach, two or three, each with its cost and risk, and
   recommend one. Every option covers:
   - **Rough scope:** files and areas touched, small / medium / large, and whether it should
     be split into more than one issue.
   - **Conflicts:** the open PRs and worktrees from Phase 2.
   - **Each `Topic:` under `## Discuss`**, in the order listed.

4. **Mockups** (only when `mockups.enabled` is true, and the decision changes the layout of
   something a user sees: the rules in [`../_shared/mockups.md`](../_shared/mockups.md)
   section 1). Build 2 or 3 options, publish them as one private Artifact (its sections 2
   and 3; the HTML goes in the scratchpad, never the checkout), and ask with
   `AskUserQuestion`: the link in the question, one option per mockup, recommended first.
   The choice goes into the record's `### Mockups`. Skip this for decisions that don't change
   what the user sees. With mockups off, describe layout choices in words.

Keep going until the user has made the calls the build needs. What they want to leave open
goes into the record's Open questions, not into a guess.

---

## Phase 4: Decision record

### 1. Draft it and show it first

Show the full draft before anything is posted. Keep the heading line and the marker exactly
as written, with today's date as `YYYY-MM-DD`:

```markdown
## Decision record (YYYY-MM-DD)
<!-- decision-record -->

### Problem
<2-4 sentences: what is wrong or missing, and for whom.>

### Decision
<What will be built, in 1-3 sentences. Name the option chosen and the ones rejected.>

### In scope
- <...>

### Out of scope
- <... (and any follow-up issue to open for it)>

### Approach sketch
- <Main files or areas, data or config changes, order of work. A sketch, not a plan.>

### Mockups
- <Only when Phase 3 made mockups; otherwise leave this section out.>
- Page: <artifact url>
- Chosen: <letter>: <name>. Rejected: <the others, one line each>.

### Risks
- <Conflicts with open PRs, lessons that apply, risky data or deploy steps, or "None found".>

### Open questions
- <Left open on purpose, for /workflow:implement to raise in its plan, or "None".>

_Recorded with /workflow:discuss. A newer decision record on this issue supersedes this one._
```

Plain language, no em dashes, file paths where they help, nothing the user didn't agree to
presented as decided.

### 2. Ask what to do with it

`AskUserQuestion`, with the full record as the `preview` of each option that posts it:
- `Post and /workflow:implement here (Recommended)`
- `Post and /<skill> here`, once per `Hand over:` bullet whose skill is installed
- `Post only`
- `Edit`

**Edit** (or any change the user types): revise, show again, ask again. Never post a record
the user hasn't seen in its final form.

**No issue yet** (Phase 1 ended with "Discuss without an issue"), or issues are off: ask
whether to create the issue now (as in Phase 1 step 2; not offered when issues are off) or
keep the record unposted. Unposted, print the record as the final message and stop:
`/workflow:implement` only picks up a posted record.

### 3. Post it

Write the record to a temp file and post with `--body-file`, so quoting can't break it:

```bash
BODY=$(mktemp -t decision-record)
cat > "$BODY" <<'EOF'
<the record, exactly as approved>
EOF
gh issue comment <N> --body-file "$BODY"
rm -f "$BODY"
```

- The comment **must start** with `## Decision record (YYYY-MM-DD)` followed by
  `<!-- decision-record -->`. `/workflow:implement` finds it by the marker, and
  `gh issue list --search '"Decision record" in:comments'` finds discussed issues.
- No label: the comment is the signal.
- Never edit or delete older records. A newer one supersedes them; history stays.
- Report the comment URL `gh` prints.

### 4. Continue, or stop

- **Post and /workflow:implement here:** invoke the `workflow:implement` skill in this same
  session with `#<N>`, so everything discussed carries over. It claims the issue, creates the
  worktree and writes the plan from the record.
- **Post and /<skill> here:** invoke that skill the same way with `#<N>`, following the note
  on its `Hand over:` bullet.
- **Post only:** stop. End with the comment URL and how to start later: `/workflow:implement #<N>`.

`/workflow:implement` stops when this session sits in a worktree that doesn't match a plan.
If this session runs inside a worktree, say so and give the user the command to run from a
session in the main checkout instead.

---

## How the record is used

- **`/workflow:implement`** looks for the newest `<!-- decision-record -->` comment when it
  links the issue. Its plan follows the record's Decision, In scope and Out of scope (and the
  chosen mockup, when there is a `### Mockups` section), raises its Open questions, and lists
  every departure from it under **Key Decisions** with the reason.
- Other skills a repo hands over to (`Hand over:`) should read the record the same way.

To change a decision later, run `/workflow:discuss #<N>` again: it loads the current record,
and the new one supersedes it.

## Rules
- Never create a worktree or branch, claim the issue, or edit repo files here. If the user
  wants to start building mid-discussion, finish the record first (or confirm they want to
  skip it), then hand over.
- Never post to an issue, or create one, without the user choosing it in this session.
- Don't present guesses as facts: if the code or docs don't settle something, ask, or put it
  under Open questions.
