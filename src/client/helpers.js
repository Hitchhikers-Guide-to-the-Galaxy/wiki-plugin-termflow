// wiki-plugin-termflow — pure helpers, import-free so node --test can exercise
// them without a DOM.
//
// The source of truth is one runnable bash script held in the TermFlow item's
// text: a preamble (shebang, title, a `# ── guards ──` block of named bash
// functions) followed by one step block per gated item:
//
//   # ── step <itemId> [tty] [needs: <guard>] ──
//   <body>                              when there is no guard
//
//   # ── step <itemId> needs: <fn> ──
//   if <fn>; then
//   <body>
//   fi                                  when guarded by a shell function
//
// A guard is `<kind> <expr>`; the default kind is `shell` and its expr is the
// bare name of a function from the preamble — so the same function gates the
// step in the page and guards it when the script is run standalone. Other kinds
// (done/page/status) are evaluated by TermFlow and are NOT wrapped in `if`.

export const expand = text =>
  String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

// The live engine is local-first only; elsewhere the item is display-only.
export const isLocalHost = hostname =>
  hostname === 'localhost' ||
  hostname === '127.0.0.1' ||
  hostname === '::1' ||
  hostname === '[::1]' ||
  hostname.endsWith('.localhost')

// Two contexts count as local. Either the wiki's own origin is local
// (localhost / *.localhost), OR the page was served by the local mirror farm,
// which sets window.isLocalMirror via the wiki-security-author client. The
// mirror serves real public domain names, so the hostname can't reveal it.
// Kept import-free (isMirror passed in) so node --test can run it.
export const isLocalContext = (hostname, isMirror) =>
  isLocalHost(hostname) || Boolean(isMirror)

// Shell guards reach the terminal service; default and override mirror Terminal.
// Same default as wiki-plugin-terminal: reached by name through Caddy (hitchhiker
// port policy — never a hardcoded port), scheme following the PAGE protocol so
// an https mirror page doesn't make blocked mixed-content calls. Explicit
// item.service (full URL) always wins.
export const serviceBase = (item, protocol = 'http:') => {
  if (item.service) return item.service.replace(/\/$/, '')
  const scheme = protocol === 'https:' ? 'https' : 'http'
  return `${scheme}://terminal.localhost`
}

export const workflowTitle = text =>
  (String(text || '').match(/#\s*wiki-workflow:\s*(.+)/) || [])[1]?.trim()

// Guard kinds other than shell are evaluated in-engine and never wrapped in a
// bash `if`. Anything else is a shell guard whose expr is a function/test.
const NONSHELL_KINDS = new Set(['done', 'page', 'status'])

export const guardKind = guard => {
  const g = String(guard || '').trim()
  if (!g) return { kind: 'shell', expr: '' }
  const [first, ...rest] = g.split(/\s+/)
  if (NONSHELL_KINDS.has(first)) return { kind: first, expr: rest.join(' ') }
  return { kind: 'shell', expr: g }
}

// ── parse ────────────────────────────────────────────────────────────────────

const STEP_RE = /^#.*?\bstep\s+([A-Za-z0-9_-]+)\b(.*)$/
const RULE_RE = /[─\s]+$/ // trailing box-drawing rule + whitespace

const trimBlank = lines => {
  let a = 0
  let b = lines.length
  while (a < b && lines[a].trim() === '') a++
  while (b > a && lines[b - 1].trim() === '') b--
  return lines.slice(a, b)
}

// Pull the body out of an `if <fn>; then … fi` wrapper (matching the LAST `fi`,
// so a guarded body may itself contain an if/fi). Otherwise return as-is.
const unwrap = lines => {
  const body = trimBlank(lines)
  if (body.length >= 2 && /^if .+; then$/.test(body[0])) {
    let fi = -1
    for (let i = body.length - 1; i > 0; i--) if (body[i].trim() === 'fi') { fi = i; break }
    if (fi > 0) return trimBlank(body.slice(1, fi)).join('\n')
  }
  return body.join('\n')
}

export const parseScript = text => {
  const lines = String(text || '').split('\n')
  const first = lines.findIndex(l => STEP_RE.test(l))
  if (first === -1) return { preamble: lines.join('\n').replace(/\n+$/, ''), steps: [] }
  const preamble = lines.slice(0, first).join('\n').replace(/\n+$/, '')
  const steps = []
  let cur = null
  let buf = []
  const flush = () => { if (cur) { cur.body = unwrap(buf); steps.push(cur); buf = [] } }
  for (let i = first; i < lines.length; i++) {
    const m = lines[i].match(STEP_RE)
    if (m) {
      flush()
      const rest = m[2].replace(RULE_RE, '')
      const ni = rest.search(/\bneeds:/)
      const head = ni >= 0 ? rest.slice(0, ni) : rest
      const guard = ni >= 0 ? rest.slice(ni).replace(/^needs:\s*/, '').trim() : ''
      cur = { id: m[1] }
      if (guard) cur.guard = guard
      if (/\btty\b/.test(head)) cur.tty = true
    } else if (cur) {
      buf.push(lines[i])
    }
  }
  flush()
  return { preamble, steps }
}

// ── generate ───────────────────────────────────────────────────────────────

const stepMarker = s =>
  `# ── step ${s.id}${s.tty ? ' tty' : ''}${s.guard ? ` needs: ${s.guard}` : ''} ──`

const stepBody = s => {
  if (s.guard && guardKind(s.guard).kind === 'shell')
    return `if ${s.guard}; then\n${s.body || ''}\nfi`
  return s.body || ''
}

export const defaultPreamble = title =>
  `#!/usr/bin/env bash\n# wiki-workflow: ${title || 'workflow'}\n\n` +
  `# ── guards ──\n# define guard functions here, then reference them with:  needs: <fn>`

export const generateScript = (preamble, steps) =>
  `${(preamble || '').replace(/\n+$/, '')}\n` +
  steps.map(s => `\n${stepMarker(s)}\n${stepBody(s)}\n`).join('')

// Regenerating from the page keeps freshly gathered bodies but preserves the
// authored guard/tty for each id — guards are written by editing, never inferred.
export const mergeSteps = (oldSteps, gathered) => {
  const prev = new Map((oldSteps || []).map(s => [s.id, s]))
  return gathered.map(g => {
    const o = prev.get(g.id) || {}
    return { id: g.id, body: g.body, ...(o.guard ? { guard: o.guard } : {}), ...(o.tty ? { tty: true } : {}) }
  })
}

// The probe sent to the shell evaluator: the preamble (function defs) plus the
// guard expression, so the named function is in scope.
export const guardProbe = (preamble, expr) =>
  `${(preamble || '').replace(/\n+$/, '')}\n${expr}`

// A workflow records progress by journaling a *native* wiki edit of the item it
// touched — the workflow item (on generate) or a step's source item (on run, the
// item now carrying its result). Using the native edit action is what lets the
// wiki's history slider rewind through the workflow. The edit only reaches disk
// when the user is the logged-in page owner; otherwise the wiki keeps it in
// localStorage. (Hence TermFlow gates running on ownership.)
export const editAction = item => ({ type: 'edit', id: item.id, item })
