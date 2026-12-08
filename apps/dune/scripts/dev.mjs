import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import './build.mjs';
const data = resolve(
  process.env.DUNE_DATA_DIR || join(homedir(), '.local', 'share', 'sandbox-dune'),
);
mkdirSync(data, { recursive: true, mode: 0o700 });
const port = Number(process.env.PORT || 4178);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Некорректный PORT');
const native =
  spawnSync(
    'php',
    ['-r', 'exit(PHP_VERSION_ID>=80100 && extension_loaded("pdo_sqlite") ? 0 : 1);'],
    { stdio: 'ignore' },
  ).status === 0;
const args = native
  ? ['-S', '127.0.0.1:' + port, '-t', 'dist']
  : [
      'run',
      '--rm',
      '--name',
      'dune-dev-' + port,
      '-p',
      '127.0.0.1:' + port + ':8000',
      '-v',
      resolve('dist') + ':/game:ro',
      '-v',
      data + ':/data',
      '-e',
      'DUNE_DATA_DIR=/data',
      'php:8.2-cli',
      'php',
      '-S',
      '0.0.0.0:8000',
      '-t',
      '/game',
    ];
console.log('dune · http://127.0.0.1:' + port);
const child = spawn(native ? 'php' : 'docker', args, {
  stdio: 'inherit',
  env: { ...process.env, DUNE_DATA_DIR: data },
});
child.on('error', () => {
  console.error('Для аккаунтов нужен PHP с PDO SQLite или Docker.');
  process.exitCode = 1;
});
child.on('exit', (code) => {
  process.exitCode = code ?? 0;
});
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => child.kill(sig));
