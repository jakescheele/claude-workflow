#!/usr/bin/env node
// Turns this branch's /workflow:autopilot packet (summary.md, state.json, shots/) into a
// review page that the session publishes as an Artifact. See ./SKILL.md Phase 5.
//
// Run it from inside the feature worktree (or a remote session's checkout):
//   node "<this folder>/render-review.mjs"
//
// It writes <worktree>/<autopilot.review_dir>/review.html (default .claude/review/) plus a
// copy of the shots (git-ignored; inside the worktree so the Artifact tool may publish it),
// then prints the publish arguments as JSON:
//   { "file_path": "...", "files": { "shots/ios-01-x.png": "/abs/path", "shots/old.png": null }, "url": "..." | null }
// `files` maps every shot to publish; a shot published before and gone now maps
// to null so the republish removes it. `url` is the page's address from an
// earlier publish, if there was one.
//
// The page's eyebrow is autopilot.review_label from workflow.md, default "<repo name> review".
//
// Markdown support is the subset packet-template.md uses: #/##/### headings,
// paragraphs, "-" lists, tables (a table of images becomes a screenshot grid),
// fenced code, and inline `code`, **bold**, [links](https://...) and
// ![images](shots/...).

import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { fail as failWith, locate, repoSlug as slugOf } from './settings.mjs'

const fail = msg => failWith('autopilot review', msg)

// ---------------------------------------------------------------- locate

const loc = locate('autopilot review')
const { branch } = loc
const packet = loc.dir
const stateFile = join(packet, 'state.json')
const summaryFile = join(packet, 'summary.md')
if (!existsSync(stateFile)) fail(`no state file at ${stateFile}`)
if (!existsSync(summaryFile)) fail(`no summary at ${summaryFile}; write it from packet-template.md first`)

const state = JSON.parse(readFileSync(stateFile, 'utf8'))
const summary = readFileSync(summaryFile, 'utf8')

const repoSlug = slugOf()
const reviewLabel =
  typeof loc.autopilot.review_label === 'string' && loc.autopilot.review_label
    ? loc.autopilot.review_label
    : `${repoSlug ? repoSlug.split('/')[1] : basename(loc.repoRoot)} review`

// ---------------------------------------------------------------- markdown

const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const safeImg = src => /^shots\/[\w.-]+\.(png|jpe?g|webp)$/i.test(src)
const safeHref = href => /^https:\/\//i.test(href)

function inline(text) {
  // Code spans first, so nothing inside them is treated as markup.
  const codes = []
  let s = text.replace(/`([^`]+)`/g, (_, c) => {
    codes.push(c)
    return `\u0000${codes.length - 1}\u0000`
  })
  s = esc(s)
  s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (all, alt, src) =>
    safeImg(src) ? `<img src="${src}" alt="${alt}" loading="lazy">` : alt,
  )
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (all, label, href) =>
    safeHref(href) ? `<a href="${href}" target="_blank" rel="noopener">${label}</a>` : label,
  )
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${esc(codes[Number(i)])}</code>`)
}

const cells = row =>
  row
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map(c => c.trim())

const imageOnly = cell => /^!\[[^\]]*\]\([^)\s]+\)$/.test(cell)

