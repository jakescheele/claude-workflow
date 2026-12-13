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
//   node state.mjs consent                             record the plan approval's auto-merge consent (now)
//   node state.mjs consent revoke "why"                withdraw it (the run then waits for your review)
//   node state.mjs gate <name> <passed|failed|pending> ["why"]   record a gate the run checks itself
//   node state.mjs gates [--lines N] [--write] [--as-is]         evaluate the auto-merge gates (see below)
//
// Auto-merge (autopilot.auto_merge in workflow.md, off by default): a run merges on its own
// only when every gate in GATES passes. Gates read from the state (approval, ui, app, mockup)
// are derived here; the others (verify, review, base, ci, left_for_user, unchanged) are
// recorded by the run with `gate`, and size comes from `--lines`. `gates` stores the result
// in state.autoMerge and prints a markdown block (a header and a gates table); `--write`
// also puts that block at the top of summary.md, replacing an earlier one. `--as-is`
// rewrites the block from the stored gates without evaluating them again.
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

// ---------------------------------------------------------------- auto-merge gates

// In order. `derived` gates are computed from the state; the rest are recorded with `gate`.
const GATES = [
  { key: 'approval', label: 'Your approval', derived: true },
  { key: 'verify', label: 'Verify' },
  { key: 'ui', label: 'UI check', derived: true },
  { key: 'app', label: 'App check', derived: true },
  { key: 'mockup', label: 'Mockup check', derived: true },
  { key: 'review', label: 'Code review' },
  { key: 'base', label: 'Base branch' },
  { key: 'ci', label: 'CI' },
  { key: 'left_for_user', label: 'Nothing left for you' },
  { key: 'size', label: 'Size' },
  { key: 'unchanged', label: 'Unchanged' },
]
const GATE_RESULTS = ['passed', 'failed', 'pending']
const PLATFORM_NAME = { ios: 'iOS', android: 'Android', web: 'Web' }

function autoMergeSettings(loc) {
  const am = typeof loc.autopilot.auto_merge === 'object' && loc.autopilot.auto_merge ? loc.autopilot.auto_merge : {}
  const reviewLines = Number.isFinite(loc.settings.review_required_lines) ? loc.settings.review_required_lines : 300
  return {
    enabled: am.enabled === true,
    allowSkipped: am.allow_skipped_platforms === true,
    maxLines: Number.isFinite(am.max_lines) && am.max_lines > 0 ? am.max_lines : reviewLines,
    base: typeof loc.settings.base_branch === 'string' ? loc.settings.base_branch : 'the base branch',
  }
}

function deriveGate(key, state, cfg) {
  const am = state.autoMerge ?? {}
  switch (key) {
    case 'approval': {
      if (state.autoApprove) return ['failed', 'started with --no-approval, which never auto-merges']
      if (am.consent?.at) return ['passed', `you approved the plan on ${am.consent.day ?? am.consent.at.slice(0, 10)} with auto-merge on`]
      if (am.revoked) return ['failed', am.revoked]
      return ['failed', 'the plan approval in this run did not include auto-merge']
    }
    case 'ui': {
      const s = state.smoke
      if (s === 'passed') return ['passed', 'passed']
      if (s === 'n/a' || s === 'off') return ['passed', 'n/a (no UI check for this change)']
      if (s === 'pending' || s === undefined) return ['pending', 'not run yet']
      return ['failed', String(s)]
    }
    case 'app': {
      const p = state.platforms ?? {}
      const notHere = new Set(Array.isArray(state.checkedOn?.notHere) ? state.checkedOn.notHere : [])
      const parts = []
      let result = 'passed'
      for (const name of ['ios', 'android', 'web']) {
        const v = p[name] ?? 'n/a'
        const label = PLATFORM_NAME[name]
        if (v === 'passed') parts.push(`${label} passed`)
        else if (v === 'n/a') {
          if (notHere.has(name)) parts.push(`${label} n/a (another machine checks it)`)
        } else if (v === 'skipped') {
          parts.push(`${label} skipped${cfg.allowSkipped ? ' (allowed by allow_skipped_platforms)' : ''}`)
          if (!cfg.allowSkipped) result = 'failed'
        } else if (v === 'failed') {
          parts.push(`${label} failed`)
          result = 'failed'
        } else {
          parts.push(`${label} not run yet`)
          if (result === 'passed') result = 'pending'
        }
      }
      if (!parts.length) parts.push('n/a (no app paths changed)')
      const why = parts.join(', ') + (result === 'failed' && parts.some(s => s.endsWith('skipped')) && !cfg.allowSkipped ? ' (skipped blocks unless allow_skipped_platforms)' : '')
      return [result, why]
    }
    case 'mockup': {
      const m = state.mockup_check ?? 'n/a'
      if (m === 'passed') return ['passed', `the build matches mockup ${state.mockups?.chosen ?? ''}`.trim()]
      if (m === 'n/a') return ['passed', 'n/a (no mockup chosen)']
      if (m === 'pending') return ['pending', 'not run yet']
      return ['failed', String(m)]
    }
  }
  return ['pending', 'not checked yet']
}

