'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const extensions = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.json',
  '.yaml',
  '.yml',
  '.md',
  '.html',
  '.css',
  '.scss',
  '.svg',
]);

function inside(root, file) {
  const relative = path.relative(root, file);
  return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

/** Учитываем только конечные имена. В теле патча бывают похожие строки кода. */
function patchFiles(value) {
  if (typeof value !== 'string') return [];
  const lines = value.split(/\r?\n/);
  const codex = lines.some((line) =>
    /^\*\*\* (?:Begin Patch|(?:Update|Add|Delete) File:)/.test(line),
  );
  const files = new Set();
  for (const [index, line] of lines.entries()) {
    if (codex) {
      const header = line.match(/^\*\*\* (Update|Add) File: (.+)$/);
      if (!header) continue;
      const move = header[1] === 'Update' && lines[index + 1]?.match(/^\*\*\* Move to: (.+)$/);
      files.add(move ? move[1] : header[2]);
    } else if (line.startsWith('+++ b/') && /^--- (?:a\/|\/dev\/null)/.test(lines[index - 1])) {
      files.add(line.slice(6).split('\t')[0]);
    }
  }
  return [...files];
}

function collectPaths(payload, runtime) {
  const { hook_event_name: event, tool_name: tool, tool_input: input } = payload;
  const single = (file) => (typeof file === 'string' && file.trim() ? [file] : []);
  if (event === 'afterFileEdit' && (!runtime || runtime === 'cursor'))
    return single(payload.file_path);
  if (event && event !== 'PostToolUse') return [];
  if ((!runtime || runtime === 'claude') && ['Edit', 'Write'].includes(tool))
    return single(input?.file_path);
  if ((!runtime || runtime === 'codex') && ['ApplyPatch', 'apply_patch'].includes(tool)) {
    return patchFiles(
      typeof input === 'string'
        ? input
        : (input?.command ?? input?.input ?? input?.patch ?? input?.diff ?? payload.patch),
    );
  }
  // Старые прямые вызовы без адаптера и имени события.
  if (runtime || event || tool) return [];
  if (Array.isArray(payload.paths)) return payload.paths.flatMap(single);
  if (payload.arguments?.input) return patchFiles(payload.arguments.input);
  if (typeof payload.input === 'string' && payload.input.trim().startsWith('{')) {
    try {
      return single(JSON.parse(payload.input)?.file_path);
    } catch {
      return [];
    }
  }
  return single(input?.file_path ?? payload.file_path);
}

function safeFile(root, filename, cwd) {
  try {
    const file = path.resolve(cwd, filename);
    if (!inside(root, file) || fs.realpathSync(file) !== file) return null;
    if (!fs.statSync(file).isFile()) return null;
    const parts = path.relative(root, file).split(path.sep);
    if (
      parts.some((part) =>
        /^(?:\.git|\.codex|\.cursor|\.claude|node_modules|dist|build|out|\.worktrees|\.imports|\.aws|\.ssh|coverage|\.cache|\.env(?:\..*)?|\.mcp\.json)$/i.test(
          part,
        ),
      )
    )
      return null;
    if (!extensions.has(path.extname(file).toLowerCase())) return null;
    return file;
  } catch {
    return null;
  }
}

/** Ищет форматтер только у самого файла и его предков, без соседних приложений. */
function findPrettier(root, file) {
  let directory = path.dirname(file);
  while (inside(root, directory)) {
    const packageDirectory = path.join(directory, 'node_modules', 'prettier');
    const manifest = path.join(packageDirectory, 'package.json');
    if (fs.existsSync(manifest)) {
      try {
        const pkg = JSON.parse(fs.readFileSync(manifest, 'utf8'));
        const bin = typeof pkg.bin === 'string' ? pkg.bin : pkg.bin?.prettier;
        if (typeof bin === 'string') {
          const cli = path.resolve(packageDirectory, bin);
          if (inside(packageDirectory, cli) && fs.existsSync(cli)) return { cli, cwd: directory };
        }
      } catch {
        /* Неполная установка не должна блокировать редактор. */
      }
    }
    if (directory === root) break;
    directory = path.dirname(directory);
  }
  return null;
}

function formatTouched(repoRoot, payload, { run = spawnSync, cwd = repoRoot, runtime } = {}) {
  const root = fs.realpathSync(repoRoot);
  const base = payload.cwd ?? cwd;
  if (typeof base !== 'string' || !path.isAbsolute(base) || !inside(root, base)) return [];
  try {
    if (fs.realpathSync(base) !== path.resolve(base) || !fs.statSync(base).isDirectory()) return [];
  } catch {
    return [];
  }
  if (
    runtime === 'cursor' &&
    Array.isArray(payload.workspace_roots) &&
    !payload.workspace_roots.includes(root)
  )
    return [];
  const files = new Set(
    collectPaths(payload, runtime)
      .map((file) => safeFile(root, file, base))
      .filter(Boolean),
  );
  const runs = new Map();
  const errors = [];
  for (const file of files) {
    const formatter = findPrettier(root, file);
    if (!formatter) {
      errors.push('Prettier не установлен для затронутого файла. Выполните npm ci.');
      continue;
    }
    const batch = runs.get(formatter.cli) ?? { ...formatter, files: [] };
    batch.files.push(file);
    runs.set(formatter.cli, batch);
  }
  for (const batch of runs.values()) {
    const result = run(process.execPath, [batch.cli, '--write', '--', ...batch.files], {
      cwd: batch.cwd,
      encoding: 'utf8',
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 20_000,
    });
    if (result.error || result.status !== 0) {
      errors.push(result.error?.message ?? result.stderr ?? `Prettier: код ${result.status}`);
    }
  }
  return [...new Set(errors)];
}

module.exports = { collectPaths, safeFile, findPrettier, formatTouched, main };

function main() {
  try {
    const raw = process.stdin.isTTY ? '' : fs.readFileSync(0, 'utf8').trim();
    const payload = raw ? JSON.parse(raw) : {};
    const { values } = require('node:util').parseArgs({
      args: process.argv.slice(2),
      options: { runtime: { type: 'string' } },
    });
    const options = { runtime: values.runtime, cwd: process.cwd() };
    for (const error of formatTouched(path.resolve(__dirname, '../../..'), payload, options)) {
      process.stderr.write(`format-touched: ${error}\n`);
    }
  } catch {
    process.stderr.write('format-touched: некорректное событие или параметры.\n');
  }
  // Хук остаётся fail-open. Обязательный gate выполняется в npm run check.
  process.stdout.write('{}\n');
}

if (require.main === module) main();
