#!/usr/bin/env node
// Reads and writes the /workflow:autopilot state file for the branch checked out in the
// current directory. The file is the contract with the project board: the board
// reads `stage` and `needsYou` to place the session, and shows the packet
// (summary.md, plan.md, shots/) next to it. See ./SKILL.md "State file".
//
// The packet folder is <main checkout>/<autopilot.state_dir>/<branch with / as ->
// (default .claude/autopilot/<branch with / as ->, which the project board reads).
//
// Usage (run from inside the feature worktree, or a remote session's checkout):
//   node state.mjs dir                                 print the packet folder (creates it)
//   node state.mjs init --title "..." [--issue 12] [--session local_...] [--cloud-session <id>] [--auto-approve]
//   node state.mjs stage <stage> ["reason"]           move to a stage; reason is kept for `blocked`
//   node state.mjs set <dotted.key> <value>           e.g. platforms.ios passed, pr.number 881
//   node state.mjs show                                print the state JSON
//   node state.mjs sync-pr                             copy the state and summary.md into the PR's state comment
//   node state.mjs pull-pr <number>                    write the state and summary.md from that PR's state comment
//
// Writes are atomic (temp file + rename), so a reader never sees half a file.
//
// A cloud run has no shared disk with the Mac, so its state also lives on its
// pull request, in one comment holding `<!-- autopilot:state {...} -->` and the
// summary between `<!-- autopilot:summary:start -->` and `<!-- autopilot:summary:end -->`.
// The cloud run writes it with `sync-pr`; /workflow:sim-queue reads it on the Mac with
// `pull-pr`, adds the simulator results and the review page, and writes it back.
// The project board reads the same comment for cloud runs. Only `gh api` (REST)
// is used: the GraphQL-based `gh pr` and `gh issue` commands fail in cloud sessions.

import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fail as failWith, locate as locateIn, repoSlug as slugOf } from './settings.mjs'

const STAGES = [
  'setup',
  'planning',
  'awaiting-approval',
  'building',
  'awaiting-sim',
  'sim-testing',
  'ready-for-review',
  'fixing',
  'finishing',
  'done',
  'blocked',
]
// awaiting-sim: a cloud run waits for /workflow:sim-queue on the Mac. Not "needs you":
// the queue, not the person, moves it on.
const NEEDS_YOU = new Set(['awaiting-approval', 'ready-for-review', 'blocked'])

const locate = () => locateIn('autopilot state')
const fail = msg => failWith('autopilot state', msg)

function load(loc) {
  if (!existsSync(loc.file)) fail(`no state file at ${loc.file}; run init first`)
  return JSON.parse(readFileSync(loc.file, 'utf8'))
}

function save(loc, state) {
  mkdirSync(join(loc.dir, 'shots'), { recursive: true })
  state.updatedAt = new Date().toISOString()
  state.needsYou = NEEDS_YOU.has(state.stage)
  const tmp = `${loc.file}.${process.pid}.tmp`
  writeFileSync(tmp, JSON.stringify(state, null, 2) + '\n')
  renameSync(tmp, loc.file)
}

function parseValue(raw) {
  if (raw === undefined) fail('missing value')
  try {
    return JSON.parse(raw)
  } catch {
    return raw
  }
}

const STATE_MARK = '<!-- autopilot:state '
const SUM_START = '<!-- autopilot:summary:start -->'
const SUM_END = '<!-- autopilot:summary:end -->'

function repoSlug() {
  const slug = slugOf()
  if (!slug) fail('origin is not a GitHub remote')
  return slug
}

const gh = (args, input) =>
  execFileSync('gh', ['api', ...args], { encoding: 'utf8', input, stdio: ['pipe', 'pipe', 'inherit'] })

/** The PR's state comment ({ id, body }), or null. */
function findStateComment(slug, pr) {
  const out = gh(['--paginate', `repos/${slug}/issues/${pr}/comments?per_page=100`, '--jq', '.[] | {id, body} | @json'])
  const found = out
    .split('\n')
    .filter(Boolean)
    .map(l => JSON.parse(l))
    .filter(c => c.body?.includes(STATE_MARK))
  return found.length ? found[found.length - 1] : null
}

const RESULT = { passed: 'passed', failed: 'FAILED', skipped: 'skipped', pending: 'not run', 'n/a': 'n/a' }

function stateCommentBody(state, summary) {
  const p = state.platforms ?? {}
  const lines = [
    `**Autopilot:** ${state.stage}${state.blockedReason ? ` (${state.blockedReason})` : ''}, round ${state.round ?? 0}`,
    '',
    `Smoke ${RESULT[state.smoke] ?? state.smoke} · iOS ${RESULT[p.ios] ?? p.ios} · Android ${RESULT[p.android] ?? p.android} · Web ${RESULT[p.web] ?? p.web}` +
      (state.mockup_check && state.mockup_check !== 'n/a' ? ` · Mockup ${RESULT[state.mockup_check] ?? state.mockup_check}` : ''),
  ]
  const c = state.checkedOn
  if (c?.host) {
    const list = l => (Array.isArray(l) && l.length ? l.join(', ') : 'none')
    lines.push('', `Checked on ${c.host}: ${list(c.platforms)}${Array.isArray(c.notHere) && c.notHere.length ? ` (not checked there: ${list(c.notHere)})` : ''}`)
  }
  if (state.review?.url) lines.push('', `Review page: ${state.review.url}`)
  lines.push('', '_Kept up to date by /workflow:autopilot and /workflow:sim-queue. Do not edit by hand._')
  if (summary) lines.push('', '<details><summary>Review packet</summary>', '', SUM_START, summary.trim(), SUM_END, '', '</details>')
  // JSON in an HTML comment: escape "--" so the comment can't end early.
  lines.push('', `${STATE_MARK}${JSON.stringify(state).replace(/--/g, '\\u002d\\u002d')} -->`)
  return lines.join('\n') + '\n'
}