function evaluateGates(loc, state, lines) {
  const cfg = autoMergeSettings(loc)
  const am = (state.autoMerge = state.autoMerge ?? {})
  am.recorded = am.recorded ?? {}
  if (lines !== undefined) {
    const n = Number(lines)
    if (!Number.isFinite(n) || n < 0) fail(`--lines needs a number, got "${lines}"`)
    am.recorded.size = n < cfg.maxLines ? { result: 'passed', why: `${n} lines (under ${cfg.maxLines})` } : { result: 'failed', why: `${n} lines (max_lines is ${cfg.maxLines})` }
  }
  if (!cfg.enabled) {
    am.result = 'off'
    am.gates = []
    am.failed = []
    am.evaluatedAt = new Date().toISOString()
    return
  }
  am.gates = GATES.map(g => {
    const [result, why] = g.derived ? deriveGate(g.key, state, cfg) : [am.recorded[g.key]?.result ?? 'pending', am.recorded[g.key]?.why ?? 'not checked yet']
    return { gate: g.key, label: g.label, result, why }
  })
  am.failed = am.gates.filter(g => g.result === 'failed').map(g => g.label)
  const pending = am.gates.filter(g => g.result === 'pending')
  am.result = am.failed.length ? 'review' : pending.length ? 'pending' : 'auto-merge'
  am.evaluatedAt = new Date().toISOString()
  try {
    am.sha = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
  } catch {
    am.sha = null
  }
}

const cell = s => String(s ?? '').replace(/\|/g, '/').replace(/\n/g, ' ')

/** The header line (without "## ") and the sentence under it. */
function gatesHeader(state, base) {
  const am = state.autoMerge ?? {}
  const pr = state.pr?.number ? `PR #${state.pr.number}` : 'the PR'
  if (am.result === 'off' || !am.gates?.length) return null
  if (state.stage === 'done') {
    if (am.mergedBy === 'auto') return ['Auto-merged', `Every gate passed, so this run merged ${pr} into ${base} on its own.`]
    return ['Merged on your approval', am.failed?.length ? `Auto-merge did not run (${am.failed.join(', ')}); you approved the merge.` : 'You approved the merge.']
  }
  if (am.result === 'auto-merge') return ['Auto-merge: every gate passed', `Merging ${pr} into ${base}.`]
  if (am.result === 'review') return [`Waiting for your review: ${am.failed.join(', ')}`, 'Auto-merge stopped because these gates did not pass. Approve and finish, or request changes.']
  const waiting = am.gates.filter(g => g.result === 'pending').map(g => g.label)
  return ['Auto-merge: checks still running', `Waiting on: ${waiting.join(', ')}.`]
}

function gatesMarkdown(state, base) {
  const h = gatesHeader(state, base)
  if (!h) return null
  const rows = state.autoMerge.gates.map(g => `| ${cell(g.label)} | ${cell(g.result)} | ${cell(g.why)} |`)
  return [`## ${h[0]}`, '', h[1], '', '| Gate | Result | Why |', '| --- | --- | --- |', ...rows, ''].join('\n')
}

const GATES_HEADING = /^## (Auto-merged|Auto-merge\b|Waiting for your review|Merged on your approval)/