function table(lines) {
  const head = cells(lines[0])
  const body = lines.slice(2).map(cells)
  const filled = body.flat().filter(Boolean)
  if (filled.length && filled.every(imageOnly)) {
    // A table of screenshots: one figure per image, captioned with its column (iOS, Android...).
    const figs = []
    for (const row of body) {
      row.forEach((cell, i) => {
        const m = cell.match(/^!\[([^\]]*)\]\(([^)\s]+)\)$/)
        if (!m || !safeImg(m[2])) return
        figs.push(
          `<figure class="shot"><button type="button" class="shot-open" data-src="${m[2]}" data-alt="${esc(m[1])}" aria-label="Enlarge: ${esc(m[1])}">` +
            `<img src="${m[2]}" alt="${esc(m[1])}" loading="lazy"></button>` +
            `<figcaption><span class="platform">${inline(head[i] ?? '')}</span>${esc(m[1])}</figcaption></figure>`,
        )
      })
    }
    return `<div class="shots">${figs.join('')}</div>`
  }
  const th = head.map(c => `<th>${inline(c)}</th>`).join('')
  const tr = body.map(r => `<tr>${r.map(c => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')
  return `<div class="table-wrap"><table><thead><tr>${th}</tr></thead><tbody>${tr}</tbody></table></div>`
}

function markdown(src) {
  const lines = src.replace(/\r\n/g, '\n').split('\n')
  const out = []
  let title = null
  let para = []
  let list = []
  const flushPara = () => {
    if (para.length) out.push(`<p>${inline(para.join(' '))}</p>`)
    para = []
  }
  const flushList = () => {
    if (list.length) out.push(`<ul>${list.map(i => `<li>${inline(i)}</li>`).join('')}</ul>`)
    list = []
  }
  const flush = () => {
    flushPara()
    flushList()
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (/^```/.test(line)) {
      flush()
      const code = []
      while (++i < lines.length && !/^```/.test(lines[i])) code.push(lines[i])
      out.push(`<pre><code>${esc(code.join('\n'))}</code></pre>`)
      continue
    }
    if (/^\|/.test(line) && i + 1 < lines.length && /^\|?\s*:?-{3,}/.test(lines[i + 1])) {
      flush()
      const rows = [line]
      while (i + 1 < lines.length && /^\|/.test(lines[i + 1])) rows.push(lines[++i])
      out.push(table(rows))
      continue
    }
    const h = line.match(/^(#{1,3})\s+(.*)$/)
    if (h) {
      flush()
      if (h[1] === '#' && title === null) {
        title = h[2].trim()
        continue
      }
      const level = h[1].length === 1 ? 2 : h[1].length
      out.push(`<h${level}>${inline(h[2].trim())}</h${level}>`)
      continue
    }
    const li = line.match(/^\s*[-*]\s+(.*)$/)
    if (li) {
      flushPara()
      list.push(li[1])
      continue
    }
    if (!line.trim()) {
      flush()
      continue
    }
    flushList()
    para.push(line.trim())
  }
  flush()
  return { title: title ?? state.title ?? branch, body: out.join('\n') }
}

// ---------------------------------------------------------------- page

const STAGE_LABEL = {
  setup: 'Setting up',
  planning: 'Planning',
  'awaiting-approval': 'Plan waiting for you',
  building: 'Building',
  'awaiting-sim': 'Waiting for the sim queue',
  'sim-testing': 'Testing in simulators',
  'ready-for-review': 'Ready for your review',
  fixing: 'Making your changes',
  finishing: 'Merging',
  done: 'Merged',
  blocked: 'Needs your answer',
}
const RESULT_LABEL = { passed: 'Passed', failed: 'Failed', skipped: 'Skipped', pending: 'Not run' }
const checks = [
  ['Smoke test', state.smoke],
  ['iOS', state.platforms?.ios],
  ['Android', state.platforms?.android],
  ['Web', state.platforms?.web],
  ['Mockup check', state.mockup_check],
].filter(([, v]) => v && v !== 'n/a')

// Which machine ran the app checks (app_check.by_host), e.g. "Checked on Mac: iOS, Web. Android not checked there."
const HOST_LABEL = { mac: 'Mac', windows: 'Windows', linux: 'Linux', unknown: 'an unknown machine' }
const PLATFORM_LABEL = { ios: 'iOS', android: 'Android', web: 'Web' }
const names = list => (Array.isArray(list) ? list : []).map(p => PLATFORM_LABEL[p] ?? String(p))
const checkedOn = (() => {
  const c = state.checkedOn
  if (!c || typeof c !== 'object' || !c.host) return null
  const host = HOST_LABEL[c.host] ?? String(c.host)
  const here = names(c.platforms)
  const notHere = names(c.notHere)
  let text = `Checked on ${host}${here.length ? `: ${here.join(', ')}` : ' (no platforms)'}`
  if (notHere.length) text += `. ${notHere.join(', ')} not checked there`
  return `<span>${esc(text)}</span>`
})()

const { title, body } = markdown(summary)
const updated = new Date(state.updatedAt ?? Date.now())
const day = updated.toISOString().slice(0, 10)
const issueLink =
  state.issue && repoSlug
    ? `<a href="https://github.com/${repoSlug}/issues/${state.issue}" target="_blank" rel="noopener">Issue #${state.issue}</a>`
    : state.issue
      ? `Issue #${state.issue}`
      : null
const prLink = state.pr?.url && safeHref(state.pr.url) ? `<a href="${esc(state.pr.url)}" target="_blank" rel="noopener">PR #${esc(String(state.pr.number))}</a>` : null
const stageClass = state.stage === 'blocked' ? 'warn' : state.stage === 'done' ? 'good' : state.needsYou ? 'accent' : 'quiet'

const html = `<title>${esc(title)}</title>
<meta name="claude:viewport-fit-sides" content="cover">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=JetBrains+Mono:wght@400;500&display=swap">
<style>
/* Layout: one reading column; a status header, the summary sections, screenshots in a phone-width grid. */
:root {
  --bg: #f6f6fa; --surface: #ffffff; --surface-2: #ececf3; --border: #dcdce6;
  --fg: #16161d; --fg-2: #55556b; --fg-3: #8a8aa0;
  --accent: #5b4be0; --accent-soft: #e9e6fd;
  --good: #1d8f55; --good-soft: #def5e8; --bad: #c43c3c; --bad-soft: #fbe3e3; --warn: #b8581c; --warn-soft: #fcebdc;
  --font-body: "Inter", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
  --font-mono: "JetBrains Mono", ui-monospace, "SF Mono", Menlo, monospace;
}
@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) {
  --bg: #0c0c0f; --surface: #16161a; --surface-2: #1f1f26; --border: #2d2d38;
  --fg: #f2f2f5; --fg-2: #9494a8; --fg-3: #6c6c86;
  --accent: #9a8cff; --accent-soft: #252046;
  --good: #34c47a; --good-soft: #12301f; --bad: #e05252; --bad-soft: #3a1717; --warn: #f0813a; --warn-soft: #3a2212;
  color-scheme: dark;
} }
:root[data-theme="dark"] {
  --bg: #0c0c0f; --surface: #16161a; --surface-2: #1f1f26; --border: #2d2d38;
  --fg: #f2f2f5; --fg-2: #9494a8; --fg-3: #6c6c86;
  --accent: #9a8cff; --accent-soft: #252046;
  --good: #34c47a; --good-soft: #12301f; --bad: #e05252; --bad-soft: #3a1717; --warn: #f0813a; --warn-soft: #3a2212;
  color-scheme: dark;
}
* { box-sizing: border-box; }
body {
  background: var(--bg); color: var(--fg); font: 400 15px/1.6 var(--font-body);
  padding-left: max(16px, env(safe-area-inset-left, 0px)); padding-right: max(16px, env(safe-area-inset-right, 0px));
  padding-block: 32px 64px;
}
main { max-width: 860px; margin: 0 auto; display: grid; gap: 28px; }
a { color: var(--accent); text-underline-offset: 2px; }
a:focus-visible, button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; border-radius: 6px; }
header { display: grid; gap: 14px; padding-bottom: 24px; border-bottom: 1px solid var(--border); }
.eyebrow { font: 600 12px/1 var(--font-body); letter-spacing: .08em; text-transform: uppercase; color: var(--fg-3); }
h1 { margin: 0; font: 800 clamp(24px, 4.2vw, 34px)/1.15 var(--font-body); letter-spacing: -.02em; text-wrap: balance; }
.meta { display: flex; flex-wrap: wrap; gap: 6px 16px; color: var(--fg-2); font-size: 13px; }
.meta code { font: 500 12px var(--font-mono); color: var(--fg-2); }
.status { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.pill { display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border-radius: 999px; font: 600 12.5px/1.4 var(--font-body);
  background: var(--surface-2); color: var(--fg-2); }
.pill::before { content: ""; width: 7px; height: 7px; border-radius: 50%; background: currentColor; }
.pill.accent { background: var(--accent-soft); color: var(--accent); }
.pill.good, .pill.passed { background: var(--good-soft); color: var(--good); }
.pill.failed { background: var(--bad-soft); color: var(--bad); }
.pill.warn { background: var(--warn-soft); color: var(--warn); }
.pill.stage { font-size: 13px; padding: 5px 12px; }
.pill .k { color: var(--fg-2); font-weight: 500; }
.content { display: grid; gap: 14px; min-width: 0; }
.content h2 { margin: 18px 0 0; font: 700 19px/1.3 var(--font-body); letter-spacing: -.01em; text-wrap: balance; }
.content h3 { margin: 10px 0 0; font: 650 16px/1.35 var(--font-body); color: var(--fg); }
.content p, .content ul { margin: 0; max-width: 68ch; }
.content ul { padding-left: 1.2em; display: grid; gap: 6px; }
.content li::marker { color: var(--fg-3); }
.content code { font: 500 .88em var(--font-mono); background: var(--surface-2); padding: 1px 5px; border-radius: 4px; }
pre { margin: 0; overflow-x: auto; background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: 12px 14px; }
pre code { font: 400 13px/1.5 var(--font-mono); background: none; padding: 0; white-space: pre; }
.table-wrap { overflow-x: auto; }
table { border-collapse: collapse; font-size: 14px; }
th, td { text-align: left; padding: 6px 12px 6px 0; border-bottom: 1px solid var(--border); vertical-align: top; }
th { font-weight: 600; color: var(--fg-2); }
.shots { display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 14px; align-items: start; }
@media (min-width: 700px) { .shots { grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 18px; } }
.shot { margin: 0; display: grid; gap: 8px; min-width: 0; }
.shot-open { all: unset; cursor: zoom-in; display: block; border-radius: 14px; overflow: hidden; background: var(--surface-2);
  border: 1px solid var(--border); }
.shot img { display: block; width: 100%; height: auto; max-width: 100%; }
.shot figcaption { font-size: 13px; color: var(--fg-2); line-height: 1.4; }
.platform { display: block; font: 600 11px/1.4 var(--font-body); letter-spacing: .07em; text-transform: uppercase; color: var(--fg-3); }
dialog { border: 0; padding: 0; background: transparent; max-width: min(92vw, 720px); max-height: 92vh; }
dialog::backdrop { background: rgba(0, 0, 0, .72); }
dialog img { display: block; max-width: 100%; max-height: 86vh; border-radius: 16px; }
dialog p { margin: 8px 0 0; color: #f2f2f5; font-size: 13px; text-align: center; }
footer { color: var(--fg-3); font-size: 12.5px; border-top: 1px solid var(--border); padding-top: 16px; }
@media (prefers-reduced-motion: no-preference) { .shot-open { transition: transform .15s ease; } .shot-open:hover { transform: translateY(-2px); } }
</style>
<main>
  <header>
    <div class="eyebrow">${esc(reviewLabel)}</div>
    <h1>${esc(title)}</h1>
    <div class="meta">
      ${[issueLink, prLink, `<span>Branch <code>${esc(branch)}</code></span>`, `<span>Round ${state.round ? state.round + 1 : 1}</span>`, `<span>Updated ${day}</span>`, checkedOn].filter(Boolean).join('\n      ')}
    </div>
    <div class="status">
      <span class="pill stage ${stageClass}">${esc(STAGE_LABEL[state.stage] ?? state.stage)}</span>
      ${checks.map(([k, v]) => `<span class="pill ${esc(v)}"><span class="k">${k}</span> ${esc(RESULT_LABEL[v] ?? v)}</span>`).join('\n      ')}
    </div>
  </header>
  <section class="content">
${body}
  </section>
  <footer>Written by /workflow:autopilot from the branch's review packet. Approve or request changes in the Claude session that built it.</footer>
</main>
<dialog id="viewer"><img id="viewer-img" alt=""><p id="viewer-cap"></p></dialog>
<script>
(function () {
  var d = document.getElementById('viewer');
  if (!d || typeof d.showModal !== 'function') return;
  var img = document.getElementById('viewer-img');
  var cap = document.getElementById('viewer-cap');
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('.shot-open');
    if (b) { img.src = b.dataset.src; img.alt = b.dataset.alt; cap.textContent = b.dataset.alt; d.showModal(); return; }
    if (d.open && (e.target === d || e.target === img)) d.close();
  });
})();
</script>
`

// ---------------------------------------------------------------- write

const outDir = loc.reviewDir
const outShots = join(outDir, 'shots')
rmSync(outShots, { recursive: true, force: true })
mkdirSync(outShots, { recursive: true })

const srcShots = join(packet, 'shots')
const shots = existsSync(srcShots) ? readdirSync(srcShots).filter(f => /\.(png|jpe?g|webp)$/i.test(f)).sort() : []
const files = {}
for (const f of shots) {
  copyFileSync(join(srcShots, f), join(outShots, f))
  files[`shots/${f}`] = join(outShots, f)
}
for (const old of state.review?.files ?? []) {
  if (!(old in files)) files[old] = null
}

const missing = [...body.matchAll(/src="(shots\/[^"]+)"/g)].map(m => m[1]).filter(p => !(p in files))
if (missing.length) fail(`summary.md shows screenshots that aren't in ${srcShots}: ${[...new Set(missing)].join(', ')}`)

const outFile = join(outDir, 'review.html')
writeFileSync(`${outFile}.tmp`, html)
renameSync(`${outFile}.tmp`, outFile)

// Remember what this page publishes, so the next round can remove dropped shots.
state.review = { ...(state.review ?? {}), files: Object.keys(files).filter(k => files[k] !== null), renderedAt: new Date().toISOString() }
writeFileSync(`${stateFile}.tmp`, JSON.stringify(state, null, 2) + '\n')
renameSync(`${stateFile}.tmp`, stateFile)

process.stdout.write(JSON.stringify({ file_path: outFile, files, url: state.review.url ?? null }, null, 2) + '\n')
