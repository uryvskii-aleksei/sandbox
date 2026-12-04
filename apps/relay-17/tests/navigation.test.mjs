import assert from 'node:assert/strict';
import test from 'node:test';
import { canApproach, routeTo } from '../site/navigation.mjs';
import { createGame, tick, transferItem, travel } from '../site/simulation.mjs';
import { blocked, districts, spawn, supplies, terrain } from '../site/world.mjs';

const idle = { x: 0, y: 0 };

test('по щелчку персонаж обходит стену и обыскивает выбранный верстак', () => {
  const game = createGame();
  game.phase = 'playing';
  const target = supplies.find((supply) => supply.kind === 'bench');
  travel(game, target, { target });

  assert.ok(game.order.route.length > 2);
  assert.equal(game.inventory.boards, 0);
  for (let frame = 0; frame < 900 && game.order; frame++) {
    tick(game, 0.02, idle);
    assert.equal(blocked(game.player.x, game.player.y), false);
  }
  assert.equal(game.order, null);
  assert.equal(game.searchTarget, target);
  assert.equal(game.inventory.boards, 0);
  for (let i = 0; i < target.items.boards; i++)
    assert.ok(transferItem(game, target, 'boards', 'take'));
  assert.equal(game.inventory.boards, target.items.boards);
  assert.deepEqual([...game.opened], [target]);
});

test('бег по маршруту тратит выносливость, ручное движение отменяет маршрут', () => {
  const game = createGame();
  game.phase = 'playing';
  travel(game, { x: 14.5, y: 12.5 }, { sprint: true });
  assert.ok(game.order);
  tick(game, 0.05, idle);
  assert.ok(game.player.stamina < 100);
  tick(game, 0.02, { x: -1, y: 0 });
  assert.equal(game.order, null);
});

test('запасы во всех зданиях доступны с улицы', () => {
  for (const target of supplies) {
    const route = routeTo(spawn, target, true);
    assert.ok(route, target.name);
    assert.ok(canApproach(route.at(-1) ?? spawn, target), target.name);
  }
});

test('маршрут через реку использует мост и огибает воду', () => {
  const destination = { x: 18.5, y: 42.5 };
  const route = routeTo({ x: 18.5, y: 34.5 }, destination);
  assert.deepEqual(route?.at(-1), destination);
  const tiles = route.map(({ x, y }) => terrain(Math.floor(x), Math.floor(y)));
  assert.ok(tiles.includes('bridge'));
  assert.ok(!tiles.includes('water'));
  assert.equal(routeTo(destination, { x: -1, y: 43 }), null);
});

test('между стартом и дальним хутором строится маршрут через весь округ', () => {
  const far = districts.find((district) => district.label === 'Горелый хутор');
  const destination = { x: far.x + 0.45, y: far.y + 0.45 };
  const route = routeTo(spawn, destination);

  assert.deepEqual(route?.at(-1), destination);
  assert.ok(route.some(({ x, y }) => terrain(Math.floor(x), Math.floor(y)) === 'bridge'));
  assert.ok(route.every(({ x, y }) => !blocked(x, y)));
});