/** Puts the gates block right under summary.md's "# " title, replacing an earlier block. */
function writeGatesBlock(file, block) {
  if (!existsSync(file)) fail(`no summary at ${file}; write it from packet-template.md first`)
  const lines = readFileSync(file, 'utf8').replace(/\r\n/g, '\n').split('\n')
  const start = lines.findIndex(l => GATES_HEADING.test(l))
  if (start !== -1) {
    let end = start + 1
    while (end < lines.length && !/^#{1,2} /.test(lines[end])) end++
    lines.splice(start, end - start)
  }
  if (block) {
    const title = lines.findIndex(l => /^# /.test(l))
    const at = title === -1 ? 0 : title + 1
    lines.splice(at, 0, ...(title === -1 ? [] : ['']), ...block.trimEnd().split('\n'))
  }
  const text = lines.join('\n').replace(/\n{3,}/g, '\n\n')
  writeFileSync(`${file}.tmp`, text.endsWith('\n') ? text : text + '\n')
  renameSync(`${file}.tmp`, file)
}

function stateCommentBody(state, summary, base) {
  const p = state.platforms ?? {}
  const lines = [
    `**Autopilot:** ${state.stage}${state.blockedReason ? ` (${state.blockedReason})` : ''}, round ${state.round ?? 0}`,
    '',
    `Smoke ${RESULT[state.smoke] ?? state.smoke} · iOS ${RESULT[p.ios] ?? p.ios} · Android ${RESULT[p.android] ?? p.android} · Web ${RESULT[p.web] ?? p.web}` +
      (state.mockup_check && state.mockup_check !== 'n/a' ? ` · Mockup ${RESULT[state.mockup_check] ?? state.mockup_check}` : ''),
  ]
  const gates = gatesMarkdown(state, base)
  if (gates) lines.push('', gates.replace(/^## (.*)$/m, '**$1**').trimEnd())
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
      // Auto-merge consent and gates (autopilot.auto_merge); see `consent`, `gate`, `gates`.
      autoMerge: null,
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
    const body = stateCommentBody(state, existsSync(sumFile) ? readFileSync(sumFile, 'utf8') : null, autoMergeSettings(loc).base)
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
  case 'consent': {
    const state = load(loc)
    const am = (state.autoMerge = state.autoMerge ?? {})
    if (rest[0] === 'revoke') {
      am.consent = null
      am.revoked = rest[1] ?? 'you turned auto-merge off for this run'
    } else if (rest.length) {
      fail('consent takes no arguments, or: revoke "why"')
    } else {
      if (state.autoApprove) fail('a --no-approval run never auto-merges, so it takes no consent')
      const now = new Date()
      am.consent = { at: now.toISOString(), day: now.toLocaleDateString('en-CA'), base: autoMergeSettings(loc).base }
      delete am.revoked
    }
    save(loc, state)
    break
  }
  case 'gate': {
    const [name, result, why] = rest
    const g = GATES.find(x => x.key === name)
    if (!g) fail(`unknown gate "${name ?? ''}"; one of: ${GATES.map(x => x.key).join(', ')}`)
    if (g.derived) fail(`gate ${name} comes from the state; set ${name === 'ui' ? 'smoke' : name === 'app' ? 'platforms.<platform>' : name === 'mockup' ? 'mockup_check' : 'it with consent'} instead`)
    if (name === 'size') fail('size comes from: gates --lines <n>')
    if (!GATE_RESULTS.includes(result)) fail(`gate result must be one of: ${GATE_RESULTS.join(', ')}`)
    const state = load(loc)
    const am = (state.autoMerge = state.autoMerge ?? {})
    am.recorded = { ...(am.recorded ?? {}), [name]: { result, why: why ?? result } }
    save(loc, state)
    break
  }
  case 'gates': {
    const i = rest.indexOf('--lines')
    const state = load(loc)
    const cfg = autoMergeSettings(loc)
    if (rest.includes('--as-is')) {
      if (!state.autoMerge?.gates) fail('no gates evaluated yet; run gates first')
    } else evaluateGates(loc, state, i === -1 ? undefined : rest[i + 1])
    save(loc, state)
    const block = gatesMarkdown(state, cfg.base)
    if (rest.includes('--write')) writeGatesBlock(join(loc.dir, 'summary.md'), block)
    process.stdout.write(`result: ${state.autoMerge.result}${state.autoMerge.failed?.length ? ` (failed: ${state.autoMerge.failed.join(', ')})` : ''}\n`)
    if (block) process.stdout.write('\n' + block)
    else process.stdout.write('Auto-merge is off for this repo (autopilot.auto_merge.enabled is not true).\n')
    break
  }
  default:
    fail(`unknown command "${cmd ?? ''}"; one of: dir, init, stage, set, show, sync-pr, pull-pr, consent, gate, gates`)
}
