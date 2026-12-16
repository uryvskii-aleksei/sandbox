import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { checkRoleAdapters } from './lib/agent-roles.mjs';

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sandbox-roles-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const write = (file, content) => {
    const absolute = path.join(root, file);
    fs.mkdirSync(path.dirname(absolute), { recursive: true });
    fs.writeFileSync(absolute, content);
  };
  const add = (role) => {
    write(
      `.agents/roles/${role}.md`,
      `---\nname: ${role}\ndescription: Test role.\n---\nRead the assignment.\n`,
    );
    write(
      `.codex/agents/${role}.toml`,
      `name = "${role}"\ndescription = "Test role."\ndeveloper_instructions = "Read and follow .agents/roles/${role}.md as the complete role contract."\n`,
    );
    for (const runtime of ['.claude', '.cursor']) {
      write(
        `${runtime}/agents/${role}.md`,
        `---\nname: ${role}\nmodel: inherit\ndescription: Test role.\n---\nRead and follow @.agents/roles/${role}.md as the complete role contract.\n`,
      );
    }
  };
  return { root, write, add };
}

test('discovers additional roles without a hardcoded roster', (t) => {
  const f = fixture(t);
  f.add('qa');
  f.add('designer');
  assert.deepEqual(checkRoleAdapters(f.root), { roles: ['designer', 'qa'], errors: [] });
});

test('rejects missing adapters and links to another canonical role', (t) => {
  const f = fixture(t);
  f.add('qa');
  fs.unlinkSync(path.join(f.root, '.cursor/agents/qa.md'));
  f.write(
    '.codex/agents/qa.toml',
    'name = "qa"\ndescription = "Test role."\ndeveloper_instructions = "Read and follow .agents/roles/coder.md as the complete role contract."\n',
  );
  const { errors } = checkRoleAdapters(f.root);
  assert.ok(errors.some((message) => message.includes('.cursor/agents/qa.md')));
  assert.ok(errors.some((message) => message.includes('.codex/agents/qa.toml')));
});

test('rejects stale adapters and mismatched role identities', (t) => {
  const f = fixture(t);
  f.add('qa');
  f.write(
    '.claude/agents/qa.md',
    '---\nname: coder\nmodel: inherit\ndescription: Test role.\n---\nRead and follow @.agents/roles/qa.md as the complete role contract.\n',
  );
  f.write('.cursor/agents/removed.md', '---\nname: removed\n---\n');
  const { errors } = checkRoleAdapters(f.root);
  assert.ok(errors.some((message) => message.includes('.claude/agents/qa.md')));
  assert.ok(errors.some((message) => message.includes('.cursor/agents/removed.md')));
});

test('rejects an adapter symlink escaping the owned workspace', (t) => {
  const f = fixture(t);
  f.add('qa');
  f.write(
    'outside.md',
    '---\nname: qa\nmodel: inherit\ndescription: Test role.\n---\nRead and follow @.agents/roles/qa.md as the complete role contract.\n',
  );
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'sandbox-outside-role-'));
  t.after(() => fs.rmSync(outside, { recursive: true, force: true }));
  fs.copyFileSync(path.join(f.root, 'outside.md'), path.join(outside, 'qa.md'));
  const adapter = path.join(f.root, '.cursor/agents/qa.md');
  fs.unlinkSync(adapter);
  fs.symlinkSync(path.join(outside, 'qa.md'), adapter);
  assert.ok(
    checkRoleAdapters(f.root).errors.some((message) => message.includes('.cursor/agents/qa.md')),
  );
});

test('reports role policy drift and instructions added to a runtime pointer', (t) => {
  const f = fixture(t);
  for (const [role, runtime, before, after] of [
    ['qa', 'claude', 'model: inherit', 'model: fixed'],
    ['planner', 'cursor', 'name: planner', 'name: planner\nreadonly: true'],
    ['researcher', 'codex', 'Test role.', 'Different role.'],
    ['coder', 'cursor', 'role contract.', 'role contract.\nDo more.'],
  ]) {
    f.add(role);
    const file = '.' + runtime + '/agents/' + role + (runtime === 'codex' ? '.toml' : '.md');
    const source = fs.readFileSync(path.join(f.root, file), 'utf8');
    f.write(file, source.replace(before, after));
    assert.ok(
      checkRoleAdapters(f.root).errors.some((message) => message.includes(file)),
      file,
    );
  }
});

test('a read-only assignment cannot silently regain shell access in Claude', (t) => {
  const f = fixture(t);
  f.add('planner');
  const role = '.agents/roles/planner.md';
  const cursor = '.cursor/agents/planner.md';
  const claude = '.claude/agents/planner.md';
  const read = (file) => fs.readFileSync(path.join(f.root, file), 'utf8');
  for (const file of [role, cursor])
    f.write(file, read(file).replace('name: planner', 'name: planner\nreadonly: true'));
  f.write(claude, read(claude).replace('name: planner', 'name: planner\ntools: Read, Glob, Grep'));
  assert.deepEqual(checkRoleAdapters(f.root).errors, []);
  f.write(claude, read(claude).replace('Grep', 'Grep, Bash'));
  assert.ok(checkRoleAdapters(f.root).errors.some((error) => error.includes(claude)));
});
