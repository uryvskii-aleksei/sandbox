'use strict';

const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { snapshot } = require('../lib/changed-files.cjs');
const { runCheck, plan } = require('../lib/checks.cjs');
const { verify } = require('./verify-changes.cjs');

const repository = path.resolve(__dirname, '../../..');
const deadline = () => Date.now() + 30000;

function fixture(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sandbox verification-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const write = (name, data) => {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), data);
  };
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')),
  );
  const git = (...args) =>
    execFileSync(
      'git',
      [
        '-c',
        'user.name=Fixture',
        '-c',
        'user.email=test@example.invalid',
        '-c',
        'commit.gpgsign=false',
        '-c',
        'core.hooksPath=/dev/null',
        ...args,
      ],
      { cwd: root, encoding: 'utf8', env },
    ).trim();
  const commit = () => {
    git('add', '--all');
    git('commit', '--quiet', '-m', 'Сохранена фикстура');
  };
  git('init', '--quiet', '-b', 'main');
  write('seed.js', 'const x=0;');
  write('gone.js', '');
  commit();
  return { root, write, git, commit, env };
}

test('delivery includes the branch from the merge base, staged, unstaged, removed and new paths', (t) => {
  const { root, write, git, commit } = fixture(t);
  const base = git('rev-parse', 'HEAD');
  git('switch', '-qc', 'task');
  write('branch.js', '');
  commit();
  git('switch', '-q', 'main');
  write('main only.js', '');
  commit();
  git('switch', '-q', 'task');
  write('seed.js', 'const x=1;');
  git('add', 'seed.js');
  write('seed.js', 'const x=0;');
  write('a b\nc.js', '');
  fs.unlinkSync(path.join(root, 'gone.js'));
  const related = snapshot(root, { scope: 'related' }, deadline());
  assert.deepEqual(related.files, ['a b\nc.js', 'gone.js', 'seed.js']);
  const delivery = snapshot(root, { scope: 'delivery', base: 'main' }, deadline());
  assert.equal(delivery.mergeBase, base);
  assert.deepEqual(delivery.files, ['a b\nc.js', 'branch.js', 'gone.js', 'seed.js']);
  assert.equal(verify(root, { scope: 'related' }, deadline()).status, 'inconclusive');
  write('seed.js', 'const x=2;');
  assert.notEqual(
    snapshot(root, { scope: 'related' }, deadline()).fingerprint,
    related.fingerprint,
  );
});

test('ignores a clean tree and rejects secrets, links and invalid references', (t) => {
  const { root, write } = fixture(t);
  assert.equal(verify(root, { scope: 'related' }, deadline()).status, 'skipped');
  assert.throws(() => snapshot(root, { scope: 'delivery', base: '--help' }, deadline()));
  write('.env.local', 'synthetic');
  assert.throws(() => snapshot(root, { scope: 'related' }, deadline()), /приватный/);
  fs.unlinkSync(path.join(root, '.env.local'));
  fs.symlinkSync('seed.js', path.join(root, 'alias.js'));
  assert.throws(() => snapshot(root, { scope: 'related' }, deadline()), /ссылки/);
});

test('a skipped changed suite cannot borrow evidence, errors and changed inputs are distinct', (t) => {
  const { root, write } = fixture(t);
  const check = () => verify(root, { scope: 'related' }, deadline());
  const target = 'apps/dune/tests/changed.test.mjs';
  write('apps/dune/tests/other.test.mjs', "import test from 'node:test'; test('pass',()=>{});");
  write(target, "import test from 'node:test'; test.skip('skip',()=>{});");
  assert.equal(check().status, 'inconclusive');
  write(target, '');
  assert.equal(check().status, 'inconclusive');
  write(target, "throw new Error('synthetic');");
  assert.equal(check().status, 'failed');
  write(target, "import test from 'node:test'; test('ok',()=>{});");
  assert.equal(check().status, 'passed');
  write(
    target,
    "import test from 'node:test'; import fs from 'node:fs'; test('write',()=>fs.writeFileSync('seed.js','const x=4;'));",
  );
  assert.equal(check().status, 'stale');
});

