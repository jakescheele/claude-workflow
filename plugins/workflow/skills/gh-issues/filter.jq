# Triage view for /workflow:gh-issues.
# Input: `gh issue list --json number,title,body,labels,updatedAt` output.
# Args:
#   --argjson pri  '["priority:critical", ...]'  priority labels, most urgent first ([] = one flat list)
#   --argjson hide '["status: in-progress", ...]' issues with any of these labels are left out

def pri_key:
  [.labels[].name] as $l
  | ([$pri | to_entries[] | select(.value as $p | $l | any(. == $p)) | .key] | first) // ($pri | length);

def emoji($i):
  if $i >= ($pri | length) then "⚪"
  else (["🚨", "🔴", "🟡", "🟢", "🔵", "🟣"][$i] // "🔹") end;

def pretty($name):
  ($name | split(":") | last | gsub("^\\s+|\\s+$"; "")) as $v
  | ($v[0:1] | ascii_upcase) + $v[1:]
  + (if ($name | test("priority"; "i")) then " Priority" else "" end);

def pri_header:
  . as $i
  | if $i >= ($pri | length) then
      (if ($pri | length) == 0 then "**Open issues**" else "\(emoji($i)) **Unprioritized**" end)
    else "\(emoji($i)) **\(pretty($pri[$i]))**" end;

def hidden:
  [.labels[].name] as $l | $hide | any(. as $h | $l | any(. == $h));

def clean_body:
  (. // "")
  | gsub("\r\n"; "\n")
  | gsub("￼"; "")
  | gsub("(?im)^##\\s+(description|summary|details|overview|context|notes|scope|problem|expected|actual|proposed solution|root cause|impact|repro|steps to reproduce|steps|expected behavior|actual behavior)\\s*$"; "")
  | gsub("(?im)^\\s*-\\s+\\*\\*(report type|page|status|created|bug report id|record id|priority)[^\n]*$"; "")
  | gsub("\\n{3,}"; "\n\n")
  | sub("^\\s+"; "")
  | sub("\\s+$"; "");

def trunc300:
  if (length > 300) then
    ((.[0:300]) | sub("\\s+\\S*$"; "")) + "…"
  else . end;

def render_issue:
  "#\(.number): \(.title)\n\n" +
  ((.body | clean_body | trunc300) as $b
   | if $b == "" then "(no description)" else $b end);

map(select(hidden | not))
| . as $all
| "\($all | length) open issues" + (if ($pri | length) > 0 then ", grouped by priority" else "" end) + "\n\n" +
  ($all
   | map(. + {_pri: pri_key})
   | group_by(._pri)
   | sort_by(.[0]._pri)
   | map(
       ((.[0]._pri | pri_header) + "\n\n") +
       ((sort_by(.updatedAt) | reverse) | map(render_issue) | join("\n\n"))
     )
   | join("\n\n---\n\n"))
