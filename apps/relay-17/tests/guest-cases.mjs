import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { captureGame, restoreGame } from '../site/save-game.mjs';
import { createGame, tick } from '../site/simulation.mjs';

export async function checkGuestRegistration(origin) {
  const credentials = { login: 'guest-' + randomUUID(), password: 'Test-only-guest' };
  const game = createGame({ random: () => 0.4 });
  game.phase = 'playing';
  game.elapsed = 12;
  game.inventory.rags = 3;
  const guest = { save: captureGame(game), bestSurvival: 37.5 };
  let cookie;
  async function call(action, method, body, status) {
    const response = await fetch(origin + '/quarantine/api/' + action, {
      method,
      headers: {
        ...(cookie && { cookie }),
        ...(body && { 'Content-Type': 'application/json', Origin: origin }),
      },
      body: body && JSON.stringify(body),
    });
    const data = await response.json();
    assert.equal(response.status, status, data.error);
    const session = response.headers.get('set-cookie');
    if (session) cookie = session.split(';')[0];
    return data;
  }
  await call('register', 'POST', { ...credentials, guest: { ...guest, save: {} } }, 400);
  await call('register', 'POST', { ...credentials, guest: { ...guest, bestSurvival: -1 } }, 400);
  const created = await call('register', 'POST', { ...credentials, guest }, 201);
  assert.equal(created.bestSurvival, 37.5);
  assert.equal(restoreGame(created.save).elapsed, 12);
  assert.equal(created.save.inventory.rags, 3);
  await call('logout', 'POST', { owner: created.account.id }, 200);

  game.inventory.rags = 5;
  await call('register', 'POST', { ...credentials, guest }, 409);
  const reopened = await call('login', 'POST', { ...credentials, guest }, 200);
  assert.equal(reopened.account.id, created.account.id);
  assert.equal(reopened.save.inventory.rags, 3);
  assert.equal(reopened.bestSurvival, 37.5);

  game.elapsed = 85;
  game.player.water = 0;
  game.player.health = 0.01;
  tick(game, 0.05, { x: 0, y: 0 });
  assert.equal(game.phase, 'lost');
  const lost = await call(
    'register',
    'POST',
    { ...credentials, login: credentials.login + '-lost', guest: { save: captureGame(game) } },
    201,
  );
  assert.equal(restoreGame(lost.save).phase, 'lost');
  assert.equal(lost.bestSurvival, game.elapsed);
}