test('blocked processes and empty or unrelated evidence cannot pass', (t) => {
  const { root, write } = fixture(t);
  const run = (check) => runCheck(root, check, 1000);
  assert.equal(run({ command: ['unknown-sandbox-executable'] }).status, 'blocked');
  assert.equal(
    runCheck(root, { command: ['node', '-e', 'setInterval(()=>{},1000)'] }, 50).status,
    'blocked',
  );
  assert.equal(run({ command: ['node', '-e', ''], tests: 'node' }).status, 'inconclusive');
  assert.equal(
    run({ command: ['node', '-e', "console.log('other.ts')"], types: ['a.ts'] }).status,
    'inconclusive',
  );
  const files = [
    'apps/memo/frontend/src/a.ts',
    'package-lock.json',
    'apps/mafia/game.py',
    'apps/memo/api.php',
  ];
  for (const file of files) write(file, '');
  const checks = plan(root, files, {});
  assert.ok(checks.some((check) => check.status === 'blocked'));
  assert.ok(
    checks.some((check) => check.file === 'package-lock.json' && check.status === 'inconclusive'),
  );
  assert.ok(
    checks.some((check) => check.tests === 'python' && check.command.includes('apps/mafia/tests')),
  );
  assert.ok(checks.some((check) => check.command?.[0] === 'php'));
  assert.ok(!plan(root, files, { hook: true }).some((check) => check.tests));
});

test('configured stop hooks report failures without blocking, repeating or leaking output', (t) => {
  const { root, write, env, commit } = fixture(t);
  const script = '.agents/hooks/scripts/verify-changes.cjs';
  for (const file of [
    script,
    '.agents/hooks/lib/changed-files.cjs',
    '.agents/hooks/lib/checks.cjs',
  ]) {
    write(file, fs.readFileSync(path.join(repository, file)));
  }
  commit();
  write('private-name.js', 'const sensitiveFixture = ;');
  for (const runtime of ['codex', 'claude', 'cursor']) {
    const config = runtime === 'claude' ? '.claude/settings.json' : '.' + runtime + '/hooks.json';
    const hooks = JSON.parse(fs.readFileSync(path.join(repository, config), 'utf8')).hooks;
    const cursor = runtime === 'cursor';
    for (const event of cursor ? ['stop', 'subagentStop'] : ['Stop', 'SubagentStop']) {
      const group = hooks[event][0];
      const invoke = (extra = {}) =>
        spawnSync('sh', ['-c', (cursor ? group : group.hooks[0]).command], {
          cwd: root,
          env: { ...env, CLAUDE_PROJECT_DIR: root },
          encoding: 'utf8',
          timeout: 10000,
          input: JSON.stringify({
            cwd: root,
            hook_event_name: event,
            status: 'completed',
            ...extra,
          }),
        });
      const result = invoke();
      assert.equal(result.status, 0, result.stderr);
      assert.match(result.stderr, /failed/);
      assert.doesNotMatch(result.stdout + result.stderr, /private-name|sensitiveFixture/);
      assert.equal(Boolean(JSON.parse(result.stdout).systemMessage), !cursor);
      for (const extra of [
        { stop_hook_active: true },
        { loop_count: 1 },
        { hook_event_name: 'other' },
        { cwd: path.dirname(root) },
        ...(cursor ? [{ status: 'aborted' }] : []),
      ]) {
        const skipped = invoke(extra);
        assert.equal(skipped.stderr, '');
        assert.deepEqual(JSON.parse(skipped.stdout), {});
      }
    }
  }
  const malformed = spawnSync(process.execPath, [script, '--hook', '--runtime', 'codex'], {
    cwd: root,
    env,
    encoding: 'utf8',
    input: '{invalid',
  });
  assert.equal(malformed.status, 0);
  assert.deepEqual(JSON.parse(malformed.stdout), {});
  assert.equal(malformed.stderr, '');
  for (const flags of [
    ['--scope', 'unknown'],
    ['--base', 'main'],
    ['--scope', 'delivery', '--base', 'missing'],
  ]) {
    const result = spawnSync(process.execPath, [script, ...flags], {
      cwd: root,
      env,
      encoding: 'utf8',
    });
    assert.equal(result.status, 2);
    assert.equal(JSON.parse(result.stdout).status, 'blocked');
  }
});

test('unittest discovery cannot hide a skipped Python file behind a different passing file', (t) => {
  const { root, write } = fixture(t);
  const passing =
    'import unittest\nclass Example(unittest.TestCase):\n def test_item(self): pass\n';
  write('apps/mafia/tests/test_other.py', passing);
  write(
    'apps/mafia/tests/test_empty.py',
    passing.replace('def test_item', '@unittest.skip("skip")\n def test_item'),
  );
  assert.equal(verify(root, { scope: 'related' }, deadline()).status, 'inconclusive');
  write('apps/mafia/tests/test_empty.py', passing);
  assert.equal(verify(root, { scope: 'related' }, deadline()).status, 'passed');
});
