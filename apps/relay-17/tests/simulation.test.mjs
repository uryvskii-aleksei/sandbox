import assert from 'node:assert/strict';
import test from 'node:test';
import { blocked, supplies } from '../site/world.mjs';
import { createGame, interact, transferItem, nearby, tick, useItem } from '../site/simulation.mjs';
import { daylightAt } from '../site/daylight.mjs';

const step = 0.02;
const idle = { x: 0, y: 0 };

function begin() {
  const game = createGame();
  game.phase = 'playing';
  return game;
}

function walk(game, waypoints) {
  for (const [x, y] of waypoints) {
    for (let frame = 0; frame < 150; frame++) {
      const dx = x - game.player.x;
      const dy = y - game.player.y;
      if (Math.hypot(dx, dy) <= 0.03) break;
      const pace = 2.65 * step * Math.SQRT2;
      tick(game, step, { x: (dx - dy) / pace, y: (dx + dy) / pace });
    }
    assert.ok(
      Math.hypot(x - game.player.x, y - game.player.y) <= 0.03,
      `Точка ${x}, ${y} доступна`,
    );
  }
}

test('можно обыскать мастерскую и продолжать выживание у радиовышки', () => {
  const game = begin();
  game.zombies = [];
  walk(game, [
    [18.5, 14.5],
    [18.5, 9.5],
    [20.5, 9.5],
    [20.5, 8.5],
  ]);

  assert.equal(nearby(game), supplies[1]);
  interact(game);
  assert.equal(game.searchTarget, supplies[1]);
  transferItem(game, supplies[1], 'boards', 'take');
  transferItem(game, supplies[1], 'boards', 'take');
  assert.equal(game.inventory.boards, 2);

  walk(game, [
    [20.5, 9.5],
    [18.5, 9.5],
    [18.5, 11.5],
    [23.5, 11.5],
    [23.5, 14.5],
    [24.5, 14.5],
    [24.5, 15.5],
  ]);
  assert.equal(nearby(game), undefined);
  const arrival = game.elapsed;
  for (let frame = 0; frame < 60 / step; frame++) tick(game, step, idle);
  assert.ok(game.elapsed - arrival > 59);
  assert.equal(game.phase, 'playing');
  assert.ok(game.player.health > 0);
});

test('припасы действуют один раз, поражение останавливает часы, новая смена начинается с полным здоровьем', () => {
  const game = begin();
  useItem(game, 'water');
  assert.equal(game.inventory.water, 0);
  assert.equal(game.player.water, 100);
  game.player.water = 0;
  game.player.health = 0.01;
  useItem(game, 'water');
  assert.equal(game.player.water, 0);

  tick(game, step, idle);
  assert.equal(game.phase, 'lost');
  assert.equal(game.deathCause, 'thirst');
  const elapsed = game.elapsed;
  tick(game, step, { x: 1, y: 0, sprint: true });
  assert.equal(game.elapsed, elapsed);

  const fresh = createGame();
  assert.equal(fresh.player.health, 100);
  assert.equal(fresh.opened.size, 0);
  assert.equal(fresh.elapsed, 0);
  assert.equal(fresh.deathCause, null);
});

test('сумерки и рассвет плавно меняют освещение, суточный цикл повторяется', () => {
  const at = (hour) => daylightAt(hour * 60);
  assert.equal(at(12).period, 'День');
  assert.equal(at(19.5).period, 'Вечер');
  assert.equal(at(22).period, 'Ночь');
  assert.equal(at(6).period, 'Утро');
  assert.ok(at(18).darkness < at(19.5).darkness && at(19.5).darkness < at(21).darkness);
  assert.ok(at(5).darkness > at(6).darkness && at(6).darkness > at(7).darkness);
  assert.deepEqual(at(23), at(24));
  assert.deepEqual(at(36), at(12));
});

test('стена закрывает короткий путь, а дверной проём остаётся проходимым', () => {
  const game = begin();
  Object.assign(game.player, { x: 17.5, y: 11.5 });
  for (let frame = 0; frame < 40; frame++) tick(game, step, { x: 1, y: -1 });
  assert.ok(game.player.y > 10.8);
  assert.equal(blocked(18.5, 10.66), false);
});
