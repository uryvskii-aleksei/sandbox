import { checkGuestRegistration } from './guest-cases.mjs';
import { checkRoom } from './room-cases.mjs';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { createPreviewServer } from '../../../scripts/preview-sites.mjs';
import { createAccountApi } from '../server/accounts.mjs';
import { captureGame, restoreGame } from '../site/save-game.mjs';
import { createGame, interact, quickInteract, tick } from '../site/simulation.mjs';
import { carStances } from '../site/vehicles.mjs';
import { addWound } from '../site/wounds.mjs';
import { doors, supplies, windows } from '../site/world.mjs';

const root = fileURLToPath(new URL('../site', import.meta.url));

async function serve(filename) {
  const accounts = createAccountApi(filename);
  const server = createPreviewServer([{ prefix: '/quarantine/', root }], accounts.handle);
  await new Promise((resolve, reject) =>
    server.once('error', reject).listen(0, '127.0.0.1', resolve),
  );
  return {
    origin: `http://127.0.0.1:${server.address().port}`,
    close: () =>
      new Promise((resolve) =>
        server.close(() => {
          accounts.close();
          resolve();
        }),
      ),
  };
}

const password = 'Test-only-Relay-17';
const request = (host, path, { method = 'GET', cookie, body, origin = host.origin } = {}) =>
  fetch(`${host.origin}/quarantine/api/${path}`, {
    method,
    headers: {
      ...(cookie && { cookie }),
      ...(method !== 'GET' && { origin }),
      ...(body && { 'content-type': 'application/json' }),
    },
    body: body ? JSON.stringify(body) : undefined,
  });

const fromHttp = (response) => response.headers.get('set-cookie').split(';')[0];

test('прогресс отделён по аккаунтам и восстанавливается после выхода и перезапуска сервера', async (t) => {
  const folder = await mkdtemp(join(tmpdir(), 'relay-17-accounts-'));
  const filename = join(folder, 'accounts.sqlite');
  let host = await serve(filename);
  t.after(async () => {
    await host.close();
    await rm(folder, { recursive: true });
  });

  assert.deepEqual(await (await request(host, 'session')).json(), { account: null });
  assert.equal((await request(host, 'save', { method: 'PUT', body: {} })).status, 401);
  const signUp = (login) =>
    request(host, 'register', { method: 'POST', body: { login, password } });
  const first = await signUp('ScOuT-17');
  assert.equal(first.status, 201);
  assert.match(first.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/);
  assert.ok(first.headers.get('set-cookie').includes('Path=/quarantine/api/'));
  const cookie = fromHttp(first);
  const owner = (await first.json()).account.id;
  assert.equal((await signUp('scout-17')).status, 409);
  const shortCredentials = { login: 'Я', password: '7' };
  const another = await request(host, 'register', { method: 'POST', body: shortCredentials });
  assert.equal(another.status, 201);
  const signedIn = await request(host, 'login', { method: 'POST', body: shortCredentials });
  assert.equal(signedIn.status, 200);
  const otherCookie = fromHttp(signedIn);

  const game = createGame({ random: () => 0.4 });
  game.phase = 'playing';
  quickInteract(game);
  for (let i = 0; i < 15; i++) tick(game, 0.05, { x: 1, y: 0 });
  const state = captureGame(game);
  const writer = randomUUID();
  const checkpoint = { owner, revision: 0, writer, sequence: 2, save: state };
  assert.equal(
    (
      await request(host, 'save', {
        method: 'PUT',
        body: checkpoint,
        cookie,
        origin: 'http://unrelated.invalid',
      })
    ).status,
    403,
  );
  const updated = await request(host, 'save', { method: 'PUT', cookie, body: checkpoint });
  assert.equal(updated.status, 200);
  assert.equal((await updated.json()).revision, 1);

  const stale = { ...checkpoint, sequence: 1, save: captureGame(createGame()) };
  const delayed = await request(host, 'save', { method: 'PUT', cookie, body: stale });
  assert.equal((await delayed.json()).revision, 1);
  const conflict = await request(host, 'save', {
    method: 'PUT',
    cookie,
    body: { ...checkpoint, writer: randomUUID() },
  });
  assert.equal(conflict.status, 409);
  assert.equal((await (await request(host, 'session', { cookie: otherCookie })).json()).save, null);

  const wrongOwner = await request(host, 'save', {
    method: 'PUT',
    cookie: otherCookie,
    body: checkpoint,
  });
  assert.equal(wrongOwner.status, 401);
  assert.equal((await (await request(host, 'session', { cookie: otherCookie })).json()).save, null);

  const ended = await request(host, 'logout', { method: 'POST', cookie, body: { owner } });
  assert.match(ended.headers.get('set-cookie'), /Max-Age=0/);
  assert.deepEqual(await (await request(host, 'session', { cookie })).json(), { account: null });
  await host.close();
  host = await serve(filename);

  const signIn = (password) =>
    request(host, 'login', { method: 'POST', body: { login: 'scout-17', password } });
  assert.equal((await signIn('another-wrong-test-password')).status, 401);
  const loggedIn = await signIn(password);
  assert.equal(loggedIn.status, 200);
  const restored = await loggedIn.json();
  assert.equal(restored.account.login, 'scout-17');
  assert.equal(restored.revision, 1);
  assert.equal(restored.save.player.x, state.player.x);
  assert.equal(restored.save.inventory.flashlight, 1);
  assert.equal(restored.save.elapsed, state.elapsed);
});

