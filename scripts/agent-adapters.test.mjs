import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { test } from 'node:test';
import { checkHooks, checkLinks, checkSkillAdapters } from './lib/agent-adapters.mjs';

function fixture(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sandbox-adapters-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const write = (file, data) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), data);
  };
  function copy(file) {
    const text = fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8');
    write(file, text);
    return text;
  }
  return { root, write, copy };
}

test('validates headings relative to the source and ignores code examples and remote URLs', (t) => {
  const { root, write } = fixture(t);
  const source = '.agents/roles/sample.md';
  write('.agents/docs.md', '## 1. Пример\n## 1. Пример\n~~~\n## Code\n~~~\n');
  const text =
    '[ok](../docs.md#1-пример-1)\n[here](#local)\n## Local\n[web](https://example.invalid)\n`[skip](bad)`\n';
  write(source, text);
  assert.deepEqual(checkLinks(root, source, text), []);
  const errors = checkLinks(
    root,
    source,
    text + '[bad](../docs.md#code)\n[ref]: missing.md\n[bad](%ZZ)\n[escape](../../../)',
  );
  assert.equal(errors.length, 4);
});

test('validates skill identity, metadata and a single pointer in both directions', (t) => {
  const { root, write, copy } = fixture(t);
  copy('CLAUDE.md');
  const file = '.agents/skills/dev-cycle/SKILL.md';
  const pointer = '.claude/skills/dev-cycle/SKILL.md';
  const canonical = copy(file);
  const adapter = copy(pointer);
  assert.deepEqual(checkSkillAdapters(root), { names: ['dev-cycle'], errors: [] });
  for (const invalid of [
    adapter.replace('description:', 'description: Old '),
    adapter + '\nExtra rules',
    adapter.replace('name:', 'name: other\nname:'),
  ]) {
    write(pointer, invalid);
    assert.ok(checkSkillAdapters(root).errors.length > 0);
  }
  write(pointer, adapter);
  write(file, canonical.replace('name: dev-cycle', 'name: wrong'));
  write('.claude/skills/obsolete/SKILL.md', adapter);
  assert.equal(checkSkillAdapters(root).errors.length, 2);
});

test('checks actual hook events, commands, runtime and script presence without executing hooks', (t) => {
  const { root, write, copy } = fixture(t);
  const files = ['.claude/settings.json', '.cursor/hooks.json', '.codex/hooks.json'];
  const [claude, cursor, codex] = files.map(copy);
  for (const file of ['format-touched', 'verify-changes'])
    write('.agents/hooks/scripts/' + file + '.cjs', 'throw Error()');
  assert.deepEqual(checkHooks(root), []);
  write(files[0], claude.replace('process.env.CLAUDE_PROJECT_DIR', 'undefined'));
  write(files[1], cursor.replace('subagentStop', 'unused'));
  write(files[2], codex.replace('--runtime codex', '--runtime cursor'));
  assert.equal(checkHooks(root).length, 3);
  write(files[0], '{');
  fs.unlinkSync(path.join(root, '.agents/hooks/scripts/verify-changes.cjs'));
  assert.ok(checkHooks(root).length >= 5);
});
