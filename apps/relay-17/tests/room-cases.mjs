import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createGame } from '../site/simulation.mjs';
import { captureGame } from '../site/save-game.mjs';
import { hostWorld, guestWorld } from '../site/coop-world.mjs';

export async function checkRoom(origin) {
  const makeUser = async () => {
    const login = 'room-' + randomUUID().slice(0, 12);
    const send = (path, body, cookie) =>
      fetch(origin + '/quarantine/api/' + path, {
        method: 'POST',
        headers: { origin, 'Content-Type': 'application/json', ...(cookie ? { cookie } : {}) },
        body: JSON.stringify(body),
      });
    const signup = await send('register', { login, password: 'room-test' });
    assert.equal(signup.status, 201);
    const cookie = signup.headers.get('set-cookie').split(';')[0];
    const { account } = await signup.json();
    const token = randomUUID();
    return {
      ...account,
      token,
      async call(command, status = 200) {
        const r = await send('room', { owner: account.id, token, ...command }, cookie);
        const data = await r.json();
        assert.equal(r.status, status, JSON.stringify(data.error));
        return data;
      },
    };
  };
  const host = await makeUser(),
    guest = await makeUser();
  const game = createGame();
  game.phase = 'playing';
  game.zombies = [];
  const frame = { world: captureGame(game), members: {} };
  const room = host.id;
  const open = await host.call({ room, op: 'open', frame });
  const commands = {
    op: 'guest',
    revision: -1,
    room,
    input: { x: 1, y: 0, look: 4, commands: [] },
  };
  await guest.call(commands, 403);
  await host.call({ op: 'invite', room, login: guest.login });
  assert.equal((await guest.call({ op: 'list' })).rooms[0].owner, room);
  assert.equal((await guest.call(commands)).playing, false);
  const active = hostWorld(open.frame);
  const publish = (revision) =>
    host.call({ op: 'publish', room, revision, frame: active.snapshot(), playing: true });
  const first = await publish(open.revision);
  active.exchange(first.peers, true);
  const start = active.snapshot().members[guest.id].save.player;
  for (let i = 0; i < 6; i++) active.advance(0.05, { x: 0, y: 0 });
  const second = await publish(first.revision);
  const update = await guest.call(commands);
  assert.equal(update.playing, true);
  const visitor = guestWorld(update.frame, guest.id, host.login);
  assert.ok(visitor.player.x - visitor.player.y > start.x - start.y);
  assert.equal(visitor.player.heading, 4);
  assert.equal(visitor.companions[0].login, host.login);
  assert.equal((await publish(first.revision)).revision, second.revision);
  await guest.call({ op: 'publish', room, revision: second.revision, frame }, 403);
  const closed = await host.call({
    op: 'close',
    room,
    revision: second.revision,
    frame: active.snapshot(),
  });
  assert.equal((await guest.call(commands)).playing, false);
  const resumed = await host.call({ op: 'open', room, frame });
  assert.equal(resumed.revision, closed.revision);
  assert.equal(guestWorld(resumed.frame, guest.id, host.login).player.x, visitor.player.x);
}
