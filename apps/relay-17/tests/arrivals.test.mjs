import assert from 'node:assert/strict';
import test from 'node:test';
import { createGame, tick } from '../site/simulation.mjs';
import { captureGame, restoreGame } from '../site/save-game.mjs';
import { landmarks, supplies } from '../site/world.mjs';
import { distance } from '../site/navigation.mjs';

test('редкая группа приходит с края только при низкой численности, сохраняя число убийств', () => {
  const game = createGame({ random: () => 0.4 });
  game.phase = 'playing';
  const count = game.zombies.length;
  game.nextArrival = 0;
  tick(game, 0.05, { x: 0, y: 0 });
  assert.equal(game.retiredKills, 0);
  for (const zombie of game.zombies) zombie.health = 0;
  tick(game, 0.05, { x: 0, y: 0 });
  assert.equal(game.retiredKills, 0);
  game.elapsed = game.nextArrival;
  tick(game, 0.05, { x: 0, y: 0 });
  const living = game.zombies.filter((z) => z.health);
  assert.ok(living.length >= 1 && living.length <= 5);
  assert.ok(living.every((z) => distance(z, game.player) > 28 && z.horde));
  assert.equal(game.zombies.length, count);
  assert.equal(game.retiredKills + count - living.length, count);
  const loaded = restoreGame(JSON.parse(JSON.stringify(captureGame(game))));
  assert.equal(loaded.nextArrival, game.nextArrival);
  assert.equal(loaded.retiredKills, game.retiredKills);
});
test('у профильных зданий есть вывеска и доступные тематические припасы', () => {
  for (const [label, item] of [
    ['Супермаркет', 'food'],
    ['Строительный магазин', 'nails'],
    ['Полицейский участок', 'baton'],
    ['Полицейский участок', 'pistolAmmo'],
    ['Оружейный магазин', 'shotgun'],
    ['Оружейный магазин', 'rifleAmmo'],
    ['Пожарная станция', 'firecoat'],
  ]) {
    const sites = landmarks.filter((l) => l.label === label);
    assert.ok(sites.length);
    for (const site of sites)
      assert.ok(supplies.some((s) => s.items[item] > 0 && distance(s, site) < 8));
  }
});
