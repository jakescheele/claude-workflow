---
name: gh-issues
description: List the repo's open GitHub issues grouped by priority, leaving out ones already claimed or merged (the claim and in-dev labels from .claude/workflow.md). A read-only triage view before /workflow:discuss or /workflow:implement.
---

# /workflow:gh-issues: triage view of open issues

Prints every open issue that is not claimed (`issues.claim_label`) or already merged to the
base branch (`issues.in_dev_label`), grouped by the priority labels in `issues.priority_labels`
and sorted newest-updated first inside each group. Use it to pick the next piece of work.

All filtering, grouping, sorting, body cleaning and truncation happens in `filter.jq` next to
this file. The model only runs the pipeline and lets the output stand, which keeps it fast.

## Steps

1. **Settings.** Read `.claude/workflow.md` from the repo root (`git rev-parse --show-toplevel`;
   inside a worktree, fall back to the main checkout's copy). If it is missing, use the
   defaults and mention `/workflow:setup` in one line. If `issues.enabled` is false, say so and
   stop. Take these keys (defaults in the plugin template):
   - `issues.priority_labels` (default `[priority:critical, priority:high, priority:medium, priority:low]`)
   - `issues.claim_label` (default `status: in-progress`)
   - `issues.in_dev_label` (default `status: in-dev`)
   - `issues.triage_hide` (default `[]`): extra labels to leave out, such as `blocked`

2. **Run the pipeline** from the repo root, with the labels as JSON arrays (most urgent
   priority first; `[]` gives one flat list):
   ```bash
   gh issue list --state open --limit 200 --json number,title,body,labels,updatedAt \
     | jq -r -f "${CLAUDE_SKILL_DIR}/filter.jq" \
         --argjson pri '["priority:critical","priority:high","priority:medium","priority:low"]' \
         --argjson hide '["status: in-progress","status: in-dev"]'
   ```
   `hide` is the claim label, the in-dev label and every `triage_hide` label. Escape any
   single quote in a label name for the shell.

3. No commentary, summary or preamble. The Bash result is the output; the user expands it.

4. If `gh` or `jq` fails, show the raw error so the user can fix it. Do not fall back to
   sorting the issues yourself. In a web session without `gh`, fetch open issues with the
   GitHub MCP tools, write the JSON array to a temp file, and run the same `jq` command over
   it so the output is identical.

## What `filter.jq` does

- Leaves out issues carrying any `hide` label.
- Groups by the first `pri` label an issue has (in list order), else Unprioritized.
- Sorts each group by `updatedAt`, newest first.
- Cleans bodies: strips common section headers (`## Description`, `## Summary`, ...) and
  bug-report metadata lines, collapses blank lines, cuts to 300 characters at a word break.
- Headers: an emoji by rank, then the label's value (`priority:high` shows as `High Priority`).

## Tip: run it straight from your shell

Claude Code folds long Bash output. To see the list right away in a normal terminal, add this
function to `~/.zshrc` (fill in your own labels). It uses the newest installed plugin version:

```bash
gh-issues() {
  local jqf=$(ls -d ~/.claude/plugins/cache/claude-workflow/workflow/*/ | sort -V | tail -1)skills/gh-issues/filter.jq
  gh issue list --state open --limit 200 --json number,title,body,labels,updatedAt \
    | jq -r -f "$jqf" \
        --argjson pri '["priority:critical","priority:high","priority:medium","priority:low"]' \
        --argjson hide '["status: in-progress","status: in-dev"]' \
    | less -R
}
```

## Rules
- Read-only: never changes issues, labels or the repo.
- No URLs and no comments in the output; use `gh issue view <number>` to drill in.
