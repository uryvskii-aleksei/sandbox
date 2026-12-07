import assert from 'node:assert/strict';
import test from 'node:test';
import { guestWorld, hostWorld, targetRef } from '../site/coop-world.mjs';
import { bagCapacity, bagUsed } from '../site/items.mjs';
import { captureGame, restoreGame } from '../site/save-game.mjs';
import {
  containerContents,
  createGame,
  interact,
  quickInteract,
  swing,
  tick,
  transferItem,
  travel,
} from '../site/simulation.mjs';

const idle = { x: 0, y: 0 };
const roundtrip = (game) => restoreGame(JSON.parse(JSON.stringify(captureGame(game))));
function play() {
  const game = createGame({ random: () => 0.4 });
  game.phase = 'playing';
  Object.assign(game.player, { x: 14.5, y: 14.5 });
  return game;
}

test('после удара тело можно обыскать клавишей E и забрать вещи без повторного появления', () => {
  let game = play();
  let [enemy] = game.zombies;
  game.zombies = [enemy];
  Object.assign(enemy, { x: 14.9, y: 14.5, health: 0.1 });
  interact(game, enemy);
  assert.equal(game.searchTarget, null);
  swing(game, 1);
  assert.equal(enemy.health, 0);
  game.player.x = 16.2;
  quickInteract(game);
  assert.equal(game.searchTarget, enemy);
  const keys = Object.keys(containerContents(game, enemy));
  assert.ok(keys.length);
  const [first] = keys;

  game.inventory.boards = bagCapacity(game) - bagUsed(game);
  assert.equal(transferItem(game, enemy, first, 'take'), false);
  assert.equal(containerContents(game, enemy)[first], 1);
  assert.equal(transferItem(game, enemy, 'boards', 'store'), false);
  game.inventory.boards = 0;
  assert.equal(transferItem(game, enemy, first, 'take'), true);
  game = roundtrip(game);
  [enemy] = game.zombies;
  quickInteract(game);
  assert.equal(game.searchTarget, enemy);
  assert.equal(transferItem(game, enemy, first, 'take'), false);
  for (const key of keys.slice(1)) assert.equal(transferItem(game, enemy, key, 'take'), true);

  game = roundtrip(game);
  [enemy] = game.zombies;
  quickInteract(game);
  assert.equal(game.searchTarget, enemy);
  assert.deepEqual(containerContents(game, enemy), {});
});

test('тело из старого сохранения можно обыскать, подойдя по маршруту', () => {
  const original = play();
  const [enemy] = original.zombies;
  original.zombies = [enemy];
  Object.assign(enemy, { x: 14.5, y: 14.5, health: 0 });
  original.player.y = 17.5;
  const game = roundtrip(original);
  const [body] = game.zombies;
  travel(game, body, { target: body });
  assert.ok(game.order);
  for (let frame = 0; frame < 120 && !game.searchTarget; frame++) tick(game, 0.05, idle);
  assert.equal(game.searchTarget, body);
  assert.ok(Object.keys(containerContents(game, body)).length);
  assert.equal(game.order, null);
});

test('в совместной игре обыск и перенос вещей используют общий остаток на теле', () => {
  const game = play();
  const [enemy] = game.zombies;
  game.zombies = [];
  const room = hostWorld({ world: captureGame(game), members: {} });
  const peer = { id: 2, login: 'Гость', input: { token: 'visit', commands: [] } };
  room.exchange([peer], true);
  const saved = room.snapshot();
  const guest = saved.members[2].save.player;
  Object.assign(enemy, { x: guest.x, y: guest.y, health: 0 });
  game.zombies = [enemy];
  const host = hostWorld({ ...saved, world: captureGame(game) });
  const [body] = host.game.zombies;
  const ref = targetRef(body);
  const [key] = Object.keys(containerContents(host.game, body));
  peer.input.commands = [{ seq: 1, name: 'interact', ref }];
  host.exchange([peer], true);
  const visitor = guestWorld(host.snapshot(), 2, 'Хозяин');
  assert.equal(visitor.searchTarget, visitor.zombies[0]);
  assert.equal(containerContents(visitor, visitor.searchTarget)[key], 1);
  Object.assign(host.game.player, { x: body.x, y: body.y });
  interact(host.game, body);
  assert.equal(transferItem(host.game, body, key, 'take'), true);
  peer.input.commands.push({ seq: 2, name: 'transfer', ref, key, action: 'take' });
  host.exchange([peer], true);
  const after = guestWorld(host.snapshot(), 2, 'Хозяин');
  assert.equal(containerContents(after, after.searchTarget)[key], undefined);
  assert.equal(after.inventory[key], visitor.inventory[key]);
});
