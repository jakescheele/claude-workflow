// Shared by state.mjs and render-review.mjs: finds the feature branch, the main checkout and
// the packet folder, and reads the few workflow.md settings the scripts need.
//
// workflow.md's frontmatter is read with a small YAML subset reader (nested maps by
// indentation, scalars, quoted strings, inline [a, b] lists and {a: b} maps, nested to any
// depth, # comments), which covers the plugin template. No dependencies, so the scripts run anywhere Node 18+ runs.

import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, isAbsolute, join, resolve } from 'node:path'

export const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()

function scalar(raw) {
  const v = raw.trim()
  if (v === '') return null
  if (/^".*"$/.test(v) || /^'.*'$/.test(v)) return v.slice(1, -1)
  if (v.startsWith('[') || v.startsWith('{')) {
    const c = collection(v, 0)
    if (c && c.end === v.length) return c.value
  }
  if (v === 'true') return true
  if (v === 'false') return false
  if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v)
  return v
}

const skipSpace = (s, i) => {
  while (/\s/.test(s[i] ?? '')) i++
  return i
}

/** The index just past the quoted string starting at i, or -1 when it never closes. */
function quoteEnd(s, i) {
  const q = s[i]
  for (let j = i + 1; j < s.length; j++) {
    if (q === '"' && s[j] === '\\') j++
    else if (s[j] === q) {
      if (q === "'" && s[j + 1] === "'") j++
      else return j + 1
    }
  }
  return -1
}

/**
 * One key or value inside an inline [..] or {..}, ending at a character of `stops`. A nested
 * collection or quoted string is read whole; anything else is plain text, in which balanced
 * brackets belong to the text (app/[id].tsx).
 */
function item(s, from, stops) {
  const start = skipSpace(s, from)
  let whole = null
  if (s[start] === '[' || s[start] === '{') whole = collection(s, start)
  else if (s[start] === '"' || s[start] === "'") {
    const end = quoteEnd(s, start)
    if (end > 0) whole = { value: s.slice(start + 1, end - 1), end }
  }
  if (whole) {
    const end = skipSpace(s, whole.end)
    if (end < s.length && stops.includes(s[end])) return { value: whole.value, end, raw: s.slice(start, whole.end) }
  }
  let depth = 0
  let end = start
  for (; end < s.length; end++) {
    const c = s[end]
    if (c === '[' || c === '{') depth++
    else if (depth > 0 && (c === ']' || c === '}')) depth--
    else if (depth === 0 && stops.includes(c)) break
  }
  const raw = s.slice(start, end).trim()
  return { value: scalar(raw), end, raw }
}

/** The inline [..] list or {..} map opening at i and the index past it, or null when malformed. */
function collection(s, i) {
  const isMap = s[i] === '{'
  const close = isMap ? '}' : ']'
  const value = isMap ? {} : []
  i = skipSpace(s, i + 1)
  while (i < s.length) {
    if (s[i] === close) return { value, end: i + 1 }
    const first = item(s, i, isMap ? ':,}' : ',]')
    i = first.end
    if (!isMap) value.push(first.value)
    else if (s[i] === ':') {
      const second = item(s, i + 1, ',}')
      value[first.raw.replace(/^["']|["']$/g, '')] = second.value
      i = second.end
    }
    if (s[i] === ',') i = skipSpace(s, i + 1)
    else if (s[i] !== close) return null
  }
  return null
}

/** Strips a trailing # comment that is outside quotes. */
function stripComment(line) {
  let q = null
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (q) {
      if (c === q) q = null
    } else if (c === '"' || c === "'") q = c
    else if (c === '#' && (i === 0 || /\s/.test(line[i - 1]))) return line.slice(0, i)
  }
  return line
}

export function parseFrontmatter(text) {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---/)
  if (!m) return {}
  const root = {}
  const stack = [{ indent: -1, node: root }]
  for (const rawLine of m[1].split(/\r?\n/)) {
    const line = stripComment(rawLine).replace(/\s+$/, '')
    if (!line.trim() || line.trim().startsWith('- ')) continue
    const indent = line.match(/^ */)[0].length
    const kv = line.trim().match(/^("[^"]+"|'[^']+'|[^:]+):(\s.*)?$/)
    if (!kv) continue
    const key = kv[1].replace(/^["']|["']$/g, '').trim()
    while (stack.length > 1 && stack[stack.length - 1].indent >= indent) stack.pop()
    const parent = stack[stack.length - 1].node
    const rest = (kv[2] ?? '').trim()
    if (rest === '') {
      parent[key] = {}
      stack.push({ indent, node: parent[key] })
    } else parent[key] = scalar(rest)
  }
  return root
}

export function fail(prefix, msg) {
  process.stderr.write(`${prefix}: ${msg}\n`)
  process.exit(1)
}

/**
 * The branch, roots, settings and packet folder for the checkout in the current directory.
 * Packet folder: <main checkout>/<autopilot.state_dir>/<branch with / as ->, default
 * .claude/autopilot/<branch with / as ->, the path the project board reads.
 */
export function locate(prefix) {
  const branch = git('branch', '--show-current')
  const repoRoot = dirname(git('rev-parse', '--path-format=absolute', '--git-common-dir'))
  const worktree = git('rev-parse', '--show-toplevel')
  const file = [join(worktree, '.claude', 'workflow.md'), join(repoRoot, '.claude', 'workflow.md')].find(existsSync)
  const settings = file ? parseFrontmatter(readFileSync(file, 'utf8')) : {}
  const ap = typeof settings.autopilot === 'object' && settings.autopilot ? settings.autopilot : {}
  const protectedBranches = new Set(
    [...(Array.isArray(settings.protected_branches) ? settings.protected_branches : ['main', 'dev']), settings.base_branch, settings.release_branch]
      .filter(b => typeof b === 'string' && b && b !== 'none'),
  )
  if (!branch || protectedBranches.has(branch)) {
    fail(prefix, `run this from a feature worktree (current branch: ${branch || 'detached'})`)
  }
  const stateDir = typeof ap.state_dir === 'string' && ap.state_dir ? ap.state_dir : '.claude/autopilot'
  const reviewDir = typeof ap.review_dir === 'string' && ap.review_dir ? ap.review_dir : '.claude/review'
  const base = isAbsolute(stateDir) ? stateDir : resolve(repoRoot, stateDir)
  const dir = join(base, branch.replace(/\//g, '-'))
  return {
    branch,
    repoRoot,
    worktree,
    settings,
    autopilot: ap,
    dir,
    file: join(dir, 'state.json'),
    reviewDir: isAbsolute(reviewDir) ? reviewDir : resolve(worktree, reviewDir),
  }
}

export function repoSlug() {
  try {
    const m = git('remote', 'get-url', 'origin').match(/github\.com[:/]([^/]+\/[^/.]+?)(\.git)?$/)
    return m ? m[1] : null
  } catch {
    return null
  }
}
