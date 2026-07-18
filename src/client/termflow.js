// wiki-plugin-termflow
//
// A generic workflow-gating coordinator. The item type `termflow` holds one
// runnable bash script (see helpers.js) that gathers a page's steps; TermFlow
// evaluates each step's guard and locks the steps whose prerequisite isn't met,
// then runs the workflow as a guarded step-through.
//
// It owns no item rendering of its own beyond its panel: gating and running are
// delegated to other plugins through a small shared contract on `window.workflow`:
//
//   window.workflow.evaluators[kind]  (expr, ctx) => Promise<bool>   guard tests
//   window.workflow.runners[type]     (ctx) => Promise<{ok,exit,output}>  run a step
//   window.workflow.scriptOf[type]    (item) => string               a step's body
//   window.workflow.setLock(pageKey, id, {locked, guard})            lock dispatch
//   window.workflow.getLock(pageKey, id)
//
// TermFlow ships the `shell` (terminal service /terminal/check) and `done`
// (prior steps completed) evaluators. wiki-plugin-terminal registers the
// `terminal` runner + scriptOf and renders the locked state it is told about.

import { expand, isLocalContext, serviceBase, workflowTitle, guardKind,
  parseScript, generateScript, mergeSteps, guardProbe, defaultPreamble, editAction } from './helpers.js'

// ── shared namespace + built-in evaluators ───────────────────────────────────

const findItem = (pageKey, id) => {
  for (const p of document.querySelectorAll('.page')) {
    if ($(p).data('key') === pageKey) {
      const el = p.querySelector(`.item[data-id="${id}"]`)
      if (el) return el
    }
  }
  return document.querySelector(`.item[data-id="${id}"]`)
}

const runOnce = async (base, text) => {
  const res = await fetch(`${base}/terminal/run`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text }),
  })
  return (await res.json()).exit
}

const ns = () => {
  const w = (window.workflow = window.workflow || {})
  w.evaluators ||= {}
  w.runners ||= {}
  w.scriptOf ||= {}
  w.locks ||= new Map() // pageKey -> Map(itemId -> {locked, guard})
  if (!w.setLock) {
    w.setLock = (pageKey, id, state) => {
      let m = w.locks.get(pageKey)
      if (!m) w.locks.set(pageKey, (m = new Map()))
      m.set(id, state)
      const el = findItem(pageKey, id)
      if (el) $(el).trigger('workflow-lock', [state])
    }
    w.getLock = (pageKey, id) => w.locks.get(pageKey)?.get(id)
  }
  // shell — a guard expression (a function from the preamble, or any test) run
  // by the terminal service; exit 0 = unlocked. Falls back to /run.
  w.evaluators.shell ||= async (expr, ctx) => {
    const test = guardProbe(ctx.preamble, expr)
    try {
      const res = await fetch(`${ctx.base}/terminal/check`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ guards: [{ id: 'g', test }] }),
      })
      if (res.ok) {
        const d = await res.json()
        if (d.results && 'g' in d.results) return d.results.g === true
      }
    } catch { /* fall through */ }
    try { return (await runOnce(ctx.base, test)) === 0 } catch { return false }
  }
  // done — workflow-internal: `done <id> [<id>…]` or `done all`.
  w.evaluators.done ||= async (expr, ctx) => {
    const ids = expr.trim() === 'all' ? ctx.priorIds : expr.split(/\s+/).filter(Boolean)
    return ids.every(id => ctx.done.has(id))
  }
  return w
}

const wf = ns()

// ── styles + panel ───────────────────────────────────────────────────────────

const STYLE = `
  .termflow-item { border:1px solid #ddd; border-radius:4px; padding:6px 8px;
    background:#fafafa }
  .termflow-item .tf-head { font-weight:bold; margin-bottom:4px }
  .termflow-item .tf-steps { margin:0 0 6px; padding-left:20px;
    font-family:monospace; font-size:12px }
  .termflow-item .tf-steps li { margin:1px 0; white-space:nowrap; overflow:hidden;
    text-overflow:ellipsis }
  .termflow-item .tf-steps li.locked { color:#bbb }
  .termflow-item .tf-steps li.running { color:#1565c0 }
  .termflow-item .tf-steps li.done { color:#0a7a32 }
  .termflow-item .tf-steps li.failed { color:#cd3131 }
  .termflow-item .tf-steps li .st { margin-right:4px }
  .termflow-item .tf-steps li .g { color:#aaa }
  .termflow-item .tf-tools button { margin-right:4px; font-size:11px }
  .termflow-item .tf-status { font-size:11px; color:#888; margin-top:4px;
    white-space:pre-wrap }
  .termflow-item .tf-login { font-size:11px; margin:4px 0; padding:3px 6px;
    border-radius:3px; display:none }
  .termflow-item.tf-readonly .tf-login { display:block; background:#fff8e6;
    border-left:3px solid #ffb000; color:#7a5b00 }
  .termflow-item.tf-readonly .tf-run { opacity:.5; cursor:not-allowed }
`

