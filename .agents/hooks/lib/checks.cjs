'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

// Только локальные наборы из Sandbox. Интеграции с сервисами и поставка запускаются отдельно.
const suites = {
  harness: ['scripts/*.test.mjs', '.agents/hooks/scripts/*.test.cjs'],
  dune: ['apps/dune/tests/*.test.mjs'],
  'relay-17': ['apps/relay-17/tests/*.test.mjs'],
  purpur: ['apps/purpur/tests/*.cjs'],
  stonehaus: ['apps/stonehaus/tests/*.cjs'],
  wave: ['apps/wave/tests/selection.test.mjs'],
  memo: ['apps/memo/tests/dev.test.mjs', 'apps/memo/tests/ui-model.test.mjs'],
};

function plan(root, files, { hook }) {
  const checks = [];
  const groups = new Set();
  const changed = new Set(files);
  const types = [];
  let harness = false;
  const manual = (file, reason) => checks.push({ file, status: 'inconclusive', reason });
  for (const file of files) {
    const agent = /^(?:\.(?:agents|cursor|codex|claude)\/|AGENTS\.md$|CLAUDE\.md$|scripts\/)/.test(
      file,
    );
    if (agent || file.endsWith('.md')) harness = true;
    if (!fs.existsSync(path.join(root, file))) {
      manual(file, 'Проверьте потребителей удалённого файла.');
      continue;
    }
    if (
      /(^|\/)(?:package(?:-lock)?\.json|tsconfig.*\.json|\.prettier.*|vite\.config\..+)$|^\.github\/workflows\//.test(
        file,
      )
    ) {
      manual(file, 'Изменена конфигурация. Выберите проверки потребителей.');
      continue;
    }
    if (file.endsWith('.md')) continue;
    const owner = agent ? 'harness' : file.match(/^apps\/([^/]+)\//)?.[1];
    if (/\.[cm]?js$/.test(file)) {
      checks.push({ command: ['node', '--check', './' + file] });
    } else if (/\.tsx?$/.test(file) && owner === 'memo' && file.startsWith('apps/memo/frontend/')) {
      types.push(file);
    } else if (file.endsWith('.php')) {
      checks.push({ command: ['php', '-n', '-l', './' + file] });
      manual(file, 'Запустите интеграционные проверки PHP владельца.');
      continue;
    } else if (file.endsWith('.py')) {
      checks.push({
        command: [
          'python3',
          '-B',
          '-c',
          'import ast,sys; ast.parse(open(sys.argv[1], "rb").read())',
          file,
        ],
      });
    } else if (!agent && !/\.(?:html|css)$/.test(file)) {
      manual(file, 'Нет автоматической проверки для этого пути.');
      continue;
    }
    if (hook) continue;
    if (owner === 'mafia' || owner === 'sift' || Object.hasOwn(suites, owner)) {
      groups.add(owner);
    } else {
      manual(file, 'Проверьте приложение и его потребителей отдельно.');
    }
  }
  if (harness) checks.push({ command: ['node', 'scripts/check-harness.mjs'] });
  if (types.length) {
    const cli = ['apps/memo/frontend/', 'apps/memo/', '']
      .map((dir) => dir + 'node_modules/typescript/bin/tsc')
      .find((file) => fs.existsSync(path.join(root, file)));
    checks.push(
      cli
        ? { command: ['node', cli, '-p', 'apps/memo/frontend', '--noEmit', '--listFiles'], types }
        : { status: 'blocked', reason: 'Не установлен TypeScript для Memo.' },
    );
  }
  for (const owner of groups) {
    if (owner === 'mafia' || owner === 'sift') {
      const directory = 'apps/' + owner + '/tests';
      const command = ['python3', '-B', '-m', 'unittest', 'discover', '-s', directory];
      checks.push({ command, tests: 'python' });
      for (const file of files.filter(
        (file) => file.startsWith(directory + '/') && file.endsWith('.py'),
      )) {
        const name = path.basename(file);
        if (!/^test[\w-]*\.py$/.test(name) || path.dirname(file) !== directory) {
          manual(file, 'Подтвердите запуск изменённого теста Python.');
        } else {
          checks.push({ command: [...command, '-p', name], tests: 'python' });
        }
      }
      continue;
    }
    const tests = fs.globSync(suites[owner], { cwd: root }).sort();
    for (const file of files.filter((file) =>
      owner === 'harness'
        ? /^(?:scripts|\.agents\/hooks)\/.*\.test\.[cm]?js$/.test(file)
        : file.startsWith('apps/' + owner + '/tests/') && /\.[cm]?js$/.test(file),
    )) {
      if (!tests.includes(file)) manual(file, 'Изменённый файл вне локального набора тестов.');
    }
    if (!tests.length) {
      manual(owner, 'Тесты не найдены.');
      continue;
    }
    // Изменённый тест не должен получить зелёный результат за счёт соседнего файла.
    const batches = tests.filter((file) => changed.has(file)).map((file) => [file]);
    batches.push(tests.filter((file) => !changed.has(file)));
    for (const batch of batches.filter((batch) => batch.length)) {
      const flags = owner === 'relay-17' ? ['--experimental-sqlite'] : [];
      // В режиме --test Node засчитывает пустой файл как успешный подтест.
      if (batch.length > 1) flags.push('--test');
      checks.push({ command: ['node', ...flags, '--test-reporter=tap', ...batch], tests: 'node' });
    }
  }
  return checks;
}

function runCheck(root, { command, tests, types }, timeout) {
  if (timeout <= 0) return { status: 'blocked', reason: 'Истекло время проверки.' };
  const [program, ...args] = command;
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const result = spawnSync(program === 'node' ? process.execPath : program, args, {
    cwd: root,
    env,
    encoding: 'utf8',
    shell: false,
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: Math.min(timeout, 180000),
    killSignal: 'SIGKILL',
    maxBuffer: 8 * 1024 * 1024,
  });
  if (result.error || result.signal)
    return { status: 'blocked', reason: result.error?.code ?? result.signal };
  if (result.status !== 0) return { status: 'failed', exitCode: result.status };
  if (tests) {
    const count =
      tests === 'node'
        ? Number(result.stdout.match(/^# pass (\d+)\s*$/m)?.[1])
        : Number(result.stderr.match(/^Ran (\d+) tests? in /m)?.[1]) -
          Number(result.stderr.match(/skipped=(\d+)/)?.[1] ?? 0);
    if (!(count > 0))
      return { status: 'inconclusive', reason: 'Нет подтверждённых выполненных тестов.' };
    return { status: 'passed', count };
  }
  if (types) {
    const checked = new Set(result.stdout.split(/\r?\n/).map((file) => path.resolve(root, file)));
    if (types.some((file) => !checked.has(path.resolve(root, file))))
      return { status: 'inconclusive', reason: 'Изменённый файл не входит в проект TypeScript.' };
  }
  return { status: 'passed' };
}

module.exports = { plan, runCheck };
