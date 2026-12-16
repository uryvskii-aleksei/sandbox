'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');
const { snapshot } = require('../lib/changed-files.cjs');
const { plan, runCheck } = require('../lib/checks.cjs');

const root = path.resolve(__dirname, '../../..');

function verify(directory, options, deadline) {
  const before = snapshot(directory, options, deadline);
  const checks = plan(directory, before.files, options).map((check) =>
    check.status ? check : { ...check, ...runCheck(directory, check, deadline - Date.now()) },
  );
  const report = { ...before, checks };
  try {
    const after = snapshot(directory, options, deadline);
    if (after.fingerprint !== before.fingerprint)
      return { ...report, status: 'stale', after: after.fingerprint };
  } catch (error) {
    return { ...report, status: 'blocked', reason: error.message };
  }
  const status =
    ['failed', 'blocked', 'inconclusive', 'passed'].find((state) =>
      checks.some((c) => c.status === state),
    ) ?? 'skipped';
  if (status === 'skipped')
    return {
      ...report,
      status,
      reason: before.files.length ? 'Нет применимых проверок.' : 'Нет изменений.',
    };
  return { ...report, status };
}

function shouldVerify(event, runtime) {
  if (!event || event.stop_hook_active || event.loop_count > 0) return false;
  if (
    event.cwd &&
    (typeof event.cwd !== 'string' ||
      !path.isAbsolute(event.cwd) ||
      path.relative(root, fs.realpathSync(event.cwd)).startsWith('..'))
  )
    return false;
  if (runtime === 'cursor')
    return (
      ['stop', 'subagentStop'].includes(event.hook_event_name) &&
      event.status === 'completed' &&
      (!event.workspace_roots || event.workspace_roots.includes(root))
    );
  return (
    ['codex', 'claude'].includes(runtime) &&
    ['Stop', 'SubagentStop'].includes(event.hook_event_name)
  );
}

function main() {
  const args = process.argv.slice(2);
  const hook = args.includes('--hook');
  let runtime, report;
  try {
    const { values } = parseArgs({
      args,
      options: {
        hook: { type: 'boolean' },
        runtime: { type: 'string' },
        scope: { type: 'string', default: 'related' },
        base: { type: 'string' },
      },
    });
    runtime = values.runtime;
    if (
      !['related', 'delivery'].includes(values.scope) ||
      (values.base !== undefined && (!values.base || values.scope !== 'delivery')) ||
      (hook ? values.scope !== 'related' : runtime !== undefined)
    )
      throw new Error('Используйте --scope related или --scope delivery [--base <ref>].');
    if (hook) {
      try {
        const event = process.stdin.isTTY ? null : JSON.parse(fs.readFileSync(0, 'utf8'));
        if (!shouldVerify(event, runtime)) return console.log('{}');
      } catch {
        // Событие другого клиента или недоступный каталог не должны запускать проверку.
        return console.log('{}');
      }
    }
    report = verify(root, values, Date.now() + (hook ? 45000 : 600000));
  } catch (error) {
    report = { status: 'blocked', reason: error.message };
  }
  const ok = ['passed', 'skipped'].includes(report.status);
  if (hook) {
    // В контекст клиента не попадают пути, исходники и вывод тестов.
    const message =
      'verify-changes: ' +
      report.status +
      '. Запустите node .agents/hooks/scripts/verify-changes.cjs --scope related';
    if (!ok) console.error(message);
    console.log(
      JSON.stringify(
        !ok && ['codex', 'claude'].includes(runtime) ? { systemMessage: message } : {},
      ),
    );
  } else {
    console.log(JSON.stringify(report, null, 2));
    process.exitCode = ok ? 0 : report.status === 'failed' ? 1 : 2;
  }
}

module.exports = { main, verify, shouldVerify };
if (require.main === module) main();