const ensureAssets = () => {
  if (document.getElementById('termflow-plugin-style')) return
  const style = document.createElement('style')
  style.id = 'termflow-plugin-style'
  style.textContent = STYLE
  document.head.appendChild(style)
}

const emit = ($item, item) => {
  ensureAssets()
  $item.append(`
    <div class="termflow-item">
      <div class="tf-head">⚙ <span class="tf-title">workflow</span></div>
      <ol class="tf-steps"></ol>
      <div class="tf-login"></div>
      <div class="tf-tools">
        <button class="tf-run" title="run the workflow step by step, honouring guards">run workflow</button>
        <button class="tf-gen" title="rebuild the script from the page's runnable items">generate ↻</button>
        <button class="tf-copy" title="copy the workflow script">copy</button>
      </div>
      <div class="tf-status"></div>
    </div>
  `)
}

// ── helpers used by bind ─────────────────────────────────────────────────────

const healthy = async base => {
  try {
    const res = await fetch(`${base}/terminal/health`, { signal: AbortSignal.timeout(1500) })
    return res.ok
  } catch {
    return false
  }
}

const pageTitle = $page =>
  ($page.data('data') || {}).title || $page.find('h1').first().text().trim() || 'workflow'

const evaluateGuard = async (guard, ctx) => {
  if (!guard) return true
  const { kind, expr } = guardKind(guard)
  const ev = wf.evaluators[kind]
  if (!ev) return false // unknown kind → stay locked
  try { return await ev(expr, ctx) } catch { return false }
}

const setStepState = ($steps, id, state) =>
  $steps.find(`li[data-step="${id}"]`).removeClass('locked ready running done failed').addClass(state)

const renderSteps = ($steps, verdicts, done) => {
  $steps.empty()
  for (const { s, pass } of verdicts) {
    const first = (s.body || '').split('\n')[0]
    const isDone = done.has(s.id)
    const state = isDone ? 'done' : pass ? 'ready' : 'locked'
    const icon = isDone ? '✓' : !pass ? '🔒' : s.tty ? '⌨' : '▶'
    $steps.append(`<li class="${state}" data-step="${s.id}"><span class="st">${icon}</span>` +
      `${expand(first)}${s.guard ? ` <span class="g">(needs ${expand(s.guard)})</span>` : ''}</li>`)
  }
}

// ── bind ─────────────────────────────────────────────────────────────────────

