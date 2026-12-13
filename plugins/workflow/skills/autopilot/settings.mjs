// Shared by state.mjs and render-review.mjs: finds the feature branch, the main checkout and
// the packet folder, and reads the few workflow.md settings the scripts need.
//
// workflow.md's frontmatter is read with a small YAML subset reader (nested maps by
// indentation, scalars, quoted strings, inline [a, b] lists, # comments), which covers the
// plugin template. No dependencies, so the scripts run anywhere Node 18+ runs.

import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, isAbsolute, join, resolve } from 'node:path'

export const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()

function scalar(raw) {
  const v = raw.trim()
  if (v === '') return null
  if (/^".*"$/.test(v) || /^'.*'$/.test(v)) return v.slice(1, -1)
  if (/^\[.*\]$/.test(v)) {
    const inner = v.slice(1, -1).trim()
    return inner ? inner.split(',').map(s => scalar(s)) : []
  }
  if (v === 'true') return true
  if (v === 'false') return false
  if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v)
  return v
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
    } else if (/^\{.*\}$/.test(rest)) {
      const obj = {}
      for (const pair of rest.slice(1, -1).split(',')) {
        const i = pair.indexOf(':')
        if (i > 0) obj[pair.slice(0, i).trim()] = scalar(pair.slice(i + 1))
      }
      parent[key] = obj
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
