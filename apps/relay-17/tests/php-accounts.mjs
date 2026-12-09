import { checkGuestRegistration } from './guest-cases.mjs';
import { checkRoom } from './room-cases.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { captureGame, restoreGame } from '../site/save-game.mjs';
import { createGame, tick } from '../site/simulation.mjs';

async function preview(t) {
  const probe = createServer();
  await new Promise((resolve, reject) =>
    probe.once('error', reject).listen(0, '127.0.0.1', resolve),
  );
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));

  const folder = await mkdtemp(join(tmpdir(), 'relay-17-php-'));
  const webRoot = join(folder, 'public');
  const privateData = join(webRoot, '.relay-17-data');
  await mkdir(privateData, { recursive: true, mode: 0o700 });
  await writeFile(join(privateData, '.htaccess'), 'Require all denied');
  const origin = `http://127.0.0.1:${port}`;
  const php = spawn('php', ['-S', `127.0.0.1:${port}`, '-t', webRoot, 'server/php-preview.php'], {
    cwd: new URL('../', import.meta.url),
    env: { ...process.env, RELAY_17_PHP_DATA_DIR: folder },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  let failure;
  let diagnostics = '';
  php.on('error', (error) => (failure = error));
  php.stderr.on('data', (part) => (diagnostics += part));
  t.after(async () => {
    if (php.pid && php.exitCode === null && php.signalCode === null) {
      await new Promise((resolve) => {
        php.once('close', resolve);
        php.kill();
      });
    }
    await rm(folder, { recursive: true, force: true });
  });

  for (let attempt = 0; attempt < 60; attempt++) {
    if (failure) throw failure;
    const session = await fetch(origin + '/quarantine/api/session').catch(() => null);
    if (session?.ok) return origin;
    if (session) throw new Error(await session.text());
    await delay(50);
  }
  throw new Error(diagnostics || 'PHP-предпросмотр не запустился.');
}

test(
  'PHP API из сборки сохраняет результат и защищает сессию и прогресс',
  { timeout: 20000 },
  async (t) => {
    const origin = process.env.RELAY_17_PHP_TEST_ORIGIN || (await preview(t));
    await checkRoom(origin);
    const base = origin + '/quarantine/api/';
    const client = (endpoint = base) => {
      let cookie;
      return async (path, method = 'GET', body, expected = 200, from = origin) => {
        const response = await fetch(endpoint + path, {
          method,
          body: JSON.stringify(body),
          headers: {
            ...(body && { 'content-type': 'application/json', origin: from }),
            ...(cookie && { cookie }),
          },
        });
        const content = await response.text();
        assert.equal(response.status, expected, content);
        const session = response.headers.get('set-cookie');
        if (session) {
          assert.ok(session.toLowerCase().includes('path=' + new URL(endpoint).pathname));
          assert.match(session, /HttpOnly/i);
          assert.match(session, /SameSite=Strict/i);
          if (origin.startsWith('https:')) assert.match(session, /Secure/i);
          cookie = session.split(';')[0];
        }
        return JSON.parse(content);
      };
    };
    const first = client();
    const second = client();
    const suffix = randomUUID().slice(0, 8);
    const credentials = { login: 'Я' + suffix, password: '7' };
    assert.deepEqual(await first('session'), { account: null });
    await first('save', 'PUT', {}, 401);
    await first('register', 'POST', credentials, 403, 'https://unrelated.invalid');
    const { account, bestSurvival } = await first('register', 'POST', credentials, 201);
    assert.equal(account.login, 'я' + suffix);
    assert.equal(bestSurvival, null);
    await second('register', 'POST', credentials, 409);
    const other = await second('register', 'POST', { login: 'z' + suffix, password: '8' }, 201);
    assert.equal(other.save, null);

    const game = createGame({ random: () => 0.4 });
    game.phase = 'playing';
    game.elapsed = 84;
    Object.assign(game.player, { water: 0, health: 0.01, x: 14.52 });
    tick(game, 0.05, { x: 0, y: 0 });
    const final = captureGame(game);
    const writer = randomUUID();
    const payload = { owner: account.id, revision: 0, sequence: 1, writer, save: final };
    await second('save', 'PUT', payload, 401);
    await first('save', 'PUT', { ...payload, save: { phase: 'lost', elapsed: 15 } }, 400);
    const completed = await first('save', 'PUT', payload);
    assert.equal(completed.revision, 1);
    assert.equal(completed.bestSurvival, game.elapsed);

    const legacy = client(origin + '/relay-17/api/');
    const legacyLogin = await legacy('login', 'POST', credentials);
    assert.equal(legacyLogin.account.id, account.id);
    assert.equal((await legacy('session')).revision, 1);
    await legacy('logout', 'POST', { owner: account.id });
    assert.equal((await first('session')).account.id, account.id);

    const stale = await first('save', 'PUT', { ...payload, save: captureGame(createGame()) });
    assert.deepEqual(stale, completed);
    const newRun = await first('save', 'PUT', {
      ...payload,
      sequence: 2,
      save: captureGame(createGame()),
    });
    assert.equal(newRun.revision, 2);
    assert.equal(newRun.bestSurvival, game.elapsed);
    await first(
      'save',
      'PUT',
      { ...payload, writer: randomUUID(), save: { ...final, elapsed: 100 } },
      409,
    );
    const current = await first('session');
    assert.equal(current.save.phase, 'ready');
    assert.equal(current.bestSurvival, 100);

    await first('logout', 'POST', { owner: account.id });
    assert.deepEqual(await first('session'), { account: null });
    await first('login', 'POST', { ...credentials, password: 'wrong' }, 401);
    const reopened = await first('login', 'POST', credentials);
    assert.equal(restoreGame(reopened.save).phase, 'ready');
    assert.equal(reopened.bestSurvival, 100);
    assert.equal((await second('session')).bestSurvival, null);
  },
);

test('основной и технический домены Timeweb обслуживают аккаунты с отдельной сессией на каждом домене', async (t) => {
  const origin = await preview(t);
  function call(host, action, from, body) {
    return new Promise((resolve, reject) => {
      const headers = { host };
      if (body) {
        headers.origin = from;
        headers['Content-Type'] = 'application/json';
      }
      const req = request(
        origin + '/quarantine/api/' + action,
        { method: body ? 'POST' : 'GET', headers },
        (res) => {
          let data = '';
          res.setEncoding('utf8');
          res.on('data', (part) => {
            data += part;
          });
          res.on('end', () => resolve({ status: res.statusCode, data }));
        },
      );
      req.on('error', reject);
      req.end(body && JSON.stringify(body));
    });
  }
  const credentials = { login: 'domain-test', password: randomUUID() };
  for (const host of ['amodu.ru', 'cj999935.tw1.ru']) {
    const session = await call(host, 'session');
    assert.equal(session.status, 200);
    assert.deepEqual(JSON.parse(session.data), { account: null });
  }
  const created = await call('amodu.ru', 'register', 'https://amodu.ru', credentials);
  assert.equal(created.status, 201);
  const signed = await call('cj999935.tw1.ru', 'login', 'https://cj999935.tw1.ru', credentials);
  assert.equal(signed.status, 200);
  assert.equal(JSON.parse(created.data).account.id, JSON.parse(signed.data).account.id);
  assert.equal(
    (await call('amodu.ru', 'login', 'https://cj999935.tw1.ru', credentials)).status,
    403,
  );
  assert.equal((await call('unrelated.invalid', 'session')).status, 403);
});

test('регистрация в PHP переносит гостевую смену и лучший результат', async (t) => {
  await checkGuestRegistration(await preview(t));
});