const bindWorkflow = ($item, item, base) => {
  const $page = $item.parents('.page')
  const $box = $item.find('.termflow-item')
  const pageKey = $page.data('key') || 'page'
  const $steps = $item.find('.tf-steps')
  const $status = $item.find('.tf-status')
  const done = new Set()

  // Running records each step in the page journal (a native wiki edit), which
  // only reaches disk for the logged-in page owner — the wiki's own signal is
  // pageHandler.useLocalStorage() (false ⇒ owner). So gate running on ownership
  // and say so, rather than silently dropping the history into localStorage.
  const canPersist = () => {
    try { return !!wiki.pageHandler && wiki.pageHandler.useLocalStorage() === false }
    catch { return false }
  }
  const refreshLogin = () => {
    const ok = canPersist()
    $box.toggleClass('tf-readonly', !ok)
    $item.find('.tf-run').prop('disabled', !ok)
    $item.find('.tf-login').text(ok ? ''
      : '🔒 log in as the site owner to run — each step is recorded in the page history')
  }

  // Evaluate every guard in order, publish lock verdicts, redraw the list.
  const evaluate = async () => {
    const { preamble, steps } = parseScript(item.text)
    $item.find('.tf-title').text(workflowTitle(item.text) || pageTitle($page))
    const priorIds = []
    const verdicts = []
    for (const s of steps) {
      const pass = await evaluateGuard(s.guard, { base, preamble, done, priorIds: [...priorIds] })
      verdicts.push({ s, pass })
      priorIds.push(s.id)
    }
    for (const { s, pass } of verdicts) wf.setLock(pageKey, s.id, { locked: !pass, guard: s.guard })
    renderSteps($steps, verdicts, done)
    refreshLogin()
    return steps
  }

  // Rebuild the script from the page's runnable items, preserving the preamble
  // (guard functions) and authored guards/flags by id, and persist it back here.
  const generate = () => {
    const gathered = []
    $page.find('.item').each((_i, el) => {
      const it = $(el).data('item')
      if (!it || it.id === item.id || !wf.runners[it.type]) return
      const body = wf.scriptOf[it.type] ? wf.scriptOf[it.type](it) : (it.text || '')
      gathered.push({ id: it.id, body })
    })
    const { preamble, steps } = parseScript(item.text)
    const merged = mergeSteps(steps, gathered)
    const text = generateScript(preamble || defaultPreamble(workflowTitle(item.text) || pageTitle($page)), merged)
    const newItem = { ...item, text }
    $item.data('item', newItem)
    $item.empty().off()
    emit($item, newItem)
    bind($item, newItem)
    wiki.pageHandler.put($page, { type: 'edit', id: item.id, item: newItem })
  }

  // Guarded step-through: re-check each guard, run unlocked non-tty steps via the
  // target type's runner (output rendered by that plugin), stop on a failed guard,
  // a non-zero exit, or an interactive step. Re-evaluate after each so later
  // steps unlock as earlier ones take effect.
  const runWorkflow = async () => {
    if (!canPersist()) {
      refreshLogin()
      $status.text('not logged in — log in as the site owner to run (each step is recorded in the page history)')
      return
    }
    const steps = await evaluate()
    const { preamble } = parseScript(item.text)
    const priorIds = []
    for (const s of steps) {
      const pass = await evaluateGuard(s.guard, { base, preamble, done, priorIds: [...priorIds] })
      priorIds.push(s.id)
      if (!pass) { $status.text(`stopped at step ${s.id}: guard \`${s.guard}\` not met`); return }
      if (s.tty) {
        $status.text(`step ${s.id} is interactive — run it in its own terminal, ` +
          `then press “run workflow” again to continue`)
        return
      }
      const el = $page.find(`.item[data-id="${s.id}"]`).get(0)
      const target = el && $(el).data('item')
      const runner = target && wf.runners[target.type]
      if (!runner) { $status.text(`step ${s.id}: no runner for type ${target?.type || '?'}`); return }
      setStepState($steps, s.id, 'running')
      let res
      try { res = await runner({ item: target, $item: $(el), body: s.body }) }
      catch (err) { res = { ok: false, exit: -1, output: String(err) } }
      // Record the step in the page history: journal a native edit of the source
      // item, now carrying its result, so the wiki can rewind through the run.
      if (res.item) {
        $(el).data('item', res.item)
        try { wiki.pageHandler.put($page, editAction(res.item)) } catch { /* ignore */ }
      }
      done.add(s.id)
      setStepState($steps, s.id, res.ok ? 'done' : 'failed')
      if (!res.ok) { $status.text(`step ${s.id} exited ${res.exit}; stopping`); return }
      await evaluate()
    }
    $status.text('workflow complete')
  }

  $item.find('.tf-run').on('click', runWorkflow)
  $item.find('.tf-gen').on('click', generate)
  $item.find('.tf-copy').on('click', () => navigator.clipboard.writeText(item.text))

  // A step run by hand (a completed command in a live terminal) may change system
  // state, so re-evaluate guards when one reports a result. Debounced.
  let pending
  $page.off(`terminal-result.tf-${item.id}`).on(`terminal-result.tf-${item.id}`, () => {
    clearTimeout(pending)
    pending = setTimeout(evaluate, 300)
  })

  evaluate()
}

const bind = async ($item, item) => {
  $item.find('.tf-head, .tf-steps').on('dblclick', () => wiki.textEditor($item, item))
  // Gate on the ORIGIN of the page this workflow lives on, not the browser's
  // address bar — a federated page carries its home site on the enclosing .page
  // ($page data-site). The workflow coordinator only runs on the viewer's own
  // (local) pages; a remote page is display-only. The local mirror farm counts
  // as local even though it serves public domain names (window.isLocalMirror).
  const originSite = $item.parents('.page').data('site') || window.location.hostname
  if (!isLocalContext(originSite, window.isLocalMirror)) return

  const $box = $item.find('.termflow-item')
  if ($box.data('tf-bound')) return
  $box.data('tf-bound', true)

  const base = serviceBase(item, window.location.protocol)
  if (!(await healthy(base))) {
    $item.find('.tf-status').text('terminal service unreachable — gating disabled')
    return
  }
  bindWorkflow($item, item, base)
}

if (typeof window !== 'undefined') window.plugins.termflow = { emit, bind }