test('сохранение восстанавливает связи с игровыми объектами, экипировку и активную смену', () => {
  const game = createGame({ random: () => 0.4 });
  game.phase = 'playing';
  const window = windows.find((pane) => pane.x === 20.5 && Math.abs(pane.y - 10.66) < 0.01);
  const door = doors.find((opening) => opening.x === 18.5 && opening.y < 11);
  Object.assign(game.player, window.sides[0]);
  interact(game, window, 'curtain-close');
  interact(game, window, 'break');
  Object.assign(game.player, door.sides[0]);
  interact(game, door, 'door-lock');
  Object.assign(game.inventory, { boards: 1, hammer: 1, nails: 1 });
  interact(game, door, 'barricade');
  addWound(game, 'scratch');
  game.opened.add(supplies[0]);

  const car = game.vehicles[1];
  Object.assign(game.player, carStances(car)[1]);
  quickInteract(game);
  quickInteract(game);
  quickInteract(game);
  for (let i = 0; i < 8; i++) tick(game, 0.05, { x: 0, y: -1 });

  const saved = JSON.parse(JSON.stringify(captureGame(game)));
  const restored = restoreGame(saved);
  assert.equal(restored.phase, 'playing');
  assert.equal(restored.vehicle, restored.vehicles[1]);
  assert.equal(restored.player.x, game.player.x);
  assert.equal(restored.player.y, game.player.y);
  assert.equal(restored.player.wounds[0].inflammationAt, Infinity);
  assert.equal(restored.opened.has(supplies[0]), true);
  assert.equal(restored.doors.get(door).locked, true);
  assert.equal(restored.barricades.get(door), 3);
  assert.equal(restored.curtains.has(window), true);
  assert.equal(restored.windows.get(window).mode, 'broken');
  const follower = restored.zombies.find((zombie) => zombie.horde);
  assert.equal(follower.horde, restored.hordes[follower.horde.index]);
  assert.equal(restored.blocked(car.x, car.y), true);
  assert.deepEqual(JSON.parse(JSON.stringify(captureGame(restored))), saved);
  assert.throws(() => restoreGame({ ...saved, version: 0 }), /несовместимо/);
});

