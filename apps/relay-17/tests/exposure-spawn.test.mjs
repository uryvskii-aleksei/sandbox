import assert from 'node:assert/strict';
import test from 'node:test';
import { advanceExposure, fuelDuration, outdoor } from '../site/camp.mjs';
import { captureGame, restoreGame } from '../site/save-game.mjs';
import { branchCommand, createGame, interact, newShift, tick } from '../site/simulation.mjs';
import { hostWorld } from '../site/coop-world.mjs';
import { distance } from '../site/navigation.mjs';
import { treesNear } from '../site/world.mjs';

test('новая смена выбирает проходимые точки в разных районах, продолжение сохраняет координаты', () => {
  const starts = new Set();
  for (const seed of [0, 0.12, 0.29, 0.52, 0.79, 0.99]) {
    const game = newShift({ random: () => seed });
    const { x, y } = game.player;
    starts.add([x, y].join(','));
    assert.equal(outdoor(game.player), false);
    assert.equal(game.equipment.weapon, 'bat');
    assert.equal(game.inventory.bat, 1);
    assert.ok(
      !game.blocked(x, y, 0.25) && game.zombies.every((z) => distance(game.player, z) >= 5),
    );
    const loaded = restoreGame(captureGame(game));
    assert.deepEqual([loaded.player.x, loaded.player.y], [x, y]);
  }
  assert.equal(starts.size, 6);
});

test('гость при входе и повторном приглашённом входе оказывается рядом с хозяином', () => {
  const game = newShift();
  game.phase = 'playing';
  const host = hostWorld({ world: captureGame(game), members: {} });
  const peer = (token) => [{ id: 7, login: 'гость', input: { token, commands: [] } }];
  host.exchange(peer('first'), true);
  const first = host.snapshot().members[7].save;
  assert.ok(
    distance(first.player, host.game.player) < 2 && !game.blocked(first.player.x, first.player.y),
  );
  Object.assign(host.game.player, { x: 14.5, y: 14.5 });
  host.exchange(peer('first'), true);
  assert.deepEqual(host.snapshot().members[7].save.player, first.player);
  host.exchange(peer('return'), true);
  const back = host.snapshot().members[7].save;
  assert.equal(outdoor(back.player), false);
  assert.equal(back.equipment.weapon, 'bat');
  assert.ok(
    distance(back.player, host.game.player) <= 5 && !game.blocked(back.player.x, back.player.y),
  );
  assert.deepEqual(back.inventory, first.inventory);
});

test('дождевик, укрытие и костёр влияют на тепло и намокание, сильный холод ранит', () => {
  const exposed = createGame();
  const protectedGame = createGame();
  protectedGame.equipment.coat = 'raincoat';
  for (let i = 0; i < 40; i++) {
    advanceExposure(exposed, 1, 1148);
    advanceExposure(protectedGame, 1, 1148);
  }
  assert.ok(exposed.player.wetness > 50 && protectedGame.player.wetness < 10);
  exposed.player.warmth = 15;
  const wet = exposed.player.wetness;
  Object.assign(exposed.player, { x: 8, y: 6 });
  advanceExposure(exposed, 4, 1148);
  assert.ok(exposed.player.wetness < wet && exposed.player.warmth > 15);
  Object.assign(exposed.player, { x: 14.5, y: 14.5 });
  exposed.campfires.push({ x: 14.9, y: 14.5, until: 20, job: null });
  const insideWarmth = exposed.player.warmth;
  advanceExposure(exposed, 4, 1300);
  assert.ok(exposed.player.warmth > insideWarmth + 5);
  const loaded = restoreGame(captureGame(exposed));
  assert.equal(loaded.player.warmth, exposed.player.warmth);
  loaded.phase = 'playing';
  loaded.zombies = [];
  loaded.elapsed = 400;
  loaded.player.warmth = 0;
  loaded.player.wetness = 99;
  tick(loaded, 0.05, { x: 0, y: 0 });
  assert.ok(loaded.player.health < 100 && loaded.player.hit > 0);
  const legacy = captureGame(loaded);
  delete legacy.player.warmth;
  delete legacy.player.wetness;
  assert.equal(restoreGame(legacy).player.wetness, 0);
});

test('хворост собирается раз в день, сохраняется и годится для костра', () => {
  let game = createGame();
  game.phase = 'playing';
  const tree = treesNear({ x: 11.5, y: 22.5 }, 0)[0];
  Object.assign(game.player, { x: tree.x, y: tree.y - 0.8 });
  interact(game, tree, 'gather-branches');
  const pile = [...game.pickups].find((p) => p.key === 'sticks');
  assert.ok(pile);
  interact(game, pile);
  assert.equal(game.inventory.sticks, 1);
  game = restoreGame(captureGame(game));
  assert.ok(branchCommand(game, tree).disabled);
  interact(game, tree, 'gather-branches');
  assert.ok(![...game.pickups].some((p) => p.key === 'sticks'));
  Object.assign(game.player, { x: 14.5, y: 14.5 });
  game.inventory.lighter = 1;
  interact(game, { kind: 'ground', x: 15, y: 14.5 }, 'fire-build');
  assert.equal(game.inventory.sticks, 0);
  assert.equal(game.campfires[0].until - game.elapsed, fuelDuration('sticks'));
  assert.ok(fuelDuration('sticks') < fuelDuration('boards'));
  game.sleepMinutes += 1440;
  assert.ok(!branchCommand(game, tree).disabled);
});
