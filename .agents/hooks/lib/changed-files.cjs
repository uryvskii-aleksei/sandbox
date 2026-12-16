'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');

function remaining(deadline) {
  const timeout = deadline - Date.now();
  if (timeout <= 0) throw new Error('Истекло время проверки.');
  return timeout;
}

// Не читаем локальные настройки и секреты даже ради контрольной суммы.
function digest(root, file, deadline) {
  if (
    /(^|\/)(?:\.env(?:\..*)?|\.aws|\.ssh|\.imports|\.mcp\.json|config\.local\.php|id_(?:rsa|ed25519).*|[^/]+\.(?:pem|key))(?:\/|$)|^(?:\.codex\/(?:config\.toml|auth\.json)|\.claude\/settings\.local\.json|\.cursor\/mcp\.json)$/i.test(
      file,
    )
  ) {
    throw new Error('В изменениях есть приватный путь. Проверьте состав вручную.');
  }
  const target = path.join(root, file);
  const stat = fs.lstatSync(target, { throwIfNoEntry: false });
  if (!stat) return null;
  if (!stat.isFile() || fs.realpathSync(target) !== target)
    throw new Error('Нужна ручная проверка ссылки или специального файла.');
  const hash = createHash('sha256');
  const buffer = Buffer.allocUnsafe(65536);
  const fd = fs.openSync(target, 'r');
  try {
    for (;;) {
      remaining(deadline);
      const count = fs.readSync(fd, buffer);
      if (!count) return hash.digest('hex');
      hash.update(buffer.subarray(0, count));
    }
  } finally {
    fs.closeSync(fd);
  }
}

function snapshot(root, { scope, base = 'origin/main' }, deadline) {
  function git(...args) {
    return execFileSync('git', ['--no-optional-locks', ...args], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: remaining(deadline),
      maxBuffer: 16 * 1024 * 1024,
      killSignal: 'SIGKILL',
    });
  }
  if (git('rev-parse', '--show-toplevel').trimEnd() !== root)
    throw new Error('Не совпадает корень рабочей копии.');
  const rows = git(
    'status',
    '--porcelain=v2',
    '--branch',
    '--no-ahead-behind',
    '--no-renames',
    '-uall',
    '-z',
  )
    .split('\0')
    .filter(Boolean);
  const head = rows.find((row) => row.startsWith('# branch.oid '))?.split(' ')[2];
  if (!head || head === '(initial)') throw new Error('Нет коммита HEAD.');
  const state = { scope, head };
  const paths = new Set();
  for (const row of rows) {
    if (row.startsWith('? ')) paths.add(row.slice(2));
    // После восьмого поля идёт путь, который сам может содержать пробелы и переводы строк.
    else if (row.startsWith('1 ')) paths.add(row.split(' ').slice(8).join(' '));
    else if (!row.startsWith('# ')) throw new Error('Есть конфликт или неизвестное состояние Git.');
  }
  if (scope === 'delivery') {
    state.base = base;
    state.target = git('rev-parse', '--verify', '--end-of-options', base + '^{commit}').trim();
    state.mergeBase = git('merge-base', head, state.target).trim();
    for (const file of git(
      'diff',
      '--name-only',
      '--no-renames',
      '-z',
      state.mergeBase,
      head,
      '--',
    ).split('\0')) {
      if (file) paths.add(file);
    }
  }
  const files = [...paths].sort();
  const hashes = files.map((file) => digest(root, file, deadline));
  const fingerprint = createHash('sha256')
    .update(JSON.stringify([state, rows, files, hashes]))
    .digest('hex');
  return { ...state, files, fingerprint };
}

module.exports = { snapshot };