test('старая победа открывает продолжение смены, а гибель сохраняет финал', () => {
  const game = createGame({ random: () => 0.4 });
  game.elapsed = 42;
  game.opened.add(supplies.find((supply) => supply.kind === 'bench'));
  Object.assign(game.player, { x: 24.5, y: 15.5, health: 71 });
  const checkpoint = JSON.parse(JSON.stringify(captureGame(game)));
  const legacy = {
    ...checkpoint,
    version: 1,
    phase: 'won',
    signal: 16,
    inventory: { ...checkpoint.inventory, fuse: 0 },
    log: [...checkpoint.log, { time: 1169, text: 'Сигнал принят. Смена окончена.', kind: 'good' }],
  };
  const resumed = restoreGame(legacy);
  assert.equal(resumed.phase, 'playing');
  assert.equal(resumed.elapsed, 42);
  assert.deepEqual(resumed.player, game.player);
  assert.deepEqual(resumed.opened, game.opened);
  assert.deepEqual(resumed.log, checkpoint.log);
  assert.equal(restoreGame({ ...legacy, phase: 'lost' }).phase, 'lost');

  const inventoryBeforeTransmission = { ...legacy.inventory, fuse: 1 };
  const traveling = restoreGame({
    ...legacy,
    phase: 'playing',
    signal: 0,
    inventory: inventoryBeforeTransmission,
  });
  assert.deepEqual(traveling.inventory, game.inventory);
  tick(resumed, 0.05, { x: 0, y: 0 });
  assert.equal(resumed.elapsed, 42.05);
  const updated = captureGame(resumed);
  assert.equal(updated.version, 2);
  assert.equal(Object.hasOwn(updated, 'signal'), false);
  assert.equal(Object.hasOwn(updated.inventory, 'fuse'), false);
});

test('личный рекорд сохраняется при новой смене, конфликте вкладок и перезапуске хранилища', async (t) => {
  const folder = await mkdtemp(join(tmpdir(), 'relay-17-records-'));
  const filename = join(folder, 'accounts.sqlite');
  let host = await serve(filename);
  t.after(async () => {
    await host?.close();
    await rm(folder, { recursive: true });
  });
  const credentials = { login: 'record-scout', password };
  const registered = await request(host, 'register', { method: 'POST', body: credentials });
  assert.equal(registered.status, 201);
  const { account, bestSurvival } = await registered.json();
  assert.equal(bestSurvival, null);
  let cookie = fromHttp(registered);
  const writer = randomUUID();
  const store = (save, sequence, overrides) =>
    request(host, 'save', {
      method: 'PUT',
      cookie,
      body: { owner: account.id, revision: 0, writer, sequence, save, ...overrides },
    });
  const game = createGame({ random: () => 0.4 });
  game.phase = 'playing';
  game.elapsed = 84;
  game.player.water = 0;
  game.player.health = 0.01;
  tick(game, 0.05, { x: 0, y: 0 });
  assert.equal(game.phase, 'lost');
  const final = captureGame(game);
  const { deathCause, ...legacy } = final;
  assert.equal(deathCause, 'thirst');
  assert.equal((await (await store(legacy, 1)).json()).bestSurvival, game.elapsed);

  await host.close();
  host = null;
  const oldSchema = new DatabaseSync(filename);
  oldSchema.exec('ALTER TABLE accounts DROP COLUMN best_survival');
  oldSchema.close();
  host = await serve(filename);
  const signedIn = await request(host, 'login', { method: 'POST', body: credentials });
  assert.equal(signedIn.status, 200);
  cookie = fromHttp(signedIn);
  assert.equal((await signedIn.json()).bestSurvival, game.elapsed);

  assert.equal(
    (await (await store({ ...final, elapsed: 5 }, 2)).json()).bestSurvival,
    game.elapsed,
  );
  const newRun = captureGame(createGame());
  assert.equal((await (await store(newRun, 3)).json()).bestSurvival, game.elapsed);
  const concurrent = await store({ ...final, elapsed: 100 }, 4, { writer: randomUUID() });
  assert.equal(concurrent.status, 409);
  let current = await (await request(host, 'session', { cookie })).json();
  assert.equal(current.save.phase, 'ready');
  assert.equal(current.bestSurvival, 100);
  const bestRun = await store({ ...final, elapsed: 120 }, 4);
  assert.equal((await bestRun.json()).bestSurvival, 120);
  current = await (await request(host, 'session', { cookie })).json();
  assert.equal(restoreGame(current.save).deathCause, 'thirst');

  const other = await request(host, 'register', {
    method: 'POST',
    body: { ...credentials, login: 'second-scout' },
  });
  assert.equal((await other.json()).bestSurvival, null);
});

test('приглашение, общая карта, права записи и пауза на локальном сервере', async (t) => {
  const server = await serve(':memory:');
  t.after(() => server.close());
  await checkRoom(server.origin);
});

test('регистрация переносит гостевую смену и лучший результат', async (t) => {
  const host = await serve(':memory:');
  t.after(host.close);
  await checkGuestRegistration(host.origin);
});
