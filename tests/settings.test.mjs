// Tests for the workflow.md frontmatter reader. Run from the repo root: node --test tests/*.test.mjs
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { parseFrontmatter } from '../plugins/workflow/skills/autopilot/settings.mjs'

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const parse = yaml => parseFrontmatter(`---\n${yaml}\n---\n`)
const value = inline => parse(`k: ${inline}`).k

const BY_HOST = { mac: ['ios', 'web'], windows: ['android', 'web'] }

test('one-line and multi-line by_host read the same', () => {
  const oneLine = parse('app_check:\n  by_host: {mac: [ios, web], windows: [android, web]}\n  remote: web')
  const multiLine = parse('app_check:\n  by_host:\n    mac: [ios, web]\n    windows: [android, web]\n  remote: web')
  assert.deepEqual(oneLine, { app_check: { by_host: BY_HOST, remote: 'web' } })
  assert.deepEqual(multiLine, oneLine)
})

test('flow maps and lists nest', () => {
  assert.deepEqual(value('{a: [x, y], b: []}'), { a: ['x', 'y'], b: [] })
  assert.deepEqual(value('{a: {b: {c: [1, true]}}, d: {}}'), { a: { b: { c: [1, true] } }, d: {} })
  assert.deepEqual(value('[a, [b, c], {d: [e]}]'), ['a', ['b', 'c'], { d: ['e'] }])
  assert.deepEqual(value('[a, b]'), ['a', 'b'])
  assert.deepEqual(value('{}'), {})
  assert.deepEqual(value('[]'), [])
  assert.deepEqual(value('[a, b, ]'), ['a', 'b'])
  assert.deepEqual(value('{mac: [ios], }'), { mac: ['ios'] })
})

test('quoted strings keep commas, brackets and colons', () => {
  assert.deepEqual(value('["a, b", \'[c]\', "}"]'), ['a, b', '[c]', '}'])
  assert.deepEqual(value('{needed: "sim: needed", "x, y": "[e2e] LANE"}'), { needed: 'sim: needed', 'x, y': '[e2e] LANE' })
  assert.deepEqual(value('["say \\"hi, all\\"", b]'), ['say \\"hi, all\\"', 'b'])
  assert.equal(value('"[e2e] HOLDING"'), '[e2e] HOLDING')
})

test('plain text keeps its own brackets, colons and apostrophes', () => {
  assert.deepEqual(value('[app/[id].tsx, [slug]/page.tsx, b]'), ['app/[id].tsx', '[slug]/page.tsx', 'b'])
  assert.deepEqual(value('[npm run e2e:smoke, priority:high]'), ['npm run e2e:smoke', 'priority:high'])
  assert.deepEqual(value("[the user's stuff, b]"), ["the user's stuff", 'b'])
  assert.deepEqual(value('[.claude/autopilot/<worktree name>]'), ['.claude/autopilot/<worktree name>'])
  assert.equal(value('[e2e] HOLDING'), '[e2e] HOLDING')
  assert.equal(value('[e2e] LANE [1]'), '[e2e] LANE [1]')
  assert.equal(value('[unclosed, [x]'), '[unclosed, [x]')
})

test('a trailing comment after a flow map is dropped', () => {
  assert.deepEqual(parse('by_host: {mac: ["a # b"]}   # note: {not, parsed}'), { by_host: { mac: ['a # b'] } })
})

test('the plugin template parses, with nested inline maps and lists', () => {
  const s = parseFrontmatter(read('plugins/workflow/templates/workflow.md'))
  assert.deepEqual(s.protected_branches, ['main', 'dev'])
  assert.deepEqual(s.app_check.by_host, {})
  assert.deepEqual(s.app_check.platforms, [])
  assert.deepEqual(s.sim_queue.labels, { needed: 'sim: needed', testing: 'sim: testing', passed: 'sim: passed', failed: 'sim: failed' })
  assert.deepEqual(s.issues.type_labels, { feat: 'enhancement', fix: 'bug', docs: 'documentation' })
  assert.deepEqual(s.issues.priority_labels, ['priority:critical', 'priority:high', 'priority:medium', 'priority:low'])
})

test('every by_host example in the template, README and app-check skill parses', () => {
  const files = ['plugins/workflow/templates/workflow.md', 'README.md', 'plugins/workflow/skills/app-check/SKILL.md']
  const examples = files.flatMap(f => [...read(f).matchAll(/by_host: (\{.*\})/g)].map(m => [f, m[1]]))
    // the app-check skill shows the shape with "..." placeholders
    .map(([f, ex]) => [f, ex.replaceAll('[...]', '[]')])
  assert.ok(examples.length >= 4)
  for (const [file, example] of examples) {
    for (const [host, platforms] of Object.entries(value(example))) {
      assert.ok(['mac', 'windows', 'linux'].includes(host), `${file}: host ${host}`)
      assert.ok(Array.isArray(platforms) && platforms.every(p => ['ios', 'android', 'web'].includes(p)), `${file}: ${example}`)
    }
  }
})
