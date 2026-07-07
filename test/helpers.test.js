import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  expand, isLocalHost, isLocalContext, serviceBase, workflowTitle, guardKind,
  parseScript, generateScript, mergeSteps, guardProbe, defaultPreamble, editAction,
} from '../src/client/helpers.js'

test('expand escapes html', () => {
  assert.equal(expand('a < b & c > d'), 'a &lt; b &amp; c &gt; d')
})

test('isLocalHost recognises local origins, rejects servers', () => {
  for (const h of ['localhost', '127.0.0.1', '::1', 'wiki.localhost'])
    assert.equal(isLocalHost(h), true, h)
  // .fish is an ordinary public TLD — not local (superseded old spec)
  for (const h of ['plugin.fedwiki.club', 'example.com', 'private.fish'])
    assert.equal(isLocalHost(h), false, h)
})

test('isLocalContext: local hostname OR mirror flag opens live behaviour', () => {
  assert.equal(isLocalContext('wiki.localhost', undefined), true)
  assert.equal(isLocalContext('media.anarchive.earth', true), true)   // served by mirror
  assert.equal(isLocalContext('media.anarchive.earth', undefined), false) // real live site
})

test('serviceBase follows page protocol, honours explicit service', () => {
  assert.equal(serviceBase({}, 'http:'), 'http://terminal.localhost')
  assert.equal(serviceBase({}, 'https:'), 'https://terminal.localhost')
  assert.equal(serviceBase({}), 'http://terminal.localhost')
  assert.equal(serviceBase({ service: 'http://h:9000/' }, 'https:'), 'http://h:9000')
})

test('workflowTitle reads the title comment', () => {
  assert.equal(workflowTitle('#!/usr/bin/env bash\n# wiki-workflow: Codex\n'), 'Codex')
  assert.equal(workflowTitle('no title here'), undefined)
})

test('guardKind defaults to shell, recognises non-shell kinds', () => {
  assert.deepEqual(guardKind('have_codex'), { kind: 'shell', expr: 'have_codex' })
  assert.deepEqual(guardKind('command -v codex'), { kind: 'shell', expr: 'command -v codex' })
  assert.deepEqual(guardKind('done aaa111'), { kind: 'done', expr: 'aaa111' })
  assert.deepEqual(guardKind('done all'), { kind: 'done', expr: 'all' })
})

test('parseScript splits preamble from steps and unwraps guarded bodies', () => {
  const text = [
    '#!/usr/bin/env bash',
    '# wiki-workflow: Codex',
    '',
    '# ── guards ──',
    'have_codex() { command -v codex >/dev/null 2>&1; }',
    '',
    '# ── step 7d0192aec99575ae ──',
    'brew install codex',
    '',
    '# ── step 9bc9a58ff8edd19f needs: have_codex ──',
    'if have_codex; then',
    'codex --version && which codex',
    'fi',
    '',
    '# ── step 92b292b3456039af tty needs: have_codex ──',
    'codex login',
  ].join('\n')
  const { preamble, steps } = parseScript(text)
  assert.match(preamble, /have_codex\(\) \{/)
  assert.equal(steps.length, 3)
  assert.deepEqual(steps[0], { id: '7d0192aec99575ae', body: 'brew install codex' })
  assert.deepEqual(steps[1], { id: '9bc9a58ff8edd19f', guard: 'have_codex', body: 'codex --version && which codex' })
  assert.deepEqual(steps[2], { id: '92b292b3456039af', guard: 'have_codex', tty: true, body: 'codex login' })
})

test('parseScript unwrap keeps a nested if/fi inside a guarded body', () => {
  const text = [
    '# wiki-workflow: T',
    '# ── step a needs: g ──',
    'if g; then',
    'if [ -e x ]; then echo hi; fi',
    'echo done',
    'fi',
  ].join('\n')
  const { steps } = parseScript(text)
  assert.equal(steps[0].body, 'if [ -e x ]; then echo hi; fi\necho done')
})

test('generate → parse round-trips (guarded, unguarded, tty)', () => {
  const preamble = '#!/usr/bin/env bash\n# wiki-workflow: Codex\n\n# ── guards ──\nhave_codex() { command -v codex; }'
  const steps = [
    { id: 'aaa111', body: 'brew install codex' },
    { id: 'bbb222', guard: 'have_codex', body: 'codex --version' },
    { id: 'ccc333', guard: 'have_codex', tty: true, body: 'codex login' },
  ]
  const script = generateScript(preamble, steps)
  assert.match(script, /\nif have_codex; then\ncodex --version\nfi\n/)
  const back = parseScript(script)
  assert.match(back.preamble, /have_codex/)
  assert.deepEqual(back.steps, steps)
})

test('generate does not wrap non-shell (done) guards', () => {
  const script = generateScript('# wiki-workflow: T', [{ id: 'a', guard: 'done b', body: 'echo hi' }])
  assert.match(script, /# ── step a needs: done b ──\necho hi\n/)
  assert.ok(!/if done b; then/.test(script))
})

test('mergeSteps keeps fresh bodies, preserves authored guard/tty by id', () => {
  const old = [
    { id: 'a', guard: 'have_codex', body: 'codex --version' },
    { id: 'b', tty: true, body: 'codex login' },
  ]
  const gathered = [
    { id: 'a', body: 'codex --version && which codex' },
    { id: 'b', body: 'codex login' },
    { id: 'c', body: 'echo new' },
  ]
  assert.deepEqual(mergeSteps(old, gathered), [
    { id: 'a', body: 'codex --version && which codex', guard: 'have_codex' },
    { id: 'b', body: 'codex login', tty: true },
    { id: 'c', body: 'echo new' },
  ])
})

test('guardProbe prepends the preamble so the named function is in scope', () => {
  const preamble = '# ── guards ──\nhave_codex() { command -v codex; }'
  assert.equal(guardProbe(preamble, 'have_codex'),
    '# ── guards ──\nhave_codex() { command -v codex; }\nhave_codex')
})

test('defaultPreamble carries a guards block and the title', () => {
  const p = defaultPreamble('My Flow')
  assert.match(p, /# wiki-workflow: My Flow/)
  assert.match(p, /# ── guards ──/)
})

test('parseScript with no steps returns whole text as preamble', () => {
  assert.deepEqual(parseScript('#!/usr/bin/env bash\necho hi'),
    { preamble: '#!/usr/bin/env bash\necho hi', steps: [] })
})

test('editAction builds a native wiki edit so step history can rewind', () => {
  const item = { type: 'terminal', id: 'abc', text: 'echo hi', result: { exit: 0, stdout: 'hi\n' } }
  assert.deepEqual(editAction(item), { type: 'edit', id: 'abc', item })
})