const [cmd, ...rest] = process.argv.slice(2)
const loc = locate()

switch (cmd) {
  case 'dir': {
    mkdirSync(join(loc.dir, 'shots'), { recursive: true })
    process.stdout.write(loc.dir + '\n')
    break
  }
  case 'init': {
    const opt = name => {
      const i = rest.indexOf(name)
      return i === -1 ? undefined : rest[i + 1]
    }
    const title = opt('--title')
    if (!title) fail('init needs --title')
    const issue = opt('--issue')
    const session = opt('--session')
    const now = new Date().toISOString()
    const prior = existsSync(loc.file) ? load(loc) : null
    save(loc, {
      version: 1,
      branch: loc.branch,
      worktree: loc.worktree,
      issue: issue ? Number(issue) : null,
      title,
      autoApprove: rest.includes('--auto-approve'),
      // The desktop session running this, so the project board can match the run to it.
      sessionId: session ?? prior?.sessionId ?? null,
      // The cloud session running it (cloud mode), so /sim-queue and the board can reach it.
      cloudSessionId: opt('--cloud-session') ?? prior?.cloudSessionId ?? null,
      stage: 'setup',
      blockedReason: null,
      round: 0,
      smoke: 'pending',
      platforms: { ios: 'pending', android: 'pending', web: 'pending' },
      // The mockup check (app-check's app.mockup-check): n/a until a mockup is chosen.
      mockup_check: 'n/a',
      pr: null,
      startedAt: prior?.startedAt ?? now,
      history: [...(prior?.history ?? []), { stage: 'setup', at: now }],
    })
    process.stdout.write(loc.dir + '\n')
    break
  }
  case 'stage': {
    const [stage, reason] = rest
    if (!STAGES.includes(stage)) fail(`unknown stage "${stage}"; one of: ${STAGES.join(', ')}`)
    const state = load(loc)
    state.stage = stage
    state.blockedReason = stage === 'blocked' ? reason ?? 'needs your input' : null
    if (stage === 'fixing') state.round = (state.round ?? 0) + 1
    state.history.push({ stage, at: new Date().toISOString(), ...(reason ? { reason } : {}) })
    save(loc, state)
    break
  }
  case 'set': {
    const [key, raw] = rest
    if (!key) fail('set needs a key')
    const state = load(loc)
    const parts = key.split('.')
    let node = state
    for (const p of parts.slice(0, -1)) {
      if (typeof node[p] !== 'object' || node[p] === null) node[p] = {}
      node = node[p]
    }
    node[parts[parts.length - 1]] = parseValue(raw)
    save(loc, state)
    break
  }
  case 'show': {
    process.stdout.write(JSON.stringify(load(loc), null, 2) + '\n')
    break
  }
  case 'sync-pr': {
    const state = load(loc)
    const pr = state.pr?.number
    if (!pr) fail('no PR in the state; set pr first')
    const slug = repoSlug()
    const sumFile = join(loc.dir, 'summary.md')
    const body = stateCommentBody(state, existsSync(sumFile) ? readFileSync(sumFile, 'utf8') : null)
    const existing = findStateComment(slug, pr)
    const payload = JSON.stringify({ body })
    if (existing) gh(['-X', 'PATCH', `repos/${slug}/issues/comments/${existing.id}`, '--input', '-', '--silent'], payload)
    else gh(['-X', 'POST', `repos/${slug}/issues/${pr}/comments`, '--input', '-', '--silent'], payload)
    process.stdout.write(`synced to PR #${pr}\n`)
    break
  }
  case 'pull-pr': {
    const pr = rest[0]
    if (!pr) fail('pull-pr needs a PR number')
    const slug = repoSlug()
    const c = findStateComment(slug, pr)
    if (!c) fail(`PR #${pr} has no autopilot state comment`)
    const at = c.body.lastIndexOf(STATE_MARK)
    const json = c.body.slice(at + STATE_MARK.length, c.body.indexOf(' -->', at))
    const remote = JSON.parse(json)
    if (remote.branch !== loc.branch) fail(`PR #${pr} is for ${remote.branch}, but this checkout is on ${loc.branch}`)
    const prior = existsSync(loc.file) ? load(loc) : null
    // Paths are this machine's; the session that runs here records its own id.
    save(loc, { ...remote, worktree: loc.worktree, sessionId: prior?.sessionId ?? null })
    const s0 = c.body.indexOf(SUM_START)
    const s1 = c.body.indexOf(SUM_END)
    if (s0 !== -1 && s1 > s0) {
      writeFileSync(join(loc.dir, 'summary.md'), c.body.slice(s0 + SUM_START.length, s1).trim() + '\n')
    }
    process.stdout.write(loc.dir + '\n')
    break
  }
  default:
    fail(`unknown command "${cmd ?? ''}"; one of: dir, init, stage, set, show, sync-pr, pull-pr`)
}
